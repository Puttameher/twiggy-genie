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

### Automated Eval Token Contract
```bash
curl -X POST https://twiggy-genie-server-ysck.onrender.com/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```
Returns `{"token":"twg_..."}` bound to a fresh isolated user (also works at `http://localhost:4000/api/eval/token` locally).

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
