import type { ModelMessage } from "ai";
import type pg from "pg";
import { computeSemanticEmbedding, toPgVectorLiteral } from "../lib/hybridRag.js";
import { generateId } from "../lib/security.js";
import type { TurnGateState } from "./confirmationGate.js";
import type { ToolTraceEntry } from "./genieAgent.js";

/**
 * 3-Tier Context + Hybrid RAG Engine backed by Neon Postgres (pgvector + tsvector + RRF):
 * - Tier 1 (Hot Window): last 6 messages verbatim in `chat_messages` so refreshes never drop context.
 * - Tier 2 (Rolling Summary): structured JSON (<100 tokens) compressing older turns in `chat_sessions`.
 * - Tier 3 (Hybrid RAG Long-Term Memory): pgvector HNSW cosine distance + GIN tsvector FTS
 *   combined via Reciprocal Rank Fusion (RRF), derived strictly from real orders & explicit chat tastes.
 */

export const HOT_WINDOW_SIZE = 6;

const EMPTY_GATE_STATE: TurnGateState = {
  pendingConfirmationId: null,
  sawOverBudgetWarning: false,
  sawHighValueWarning: false
};

export interface RollingSummary {
  lastRestaurantId?: string;
  lastRestaurantName?: string;
  lastDishesShown?: Array<{ id: string; name: string; price: number; spiceLevel?: number }>;
  cravingMood?: string;
  spicePreference?: "spicy" | "mild";
  dislikedNotes?: string[];
  sessionBudget?: number;
  olderTurnsCount: number;
}

export interface StoredChatMessage {
  id: string;
  sessionId: string;
  role: "user" | "assistant";
  content: string;
  toolTrace: ToolTraceEntry[];
  modelId: string | null;
  latencyMs: number | null;
  createdAt: string;
}

export interface UserMemoryItem {
  id: string;
  factText: string;
  category: "preference" | "order_habit" | "avoid";
  source: "order" | "chat";
  confidence: number;
  similarity?: number;
  lexicalScore?: number;
  rrfScore?: number;
  updatedAt: string;
}

function parseTracePayload(output: unknown): Record<string, unknown> | null {
  if (!output || typeof output !== "object") return null;
  const obj = output as Record<string, unknown>;
  if (obj.structuredContent && typeof obj.structuredContent === "object") {
    return obj.structuredContent as Record<string, unknown>;
  }
  if (Array.isArray(obj.content)) {
    const first = obj.content.find(
      (c): c is { type: string; text: string } =>
        Boolean(c && typeof c === "object" && (c as { type?: string }).type === "text")
    );
    if (first?.text) {
      try {
        return JSON.parse(first.text) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
  }
  return obj;
}

/**
 * Tier 2 compressor: distills older conversation turns into a tiny structured JSON state.
 */
export function buildRollingSummary(
  olderMessages: Array<{ role: "user" | "assistant"; content: string; toolTrace?: ToolTraceEntry[] }>,
  existing?: Partial<RollingSummary>
): RollingSummary {
  const dislikes = new Set<string>(existing?.dislikedNotes ?? []);
  const summary: RollingSummary = {
    ...(existing?.lastRestaurantId ? { lastRestaurantId: existing.lastRestaurantId } : {}),
    ...(existing?.lastRestaurantName ? { lastRestaurantName: existing.lastRestaurantName } : {}),
    ...(existing?.lastDishesShown ? { lastDishesShown: existing.lastDishesShown } : {}),
    ...(existing?.cravingMood ? { cravingMood: existing.cravingMood } : {}),
    ...(existing?.spicePreference ? { spicePreference: existing.spicePreference } : {}),
    ...(existing?.sessionBudget ? { sessionBudget: existing.sessionBudget } : {}),
    olderTurnsCount: olderMessages.length
  };

  for (const m of olderMessages) {
    if (m.role === "user") {
      const lower = m.content.toLowerCase();
      if (/\b(less\s+spicy|not\s+spicy|no\s+spice|mild|light|kam\s+mirch)\b/.test(lower)) {
        summary.spicePreference = "mild";
        summary.cravingMood = "mild";
      } else if (/\b(spicy|teekha|tikha|hot|fiery)\b/.test(lower)) {
        summary.spicePreference = "spicy";
        summary.cravingMood = "spicy";
      } else if (/\b(biryani|biriyani|dosa|healthy|dessert|sweet|chaat|noodles)\b/.test(lower)) {
        const hit = /\b(biryani|biriyani|dosa|healthy|dessert|sweet|chaat|noodles)\b/.exec(lower);
        if (hit) summary.cravingMood = hit[1];
      }

      const dislikeHit = /\b(?:hate|avoid|no|don'?t\s+like)\s+(mushroom|coriander|onion|garlic|cheese|paneer|sweet|sugar)\b/i.exec(lower);
      if (dislikeHit) dislikes.add(dislikeHit[1].toLowerCase());

      // Only record session budget if user explicitly wrote a price cap ("under ₹300" / "300 ke andar")
      const bMatch =
        /(?:under|below|max|within|upto|budget|₹|rs\.?)\s*(\d{2,5})/i.exec(m.content) ??
        /(\d{2,5})\s*(?:ke\s+andar|rupees?)/i.exec(m.content);
      if (bMatch) {
        const num = Number(bMatch[1]);
        if (num >= 50 && num <= 100000) summary.sessionBudget = num;
      }
    }

    for (const t of m.toolTrace ?? []) {
      const payload = parseTracePayload(t.outputSummary);
      if (!payload) continue;
      if (t.toolName === "get_menu") {
        const rest = payload.restaurant as { id?: string; name?: string } | undefined;
        if (rest?.id) summary.lastRestaurantId = rest.id;
        if (rest?.name) summary.lastRestaurantName = rest.name;
        if (Array.isArray(payload.dishes)) {
          summary.lastDishesShown = (payload.dishes as Array<{ id: string; name: string; price: number; spiceLevel?: number }>)
            .slice(0, 4)
            .map((d) => ({ id: d.id, name: d.name, price: d.price, spiceLevel: d.spiceLevel }));
        }
      } else if (t.toolName === "search_restaurants" && Array.isArray(payload.restaurants) && payload.restaurants.length > 0) {
        const first = payload.restaurants[0] as { id?: string; name?: string; topSafeDishes?: Array<{ id: string; name: string; price: number; spiceLevel?: number }> };
        if (first?.id && !summary.lastRestaurantId) summary.lastRestaurantId = first.id;
        if (first?.name && !summary.lastRestaurantName) summary.lastRestaurantName = first.name;
        if (Array.isArray(first?.topSafeDishes) && first.topSafeDishes.length > 0) {
          summary.lastDishesShown = first.topSafeDishes.slice(0, 4);
        }
      }
    }
  }

  if (dislikes.size > 0) {
    summary.dislikedNotes = [...dislikes].slice(0, 5);
  }

  return summary;
}

/**
 * Slices full conversation history into:
 * - hotWindow (last 6 messages verbatim for the LLM)
 * - summary (compact structured state of older turns)
 */
export function partitionContextWindow(
  allMessages: Array<{ role: "user" | "assistant"; content: string; toolTrace?: ToolTraceEntry[] }>,
  existingSummary?: Partial<RollingSummary>
): { hotWindow: ModelMessage[]; summary: RollingSummary } {
  if (allMessages.length <= HOT_WINDOW_SIZE) {
    return {
      hotWindow: allMessages.map((m) => ({ role: m.role, content: m.content })),
      summary: {
        ...existingSummary,
        olderTurnsCount: existingSummary?.olderTurnsCount ?? 0
      }
    };
  }
  const older = allMessages.slice(0, allMessages.length - HOT_WINDOW_SIZE);
  const recent = allMessages.slice(-HOT_WINDOW_SIZE);
  return {
    hotWindow: recent.map((m) => ({ role: m.role, content: m.content })),
    summary: buildRollingSummary(older, existingSummary)
  };
}

/**
 * Extracts verified soft tastes from a user chat message (never alters hard diet/allergen rules).
 */
export function extractMemoriesFromChat(userText: string): Array<{
  factText: string;
  category: "preference" | "avoid";
}> {
  const out: Array<{ factText: string; category: "preference" | "avoid" }> = [];
  const lower = userText.toLowerCase();

  if (/\b(less\s+spicy|not\s+spicy|no\s+spice|mild|light|kam\s+mirch)\b/.test(lower)) {
    out.push({ factText: "Prefers mild, less spicy dishes", category: "preference" });
  } else if (/\b(love|prefer|like|want|craving|mood)\b.*\b(spicy|teekha|tikha|hot|fiery)\b/.test(lower)) {
    out.push({ factText: "Prefers spicy food", category: "preference" });
  }

  if (/\b(biryani|biriyani)\b/.test(lower)) {
    out.push({ factText: "Likes ordering biryani", category: "preference" });
  }
  if (/\b(south\s+indian|dosa|idli|upma|vada)\b/.test(lower)) {
    out.push({ factText: "Enjoys South Indian dishes like dosa and idli", category: "preference" });
  }
  if (/\b(north\s+indian|paneer|naan|dal|tikka)\b/.test(lower)) {
    out.push({ factText: "Enjoys North Indian curries and breads", category: "preference" });
  }
  if (/\b(chinese|noodles|fried\s+rice|manchurian|momos)\b/.test(lower)) {
    out.push({ factText: "Enjoys Chinese dishes", category: "preference" });
  }
  if (/\b(healthy|salad|quinoa|oats|high\s+protein)\b/.test(lower)) {
    out.push({ factText: "Likes healthy bowls and light meals", category: "preference" });
  }
  if (/\b(hate|no|avoid|don'?t\s+like)\s+(sweet|dessert|coriander|onion|garlic|mushroom)\b/.test(lower)) {
    const m = /\b(sweet|dessert|coriander|onion|garlic|mushroom)\b/.exec(lower);
    if (m) out.push({ factText: `Prefers to avoid ${m[1]}`, category: "avoid" });
  }
  return out;
}

/**
 * Formats Tier 2 (Rolling Summary) + Tier 3 (Top 3 Hybrid RAG Memories) into a compact
 * context block (~80–120 tokens) injected into Genie's system prompt.
 */
export function formatContextPromptBlock(
  summary: RollingSummary,
  memories: UserMemoryItem[]
): string {
  const parts: string[] = [];
  if (summary.olderTurnsCount > 0 || summary.lastRestaurantId || summary.lastDishesShown?.length) {
    parts.push(
      `SESSION CONTEXT (${summary.olderTurnsCount} older turns compressed): ${JSON.stringify(summary)}`
    );
  }
  if (memories.length > 0) {
    parts.push(
      "HYBRID RAG USER PREFERENCES (soft hints only — Safety Kernel always overrides):\n" +
        memories.map((m) => `- ${m.factText} [${m.category}]`).join("\n")
    );
  }
  return parts.join("\n\n");
}

/**
 * Postgres Hybrid RAG (pgvector HNSW + tsvector GIN + RRF) & Session Context Store.
 */
export class ContextEngineStore {
  constructor(private readonly pool: pg.Pool) {}

  async getOrCreateActiveSession(userId: string): Promise<{
    id: string;
    title: string;
    summary: RollingSummary;
    gateState: TurnGateState;
    messages: StoredChatMessage[];
  }> {
    const existing = await this.pool.query(
      `SELECT id, title, summary_json, gate_state_json FROM chat_sessions WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 1`,
      [userId]
    );

    let sessionId: string;
    let title: string;
    let summary: RollingSummary;
    let gateState: TurnGateState;

    if (existing.rows.length > 0) {
      sessionId = existing.rows[0].id as string;
      title = existing.rows[0].title as string;
      summary = {
        olderTurnsCount: 0,
        ...((existing.rows[0].summary_json as Partial<RollingSummary>) ?? {})
      };
      gateState = {
        ...EMPTY_GATE_STATE,
        ...((existing.rows[0].gate_state_json as Partial<TurnGateState>) ?? {})
      };
    } else {
      sessionId = generateId("ses");
      title = "Genie Chat";
      summary = { olderTurnsCount: 0 };
      gateState = { ...EMPTY_GATE_STATE };
      await this.pool.query(
        `INSERT INTO chat_sessions (id, user_id, title, summary_json, gate_state_json) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb)`,
        [sessionId, userId, title, JSON.stringify(summary), JSON.stringify(gateState)]
      );
    }

    const msgRes = await this.pool.query(
      `SELECT id, session_id, role, content, tool_trace_json, model_id, latency_ms, created_at
       FROM chat_messages WHERE session_id = $1 ORDER BY created_at ASC LIMIT 100`,
      [sessionId]
    );

    const messages: StoredChatMessage[] = msgRes.rows.map((r) => ({
      id: r.id as string,
      sessionId: r.session_id as string,
      role: r.role as "user" | "assistant",
      content: r.content as string,
      toolTrace: Array.isArray(r.tool_trace_json) ? (r.tool_trace_json as ToolTraceEntry[]) : [],
      modelId: (r.model_id as string) ?? null,
      latencyMs: typeof r.latency_ms === "number" ? r.latency_ms : null,
      createdAt: new Date(r.created_at as string).toISOString()
    }));

    return { id: sessionId, title, summary, gateState, messages };
  }

  async createFreshSession(userId: string): Promise<{
    id: string;
    title: string;
    summary: RollingSummary;
    gateState: TurnGateState;
  }> {
    const id = generateId("ses");
    const summary: RollingSummary = { olderTurnsCount: 0 };
    const gateState: TurnGateState = { ...EMPTY_GATE_STATE };
    await this.pool.query(
      `INSERT INTO chat_sessions (id, user_id, title, summary_json, gate_state_json) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb)`,
      [id, userId, "Genie Chat", JSON.stringify(summary), JSON.stringify(gateState)]
    );
    return { id, title: "Genie Chat", summary, gateState };
  }

  async saveMessage(params: {
    sessionId: string;
    userId: string;
    role: "user" | "assistant";
    content: string;
    toolTrace?: ToolTraceEntry[];
    modelId?: string | null;
    latencyMs?: number | null;
  }): Promise<void> {
    if (!params.content.trim()) return;
    await this.pool.query(
      `INSERT INTO chat_messages (id, session_id, user_id, role, content, tool_trace_json, model_id, latency_ms)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
      [
        generateId("msg"),
        params.sessionId,
        params.userId,
        params.role,
        params.content,
        JSON.stringify(params.toolTrace ?? []),
        params.modelId ?? null,
        params.latencyMs ?? null
      ]
    );
    await this.pool.query(
      `UPDATE chat_sessions SET updated_at = now() WHERE id = $1`,
      [params.sessionId]
    );
  }

  async updateSessionState(
    sessionId: string,
    summary: RollingSummary,
    gateState: TurnGateState
  ): Promise<void> {
    await this.pool.query(
      `UPDATE chat_sessions SET summary_json = $2::jsonb, gate_state_json = $3::jsonb, updated_at = now() WHERE id = $1`,
      [sessionId, JSON.stringify(summary), JSON.stringify(gateState)]
    );
  }

  async clearActiveGateState(userId: string): Promise<void> {
    await this.pool.query(
      `UPDATE chat_sessions SET gate_state_json = $2::jsonb, updated_at = now()
       WHERE id = (SELECT id FROM chat_sessions WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 1)`,
      [userId, JSON.stringify(EMPTY_GATE_STATE)]
    );
  }

  async upsertMemory(params: {
    userId: string;
    factText: string;
    category: "preference" | "order_habit" | "avoid";
    source: "order" | "chat";
    confidence?: number;
  }): Promise<void> {
    const vec = toPgVectorLiteral(computeSemanticEmbedding(params.factText));
    await this.pool.query(
      `INSERT INTO user_memories (id, user_id, fact_text, category, source, embedding, confidence)
       VALUES ($1, $2, $3, $4, $5, $6::vector, $7)
       ON CONFLICT (user_id, fact_text) DO UPDATE SET
         embedding = EXCLUDED.embedding,
         confidence = LEAST(1.0, user_memories.confidence + 0.08),
         updated_at = now()`,
      [
        generateId("mem"),
        params.userId,
        params.factText,
        params.category,
        params.source,
        vec,
        params.confidence ?? 0.8
      ]
    );
  }

  /**
   * True Postgres Hybrid RAG: fuses pgvector HNSW cosine similarity (<=>) and
   * tsvector GIN lexical matching (ts_rank_cd) via Reciprocal Rank Fusion (RRF).
   */
  async searchRelevantMemories(userId: string, queryText: string, limit = 3): Promise<UserMemoryItem[]> {
    const vec = toPgVectorLiteral(computeSemanticEmbedding(queryText));
    const cleanQuery = queryText
      .replace(/[^a-zA-Z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim() || "food";

    const res = await this.pool.query(
      `WITH dense AS (
         SELECT id, ROW_NUMBER() OVER (ORDER BY embedding <=> $2::vector ASC) AS vec_rank
         FROM user_memories
         WHERE user_id = $1
       ),
       sparse AS (
         SELECT id,
                ts_rank_cd(search_tsv, plainto_tsquery('english', $3)) AS lex_score,
                ROW_NUMBER() OVER (ORDER BY ts_rank_cd(search_tsv, plainto_tsquery('english', $3)) DESC) AS lex_rank
         FROM user_memories
         WHERE user_id = $1
       )
       SELECT m.id, m.fact_text, m.category, m.source, m.confidence, m.updated_at,
              1 - (m.embedding <=> $2::vector) AS similarity,
              COALESCE(s.lex_score, 0) AS lexical_score,
              ((1.0 / (60 + d.vec_rank)) + CASE WHEN COALESCE(s.lex_score, 0) > 0 THEN (1.0 / (60 + s.lex_rank)) ELSE 0 END)
                * (0.75 + 0.25 * m.confidence) AS rrf_score
       FROM user_memories m
       JOIN dense d ON d.id = m.id
       LEFT JOIN sparse s ON s.id = m.id
       WHERE m.user_id = $1
       ORDER BY rrf_score DESC, m.updated_at DESC
       LIMIT $4`,
      [userId, vec, cleanQuery, limit]
    );

    return res.rows.map((r) => ({
      id: r.id as string,
      factText: r.fact_text as string,
      category: r.category as "preference" | "order_habit" | "avoid",
      source: r.source as "order" | "chat",
      confidence: Number(r.confidence),
      similarity: Math.round(Number(r.similarity) * 1000) / 1000,
      lexicalScore: Math.round(Number(r.lexical_score) * 1000) / 1000,
      rrfScore: Math.round(Number(r.rrf_score) * 10000) / 10000,
      updatedAt: new Date(r.updated_at as string).toISOString()
    }));
  }

  async listMemories(userId: string): Promise<UserMemoryItem[]> {
    const res = await this.pool.query(
      `SELECT id, fact_text, category, source, confidence, updated_at
       FROM user_memories WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 30`,
      [userId]
    );
    return res.rows.map((r) => ({
      id: r.id as string,
      factText: r.fact_text as string,
      category: r.category as "preference" | "order_habit" | "avoid",
      source: r.source as "order" | "chat",
      confidence: Number(r.confidence),
      updatedAt: new Date(r.updated_at as string).toISOString()
    }));
  }

  async deleteMemory(userId: string, memoryId: string): Promise<boolean> {
    const res = await this.pool.query(
      `DELETE FROM user_memories WHERE id = $1 AND user_id = $2 RETURNING id`,
      [memoryId, userId]
    );
    return res.rows.length > 0;
  }
}
