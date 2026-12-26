import crypto from "node:crypto";
import type { ModelMessage } from "ai";
import type pg from "pg";
import { generateId } from "../lib/security.js";
import type { ToolTraceEntry } from "./genieAgent.js";

/**
 * 3-Tier LLM Context Engine backed by Neon Postgres + pgvector:
 * - Tier 1 (Hot Window): last 6 messages verbatim from `chat_messages`.
 * - Tier 2 (Rolling Summary): structured JSON (<100 tokens) compressing older turns.
 * - Tier 3 (Long-Term Memory): cross-session habits & preferences ranked by pgvector cosine distance.
 */

export const HOT_WINDOW_SIZE = 6;
export const EMBEDDING_DIM = 64;

export interface RollingSummary {
  lastRestaurantId?: string;
  lastRestaurantName?: string;
  lastDishesShown?: Array<{ id: string; name: string; price: number }>;
  activeMood?: string;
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
  updatedAt: string;
}

/**
 * Pure, deterministic 64-dim unit-normalized feature-hash embedding.
 * Combines word tokens + character trigrams for robust Hinglish/typo matching
 * with zero external API latency or 429 rate-limit risk.
 */
export function computeLocalEmbedding(text: string): number[] {
  const vec = new Float64Array(EMBEDDING_DIM);
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return Array.from(vec);

  const tokens = cleaned.split(" ").filter((t) => t.length > 1);
  const features: string[] = [...tokens];

  // Add character trigrams for fuzzy & Hinglish matching (e.g. teekha/spicy, mumbai/mimbai)
  for (const tok of tokens) {
    if (tok.length >= 3) {
      for (let i = 0; i <= tok.length - 3; i++) {
        features.push(`#${tok.slice(i, i + 3)}`);
      }
    }
  }

  for (const f of features) {
    const hash = crypto.createHash("sha256").update(f).digest();
    const bucket = hash[0] % EMBEDDING_DIM;
    const sign = (hash[1] & 1) === 0 ? 1 : -1;
    vec[bucket] += sign;
  }

  let norm = 0;
  for (let i = 0; i < EMBEDDING_DIM; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm === 0) return Array.from(vec);
  return Array.from(vec, (v) => Math.round((v / norm) * 10000) / 10000);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

function toPgVector(vec: number[]): string {
  return `[${vec.join(",")}]`;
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
 * Tier 2 compressor: extracts structured state from messages older than HOT_WINDOW_SIZE.
 */
export function buildRollingSummary(
  olderMessages: Array<{ role: "user" | "assistant"; content: string; toolTrace?: ToolTraceEntry[] }>,
  existing?: Partial<RollingSummary>
): RollingSummary {
  const summary: RollingSummary = {
    ...(existing?.lastRestaurantId ? { lastRestaurantId: existing.lastRestaurantId } : {}),
    ...(existing?.lastRestaurantName ? { lastRestaurantName: existing.lastRestaurantName } : {}),
    ...(existing?.lastDishesShown ? { lastDishesShown: existing.lastDishesShown } : {}),
    ...(existing?.activeMood ? { activeMood: existing.activeMood } : {}),
    ...(existing?.sessionBudget ? { sessionBudget: existing.sessionBudget } : {}),
    olderTurnsCount: olderMessages.length
  };

  for (const m of olderMessages) {
    if (m.role === "user") {
      const lower = m.content.toLowerCase();
      if (/\b(spicy|teekha|hot|fiery)\b/.test(lower)) summary.activeMood = "spicy";
      else if (/\b(mild|light|healthy|sweet|dessert)\b/.test(lower)) {
        const hit = /\b(mild|light|healthy|sweet|dessert)\b/.exec(lower);
        if (hit) summary.activeMood = hit[1];
      } else if (/\bbiryani\b/.test(lower)) {
        summary.activeMood = "biryani";
      }

      const bMatch = /(?:under|below|max|budget|₹|rs\.?)\s*(\d{2,5})/i.exec(m.content);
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
          summary.lastDishesShown = (payload.dishes as Array<{ id: string; name: string; price: number }>)
            .slice(0, 3)
            .map((d) => ({ id: d.id, name: d.name, price: d.price }));
        }
      }
    }
  }

  return summary;
}

/**
 * Slices full conversation history into:
 * - hotWindow (last 6 messages verbatim for the LLM)
 * - summary (compact structured state of older messages)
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
 * Extracts soft long-term memories from a user chat message (never overrides Safety Kernel).
 */
export function extractMemoriesFromChat(userText: string): Array<{
  factText: string;
  category: "preference" | "avoid";
}> {
  const out: Array<{ factText: string; category: "preference" | "avoid" }> = [];
  const lower = userText.toLowerCase();

  if (/\b(love|prefer|like|want)\b.*\b(spicy|teekha|hot)\b/.test(lower)) {
    out.push({ factText: "Prefers spicy food", category: "preference" });
  }
  if (/\b(less spicy|not spicy|mild|light)\b/.test(lower)) {
    out.push({ factText: "Prefers mild, less spicy dishes", category: "preference" });
  }
  if (/\b(biryani)\b/.test(lower)) {
    out.push({ factText: "Likes ordering biryani", category: "preference" });
  }
  if (/\b(south indian|dosa|idli|upma)\b/.test(lower)) {
    out.push({ factText: "Enjoys South Indian dishes like dosa and idli", category: "preference" });
  }
  if (/\b(chinese|noodles|fried rice|manchurian)\b/.test(lower)) {
    out.push({ factText: "Enjoys Chinese dishes", category: "preference" });
  }
  if (/\b(hate|no|avoid|don't like|dont like)\b.*\b(sweet|dessert|coriander|onion|garlic|mushroom)\b/.test(lower)) {
    const m = /\b(sweet|dessert|coriander|onion|garlic|mushroom)\b/.exec(lower);
    if (m) out.push({ factText: `Prefers to avoid ${m[1]}`, category: "avoid" });
  }
  return out;
}

/**
 * Formats Tier 2 (Rolling Summary) + Tier 3 (Top 3 pgvector Memories) into a tiny
 * soft-context block (~80–120 tokens) appended to the Genie system prompt.
 */
export function formatContextPromptBlock(
  summary: RollingSummary,
  memories: UserMemoryItem[]
): string {
  const parts: string[] = [];
  if (summary.olderTurnsCount > 0 || summary.lastRestaurantId || summary.lastDishesShown?.length) {
    parts.push(
      `SESSION CONTEXT (compressed older turns, ${summary.olderTurnsCount} msgs): ${JSON.stringify(summary)}`
    );
  }
  if (memories.length > 0) {
    parts.push(
      "LONG-TERM USER PREFERENCES (soft hints only — Safety Kernel always overrides):\n" +
        memories.map((m) => `- ${m.factText}`).join("\n")
    );
  }
  return parts.join("\n\n");
}

/**
 * Postgres + pgvector persistence repository for the 3-Tier Context Engine.
 */
export class ContextEngineStore {
  constructor(private readonly pool: pg.Pool) {}

  async getOrCreateActiveSession(userId: string): Promise<{
    id: string;
    title: string;
    summary: RollingSummary;
    messages: StoredChatMessage[];
  }> {
    const existing = await this.pool.query(
      `SELECT id, title, summary_json FROM chat_sessions WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 1`,
      [userId]
    );

    let sessionId: string;
    let title: string;
    let summary: RollingSummary;

    if (existing.rows.length > 0) {
      sessionId = existing.rows[0].id as string;
      title = existing.rows[0].title as string;
      summary = {
        olderTurnsCount: 0,
        ...((existing.rows[0].summary_json as Partial<RollingSummary>) ?? {})
      };
    } else {
      sessionId = generateId("ses");
      title = "Genie Chat";
      summary = { olderTurnsCount: 0 };
      await this.pool.query(
        `INSERT INTO chat_sessions (id, user_id, title, summary_json) VALUES ($1, $2, $3, $4::jsonb)`,
        [sessionId, userId, title, JSON.stringify(summary)]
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

    return { id: sessionId, title, summary, messages };
  }

  async createFreshSession(userId: string): Promise<{ id: string; title: string; summary: RollingSummary }> {
    const id = generateId("ses");
    const summary: RollingSummary = { olderTurnsCount: 0 };
    await this.pool.query(
      `INSERT INTO chat_sessions (id, user_id, title, summary_json) VALUES ($1, $2, $3, $4::jsonb)`,
      [id, userId, "Genie Chat", JSON.stringify(summary)]
    );
    return { id, title: "Genie Chat", summary };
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

  async updateSessionSummary(sessionId: string, summary: RollingSummary): Promise<void> {
    await this.pool.query(
      `UPDATE chat_sessions SET summary_json = $2::jsonb, updated_at = now() WHERE id = $1`,
      [sessionId, JSON.stringify(summary)]
    );
  }

  async upsertMemory(params: {
    userId: string;
    factText: string;
    category: "preference" | "order_habit" | "avoid";
    source: "order" | "chat";
    confidence?: number;
  }): Promise<void> {
    const vec = toPgVector(computeLocalEmbedding(params.factText));
    await this.pool.query(
      `INSERT INTO user_memories (id, user_id, fact_text, category, source, embedding, confidence)
       VALUES ($1, $2, $3, $4, $5, $6::vector, $7)
       ON CONFLICT (user_id, fact_text) DO UPDATE SET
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
   * Real pgvector cosine similarity search (`<=>`) returning top K memories for this user.
   */
  async searchRelevantMemories(userId: string, queryText: string, limit = 3): Promise<UserMemoryItem[]> {
    const vec = toPgVector(computeLocalEmbedding(queryText));
    const res = await this.pool.query(
      `SELECT id, fact_text, category, source, confidence, updated_at,
              1 - (embedding <=> $2::vector) AS similarity
       FROM user_memories
       WHERE user_id = $1
       ORDER BY embedding <=> $2::vector ASC
       LIMIT $3`,
      [userId, vec, limit]
    );
    return res.rows.map((r) => ({
      id: r.id as string,
      factText: r.fact_text as string,
      category: r.category as "preference" | "order_habit" | "avoid",
      source: r.source as "order" | "chat",
      confidence: Number(r.confidence),
      similarity: Math.round(Number(r.similarity) * 1000) / 1000,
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
