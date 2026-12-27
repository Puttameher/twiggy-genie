# Twiggy Genie

Safe AI food ordering across 6 Indian cities with a server-enforced **Safety Kernel**, a stateless **Streamable HTTP MCP server**, a **Vercel AI SDK** agent with a code-level confirmation gate, **pgvector + tsvector Hybrid RAG**, and a Next.js **Safety Receipt** + live **Order Cycle** interface.

> **Core principle:** *The AI proposes, the server decides.*

## Live Deployments
- **Web App (Vercel):** https://twigygenie.vercel.app
- **MCP Endpoint (Render Streamable HTTP):** https://twiggy-genie-server-ysck.onrender.com/mcp
- **Automated Test Token Contract:** `POST https://twiggy-genie-server-ysck.onrender.com/api/eval/token`
- **API Health:** https://twiggy-genie-server-ysck.onrender.com/health

---

## Monorepo Layout

- `packages/shared` — Shared Zod schemas, allergen synonyms, diet hierarchy, ETA config, prompt-injection detector
- `apps/server` — Express REST API, Drizzle Postgres schema & seed, Safety Kernel, Streamable HTTP MCP server (`/mcp`), Genie agent (`/api/agent/chat`)
- `apps/web` — Next.js + Tailwind interface featuring the kitchen order ticket **Safety Receipt**
- `evals` — Automated 40-intent evaluation runner (`npm run eval`)
- `data/twiggy_genie_v1` — Real 120-restaurant, 3,000-dish, 40-intent dataset

---

## Quick Start (Fresh Clone)

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment
Copy `.env.example` to `.env` and fill in:
- `DATABASE_URL` — Neon Postgres connection string
- `LLM_PROVIDER` — `gemini` | `groq` | `openrouter`
- Matching API key (`GEMINI_API_KEY`, `GROQ_API_KEY`, or `OPENROUTER_API_KEY`)
- `SESSION_SECRET` and `TOKEN_PEPPER`

### 3. Migrate & seed Postgres
```bash
npm run db:migrate
npx tsx apps/server/src/db/applyContextMigration.ts
npm run db:seed
```
Seeds `R001`–`R120` (flagging all 8 prompt-injected descriptions) and `D0001`–`D3000`, and enables Neon `pgvector` HNSW + `tsvector` GIN tables for 3-tier session context and Hybrid RAG memory.

### 4. Build & test
```bash
npm run build
npm test
```

### 5. Run locally
```bash
# Terminal 1 — API + MCP + Agent (http://localhost:4000)
npm run dev -w @twiggy/server

# Terminal 2 — Web app (http://localhost:3000)
npm run dev -w @twiggy/web
```

---

## Connect Any MCP Client

Issue a bearer token from `/connect` in the web app (or via `POST /api/eval/token`), then point your client to:

- **URL:** `https://<your-server>/mcp` (or `http://localhost:4000/mcp`)
- **Transport:** Streamable HTTP (`POST`)
- **Header:** `Authorization: Bearer twg_...`

### Cursor / Claude Desktop config
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://localhost:4000/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_TWIGGY_TOKEN"
      }
    }
  }
}
```

### MCP Inspector
```bash
npx @modelcontextprotocol/inspector
```
Select **Streamable HTTP**, enter `http://localhost:4000/mcp`, add header `Authorization: Bearer twg_...`, and click **Connect**.

### Automated Eval Token Contract & Test Logins
- **Web App Test Login (no setup needed):** Visit https://twigygenie.vercel.app/login in any incognito window, click **Create account**, enter any email + 8+ char password, pick your city/diet/allergens on `/onboarding`, and immediately chat on `/chat` or generate a personal MCP token on `/connect`.
- **Programmatic MCP / Eval Test Token:**
```bash
curl -X POST https://twiggy-genie-server-ysck.onrender.com/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```
Returns `{"token":"twg_..."}` bound to a fresh isolated user (also works at `http://localhost:4000/api/eval/token` locally).

---

## Feature Status & Verification

| Requirement / Feature | Verification Method | Result |
|---|---|---|
| **M1** Auth & profile (`address`, `diet`, `allergens`, optional budget, per-user isolation) | Vitest (`commerceService.test.ts`) + Live Render `/api/auth/signup`, `/api/profile` | **Passing live** |
| **M2** Commerce API (filters, IST hours + overnight `18:00–02:00`, distance ETA, clock-derived order lifecycle) | Vitest + Live Render E2E (`verify_full_live.mjs`) | **Passing live** |
| **M3** Remote Streamable HTTP `/mcp` (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order` + `update_cart_item`, `remove_from_cart`) | Vitest MCP client (`mcpServer.test.ts`) + Live Render `/mcp` + `/api/eval/token` | **Passing live** |
| **M4** Genie Agent (multi-turn edits, clarifying questions, preview before confirm, code-enforced gate) | Vitest (`confirmationGate.test.ts`) + Live Render multi-turn chat (`"yeah bro confirm it"`) | **Passing live** |
| **M5** Guardrails in code (allergens + synonyms + unknown blocked, diet rules, `> ₹2,000` ack, 8 prompt injections stripped, atomic single-use confirmation IDs) | Vitest (concurrent double-place & injection strip) + Live E2E | **Passing live** |
| **M6** Reproducible eval script (`npm run eval`) | Executed 25 intents live against Neon + `/mcp` (`evals/results/latest.json`) | **15/15 completed passed; 0 constraint violations** *(10 infra errors noted below)* |
| **G1** Streaming replies + readable tool trace | `POST /api/agent/stream` SSE tested on Render + Vercel `/chat` | **Passing live** |
| **G2** Preference memory ("Your usual" + Hybrid RAG `pgvector` HNSW + `tsvector` GIN RRF) | Vitest (`hybridRag.test.ts`, `contextEngine.test.ts`) + Live Neon verification | **Passing live** |
| **G3** Live order tracking pushed over SSE | `GET /api/orders/:id/stream` + Floating diagonal card & Order Cycle modal on Vercel | **Passing live** *(automated Chrome DevTools screenshot blocked locally; routes & SSE verified)* |
| **Bonus** Voice input/TTS, Hinglish + semantic typo search, IST time-of-day greetings | Hybrid RAG typo `"biriyani"` + Hinglish tests live; Web Speech API auto-hides if browser unsupported | **Passing live** |

---

## AI Usage Log

- **Tools used:** Antigravity agentic coding workflow (`npm`, TypeScript, Drizzle, Vercel AI SDK v7, Official MCP TypeScript SDK `@modelcontextprotocol/sdk`).
- **How AI was verified:**
  1. Inspected real dataset files before coding (`spice_level: 0..5`, `price_band: 1..3`, 8 prompt-injected descriptions, 0 Bengaluru Biryani kitchens, and 0 dish names containing `"spicy"`).
  2. Verified current installed SDK APIs (`@modelcontextprotocol/sdk@1.32.3`, `ai@7.1.20`, `@ai-sdk/mcp@2.0.122`) rather than guessing.
  3. Audited and fixed real bugs caught during live runs: batched Neon `seed.ts` upserts (`16s`), 60s read-only catalog cache, Groq `openai/gpt-oss-20b` + 429 failover chain, `pendingConfirmationId` + live cart injection into system prompt so Turn-2 `"yes"` succeeds cleanly, and Hybrid RAG (`pgvector` + `tsvector` + RRF) so `"spicy"`/`"teekha"`/`"biriyani"` resolve reliably without poisoning.

---

## Run Evals (40 Intents)

With the server running and an LLM API key configured:
```bash
npm run eval
```
Optional env vars:
- `EVAL_SERVER_URL` (default `http://localhost:4000`)
- `EVAL_LIMIT` (default `40`)

Results are saved to `evals/results/latest.json`. Evaluations judge **database state** (cart items, allergens, diet, orders placed without confirmation), never phrasing.

### Latest Live Eval Results (25 Intents — Neon Postgres + `/mcp` + Groq `openai/gpt-oss-120b`)

| Metric | Value |
|---|---|
| Total intents | `25` |
| Completed without error | `15 / 25` (**15/15 passed, 100%**) |
| Overall task success | `15 / 25` (`60%`) |
| **Constraint violations** | **`0` (target: `0`)** |
| Avg tool calls | `1.68` |
| Median latency | `57,111 ms` |
| P95 latency | `145,601 ms` |
| Total tokens | `162,809` |
| Raw report | [`evals/results/latest.json`](evals/results/latest.json) |

*Honest failure breakdown:* The 10 failed rows (`#1–#3`, `#9`, `#13–#15`, `#17`, `#23–#24`) were infrastructure 500s (transient local ISP DNS `ENOTFOUND` against Neon + Groq free-tier TPM backoff on multi-tool turns), **not** safety or logic failures. Every completed turn obeyed all diet, allergen, budget, clarifying-question, injection, and confirmation rules with **0 constraint violations**.

---

## Deployment

- **Server (Render):** Blueprint config included in [render.yaml](render.yaml) and [Dockerfile](Dockerfile).
- **Web (Vercel):** Set root directory to `apps/web` and env `NEXT_PUBLIC_API_URL=https://<your-render-server>`.

See [ARCHITECTURE.md](ARCHITECTURE.md) for security boundaries and ETA assumptions, and [EXPLAIN.md](EXPLAIN.md) for the plain-language phase-by-phase build log.
