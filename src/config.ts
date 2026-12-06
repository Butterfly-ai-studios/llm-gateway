// Gateway configuration, loaded from environment + a keys file.
//
// Every caller gets its own API key with its own budget. That is the whole
// point of a gateway: no key, no call; over budget, no call - decided
// BEFORE any money is spent upstream.

import { existsSync, readFileSync } from "node:fs";

export interface KeyConfig {
  key: string;
  name: string;
  dailyTokenBudget: number; // max tokens per UTC day for this key
}

export interface GatewayConfig {
  port: number;
  upstreamBase: string;   // OpenAI-compatible base URL, "" = mock upstream
  upstreamKey: string;
  upstreamModel: string;
  globalDailySpendCapUsd: number;
  pricePer1kTokensUsd: number; // blended in+out price used for the cap
  keys: KeyConfig[];
  usageFile: string;
}

function loadKeys(): KeyConfig[] {
  const file = process.env.GATEWAY_KEYS_FILE ?? "keys.json";
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  // Single-key fallback so the demo runs with zero setup.
  return [{ key: "demo-key", name: "demo", dailyTokenBudget: 100_000 }];
}

export function loadConfig(): GatewayConfig {
  return {
    port: Number(process.env.PORT ?? 8787),
    upstreamBase: (process.env.UPSTREAM_BASE_URL ?? "").replace(/\/$/, ""),
    upstreamKey: process.env.UPSTREAM_API_KEY ?? "",
    upstreamModel: process.env.UPSTREAM_MODEL ?? "gpt-4o-mini",
    globalDailySpendCapUsd: Number(process.env.GLOBAL_DAILY_SPEND_CAP_USD ?? 5),
    pricePer1kTokensUsd: Number(process.env.PRICE_PER_1K_TOKENS_USD ?? 0.002),
    keys: loadKeys(),
    usageFile: process.env.USAGE_FILE ?? "usage.jsonl",
  };
}
