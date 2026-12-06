// llm-gateway: one endpoint in front of every model call.
//
//   POST /v1/chat/completions   (header: x-api-key or Authorization: Bearer)
//   GET  /v1/usage              (same auth - today's totals)
//
// Order of checks on every request - this order is the product:
//   1. authenticate the caller's key
//   2. check the caller's daily token budget
//   3. check the global daily spend cap
//   4. only then call upstream, then log what it actually cost

import { createServer } from "node:http";
import { loadConfig } from "./config.ts";
import { UsageLog, estimateTokens } from "./usage.ts";
import { callUpstream, type ChatRequest } from "./upstream.ts";

const cfg = loadConfig();
const usage = new UsageLog(cfg.usageFile, cfg.pricePer1kTokensUsd);

function callerKey(req: import("node:http").IncomingMessage): string {
  const auth = req.headers.authorization ?? "";
  if (auth.startsWith("Bearer ")) return auth.slice(7);
  return String(req.headers["x-api-key"] ?? "");
}

function send(res: import("node:http").ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  const keyCfg = cfg.keys.find((k) => k.key === callerKey(req));
  if (!keyCfg) return send(res, 401, { error: "invalid or missing API key" });

  if (req.method === "GET" && req.url === "/v1/usage") {
    return send(res, 200, { ...usage.summary(), key: keyCfg.name, keyTokensToday: usage.tokensForKey(keyCfg.name) });
  }
  if (req.method !== "POST" || req.url !== "/v1/chat/completions") {
    return send(res, 404, { error: "not found" });
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  let body: ChatRequest;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return send(res, 400, { error: "invalid JSON body" });
  }
  if (!Array.isArray(body.messages)) return send(res, 400, { error: "messages array required" });

  // Pre-flight: estimate this call's prompt cost before spending anything.
  const promptEstimate = estimateTokens(body.messages.map((m) => m.content).join(" "));
  if (usage.tokensForKey(keyCfg.name) + promptEstimate > keyCfg.dailyTokenBudget) {
    usage.record({ keyName: keyCfg.name, model: body.model ?? cfg.upstreamModel, promptTokens: 0, completionTokens: 0, status: "rejected_quota" });
    return send(res, 429, { error: "daily token budget exceeded for this key" });
  }
  if (usage.spendTodayUsd() >= cfg.globalDailySpendCapUsd) {
    usage.record({ keyName: keyCfg.name, model: body.model ?? cfg.upstreamModel, promptTokens: 0, completionTokens: 0, status: "rejected_cap" });
    return send(res, 429, { error: "global daily spend cap reached" });
  }

  try {
    const result = await callUpstream(body, cfg, estimateTokens);
    usage.record({
      keyName: keyCfg.name, model: result.model,
      promptTokens: result.promptTokens, completionTokens: result.completionTokens, status: "ok",
    });
    return send(res, 200, {
      id: `chatcmpl-${Date.now()}`,
      object: "chat.completion",
      model: result.model,
      choices: [{ index: 0, message: { role: "assistant", content: result.reply }, finish_reason: "stop" }],
      usage: { prompt_tokens: result.promptTokens, completion_tokens: result.completionTokens, total_tokens: result.promptTokens + result.completionTokens },
    });
  } catch (err) {
    usage.record({ keyName: keyCfg.name, model: body.model ?? cfg.upstreamModel, promptTokens: 0, completionTokens: 0, status: "upstream_error" });
    return send(res, 502, { error: `upstream error: ${(err as Error).message}` });
  }
});

server.listen(cfg.port, () => {
  console.log(`llm-gateway listening on http://localhost:${cfg.port} (upstream: ${cfg.upstreamBase || "mock"})`);
});
