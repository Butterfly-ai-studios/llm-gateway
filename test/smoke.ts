// Smoke check: boot the gateway with a tiny budget and verify auth, a good
// call, usage accounting, and the 429 quota rejection.
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "gateway-"));
writeFileSync(join(dir, "keys.json"), JSON.stringify([{ key: "test-key", name: "tester", dailyTokenBudget: 60 }]));
const env = { ...process.env, PORT: "18787", GATEWAY_KEYS_FILE: join(dir, "keys.json"), USAGE_FILE: join(dir, "usage.jsonl") };
const proc = spawn("node", ["src/server.ts"], { env, stdio: "pipe" });
const base = "http://localhost:18787";

async function waitUp() {
  for (let i = 0; i < 50; i++) {
    try { await fetch(`${base}/v1/usage`, { headers: { "x-api-key": "test-key" } }); return; }
    catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error("server did not start");
}

try {
  await waitUp();
  const noKey = await fetch(`${base}/v1/chat/completions`, { method: "POST", body: "{}" });
  if (noKey.status !== 401) throw new Error(`expected 401 without key, got ${noKey.status}`);

  const call = () => fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": "test-key" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Say hello to the gateway test." }] }),
  });
  const first = await call();
  if (first.status !== 200) throw new Error(`expected 200, got ${first.status}: ${await first.text()}`);
  const data: any = await first.json();
  if (!data.choices[0].message.content.includes("Mock upstream")) throw new Error("mock reply missing");

  // Budget is 60 tokens; the first call used some, so repeated calls must
  // eventually hit the quota and return 429.
  let saw429 = false;
  for (let i = 0; i < 10 && !saw429; i++) saw429 = (await call()).status === 429;
  if (!saw429) throw new Error("quota never rejected with 429");

  const usageRes = await fetch(`${base}/v1/usage`, { headers: { "x-api-key": "test-key" } });
  const usage: any = await usageRes.json();
  if (!(usage.calls >= 1 && usage.rejected >= 1)) throw new Error(`usage summary wrong: ${JSON.stringify(usage)}`);
  console.log("SMOKE OK:", JSON.stringify(usage));
} finally {
  proc.kill();
}
