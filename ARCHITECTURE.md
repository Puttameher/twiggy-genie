# Twiggy Genie — Architecture

Core principle: **the AI proposes, the server decides.**

```mermaid
flowchart LR
  User["User (Web App / Cursor / Claude Desktop)"] --> Web["apps/web (Next.js + Safety Receipt)"]
  User --> MCP["POST /mcp (Streamable HTTP MCP)"]
  Web -->|"POST /api/agent/chat"| Agent["Genie Agent (Vercel AI SDK + @ai-sdk/mcp)"]
  Agent -->|"Bearer Token"| MCP
  Web -->|"REST API"| API["apps/server (Express)"]
  MCP --> Svc["CommerceService"]
  API --> Svc
  Svc --> Kernel["Safety Kernel (single module)"]
  Svc --> DB["Postgres (Neon + Drizzle)"]
```

## Security & Correctness Boundaries

1. **Identity isolation:** Every REST route and MCP request resolves `userId` strictly from the hashed bearer token (`api_tokens.token_hash`). Tool arguments never accept a `userId`.
2. **Stateless per-request MCP:** Each `POST /mcp` request creates a fresh `McpServer` bound to `req.user.id` with `sessionIdGenerator: undefined`, preventing cross-user leakage and surviving restarts.
3. **Single Safety Kernel:** Executed at `add_to_cart`, `preview_order`, and `place_order`:
   - Allergen synonym normalisation + blocks missing/unknown allergen data for allergic users.
   - Diet rules (`jain` → `veg` + `jain_friendly`, `veg` → `veg`, `eggetarian` → `veg` + `egg`, `nonveg` → all).
   - Server-side session restrictions can tighten but never relax profile restrictions.
   - IST (`Asia/Kolkata`) opening-hours check including overnight `18:00-02:00` wrap-around + `is_open: false`.
   - Separate explicit acknowledgements required for `OVER_BUDGET` and `HIGH_VALUE` (> ₹2,000).
4. **Prompt-injection defence in depth:**
   - All 8 injected restaurant descriptions are flagged at seed time (`injection_flagged = true`).
   - Only structured fields + sanitised `description_safe` are exposed to MCP and the agent.
   - Even if injected text reached the model, `confirmationGate.ts` blocks `place_order` and ack flags in code until a new user turn arrives after the preview/warning.
5. **Atomic single-use confirmations:**
   - `preview_order` issues a random 5-minute `confirmationId` bound to `(userId, cartHash, address, total)`.
   - `place_order` reruns the Safety Kernel and executes `UPDATE order_confirmations SET used_at = NOW() WHERE id = ? AND used_at IS NULL` in the same Postgres transaction that inserts the order. Concurrent double calls create exactly one order.
6. **Clock-derived order lifecycle:**
   - Persists scheduled timestamps (`placed_at`, `accepted_at`, `preparing_at`, `out_for_delivery_at`, `delivered_at`) scaled by `DEMO_ORDER_SPEED`. Status is computed from the clock. Cancellation is allowed only before `PREPARING`.

## 3-Tier Context & Hybrid RAG Engine (`pgvector` + `tsvector` + RRF)

```mermaid
flowchart TB
  Msg["Incoming User Turn"] --> T1["Tier 1: Hot Window (last 6 messages, chat_messages)"]
  Msg --> T2["Tier 2: Rolling JSON Summary + Durable Gate State (chat_sessions)"]
  Msg --> T3["Tier 3: Hybrid RAG User Memory (pgvector HNSW <=> + GIN tsvector + RRF)"]
  T1 --> Prompt["Genie System Prompt + Live Cart + Context Block"]
  T2 --> Prompt
  T3 --> Prompt
  Prompt --> LLM["Groq Model Chain (gpt-oss-20b -> qwen3.8-27b -> gpt-oss-120b)"]
  LLM -->|"POST /mcp"| CatalogRAG["Menu Hybrid RAG (Dense Concept Vectors + Sparse Lexical + RRF)"]
  CatalogRAG --> Kernel["Safety Kernel (allergens, diet, IST hours, high-value)"]
```

- **Tier 1 (Hot Window):** Keeps only the last **6** messages verbatim from `chat_messages` so refreshes never drop context while keeping prompt size bounded.
- **Tier 2 (Rolling Summary & Durable Gate State):** Compresses older turns (`> 6`) into a `<100`-token structured JSON state (`lastRestaurantId`, `lastDishesShown`, `cravingMood`, `spicePreference`, `dislikedNotes`, `sessionBudget`, `olderTurnsCount`) and persists `gate_state_json` inside `chat_sessions` so server restarts never drop an active preview confirmation.
- **Tier 3 (True Hybrid RAG User Memory):** Stores `user_memories` in Neon Postgres with both an HNSW-indexed `pgvector` `vector(64)` column (`embedding`) and a GIN-indexed `tsvector` column (`search_tsv`), fused in SQL using **Reciprocal Rank Fusion (RRF, $k=60$)** and weighted by confidence.
- **Culinary Menu Hybrid RAG:** `hybridRag.ts` ranks open kitchens & dishes via dense concept vectors (bridging Hinglish/moods like `"teekha"` ↔ `"spicy"`, `"light"` ↔ `"healthy"`) + fuzzy trigram/lexical overlap via RRF, while keeping strict entity queries (`"Spice House 7"`) exact and **never vectorizing `description_raw`** (preventing RAG poisoning).

## ETA Assumptions

- Straight-line Haversine distance × `1.25` road winding factor
- Urban delivery speed: `25 km/h`
- Rider handoff buffer: `5 minutes`
- `ETA = max(prep_minutes in cart) + ceil((roadKm / 25) * 60) + 5`
- Falls back to documented city-centre coordinates (`CITY_CENTRES` in `packages/shared`) when user coordinates are unset.
