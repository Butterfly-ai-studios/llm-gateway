![LLM Gateway](banner.png)

# llm-gateway

**One endpoint in front of every LLM call — per-user API keys, quota checked *before* the request, every token logged, and a global spend cap that says 429.**

![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)
![Node](https://img.shields.io/badge/Node-22%2B-green.svg)
![Dependencies](https://img.shields.io/badge/dependencies-zero-brightgreen.svg)

The moment an app calls a model API directly from five different places,
nobody knows what it costs, one bug can loop a key into a four-figure bill,
and there is no off switch. A gateway fixes that by making every call pass
one door. This project is that door, kept small enough to read in one
sitting: an OpenAI-shaped endpoint, key auth, per-key daily token budgets,
a global daily spend cap, and a JSONL usage log that doubles as the audit
trail. Runs with no upstream configured (mock replies) so the accounting
can be demoed and tested for free.

## What it does

- Authenticates every call against per-user keys (`keys.json`, each with its own daily token budget)
- Rejects over-budget keys and a blown global cap with **429 before any upstream spend**
- Proxies to any OpenAI-compatible upstream and returns its real token usage
- Appends every call — allowed or rejected — to `usage.jsonl`, and serves today's totals at `GET /v1/usage`

## Demo

```console
$ npm start
llm-gateway listening on http://localhost:8787 (upstream: mock)

$ curl -s localhost:8787/v1/chat/completions -H "x-api-key: demo-key" \
    -H "Content-Type: application/json" \
    -d '{"messages":[{"role":"user","content":"Hello"}]}'
{"id":"chatcmpl-...","object":"chat.completion","model":"mock-upstream",
 "choices":[{"message":{"role":"assistant","content":"Mock upstream reply: ..."}}],
 "usage":{"prompt_tokens":2,"completion_tokens":24,"total_tokens":26}}

$ curl -s localhost:8787/v1/usage -H "x-api-key: demo-key"
{"date":"2026-12-06","calls":1,"rejected":0,"spendUsd":0.000052,"key":"demo","keyTokensToday":26}
```

## Architecture

```mermaid
flowchart LR
    A[Your apps] -->|x-api-key| B[llm-gateway]
    B --> C{Key valid?}
    C -->|no| X[401]
    C -->|yes| D{Key budget left?}
    D -->|no| Y[429]
    D -->|yes| E{Global cap left?}
    E -->|no| Y
    E -->|yes| F[Upstream LLM API]
    F --> G[Usage log<br/>tokens + cost per call]
    G --> H[Reply to caller]
```

## Quick start

```bash
git clone https://github.com/Butterfly-ai-studios/llm-gateway.git
cd llm-gateway
cp keys.example.json keys.json   # or rely on the built-in demo-key
npm start                        # mock upstream, port 8787
npm test                         # smoke check: auth, quota, 429, accounting
```

For a real upstream, set `UPSTREAM_BASE_URL` and `UPSTREAM_API_KEY` (see
`.env.example`) in your shell before `npm start`.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8787` | Listen port |
| `UPSTREAM_BASE_URL` | *(empty = mock)* | OpenAI-compatible upstream |
| `UPSTREAM_API_KEY` | | Key for the upstream |
| `UPSTREAM_MODEL` | `gpt-4o-mini` | Default model |
| `GLOBAL_DAILY_SPEND_CAP_USD` | `5` | Hard daily ceiling across all keys |
| `PRICE_PER_1K_TOKENS_USD` | `0.002` | Blended price used for the cap |
| `GATEWAY_KEYS_FILE` | `keys.json` | Per-key budgets file |
| `USAGE_FILE` | `usage.jsonl` | Append-only usage log |

## How this maps to a production system

This is a miniature of the AI gateway behind [VOOQIO](https://vooqio.ca),
where one backend entry point holds all model keys for every tenant.
Production adds:

- **Database-backed keys and budgets** instead of a JSON file, with per-tenant dashboards
- **Streaming** responses passed through chunk by chunk
- **Rate limiting per minute**, not just per day, plus per-model routing and fallbacks
- **Alerts** at 80% of cap, so the 429 is never the first surprise

The check order — authenticate, budget, cap, *then* spend — is the same,
and it is the order that matters.

## Project structure

```
src/
  config.ts    env + keys file loading
  usage.ts     JSONL usage log, daily totals, token estimation
  upstream.ts  real OpenAI-compatible call + deterministic mock
  server.ts    HTTP server, check pipeline, OpenAI-shaped responses
test/smoke.ts  boots the server: 401, 200, quota 429, usage totals
```

## License

MIT — see [LICENSE](LICENSE).

---
Built by [Masud Hossen](https://github.com/Butterfly-ai-studios) — AI product builder (VOOQIO, Foundqio). Part of a 10-project AI engineering portfolio.
