// Usage accounting. Every call - allowed or rejected - appends one JSON
// line to the usage log, and the day's totals are computed from that log.
// Simple on purpose: the log IS the audit trail.

import { appendFileSync, existsSync, readFileSync } from "node:fs";

export interface UsageEvent {
  ts: string;
  keyName: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  status: "ok" | "rejected_quota" | "rejected_cap" | "upstream_error";
}

export class UsageLog {
  private file: string;
  private pricePer1k: number;

  constructor(file: string, pricePer1k: number) {
    this.file = file;
    this.pricePer1k = pricePer1k;
  }

  record(event: Omit<UsageEvent, "ts" | "costUsd">): UsageEvent {
    const full: UsageEvent = {
      ...event,
      ts: new Date().toISOString(),
      costUsd: ((event.promptTokens + event.completionTokens) / 1000) * this.pricePer1k,
    };
    appendFileSync(this.file, JSON.stringify(full) + "\n");
    return full;
  }

  private today(): UsageEvent[] {
    if (!existsSync(this.file)) return [];
    const day = new Date().toISOString().slice(0, 10);
    return readFileSync(this.file, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as UsageEvent)
      .filter((e) => e.ts.startsWith(day));
  }

  tokensForKey(keyName: string): number {
    return this.today()
      .filter((e) => e.keyName === keyName && e.status === "ok")
      .reduce((sum, e) => sum + e.promptTokens + e.completionTokens, 0);
  }

  spendTodayUsd(): number {
    return this.today()
      .filter((e) => e.status === "ok")
      .reduce((sum, e) => sum + e.costUsd, 0);
  }

  summary() {
    const events = this.today();
    return {
      date: new Date().toISOString().slice(0, 10),
      calls: events.filter((e) => e.status === "ok").length,
      rejected: events.filter((e) => e.status !== "ok").length,
      spendUsd: Number(this.spendTodayUsd().toFixed(6)),
    };
  }
}

// Rough token estimate for the mock upstream and for pre-flight quota
// checks: ~4 characters per token is the standard rule of thumb.
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}
