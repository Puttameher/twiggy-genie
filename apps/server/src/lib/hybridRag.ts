import crypto from "node:crypto";

/**
 * Pure TypeScript + pgvector-compatible Hybrid RAG module:
 * - Dense semantic embeddings (64-dim unit-normalized feature hash with Hinglish &
 *   culinary concept synonym bridging so "teekha" <-> "spicy", "noodles" <-> "chinese",
 *   "healthy/light" <-> "idli/salad/oats", and typos like "biriyani" <-> "biryani").
 * - Sparse lexical scorer (BM25-style exact token + fuzzy trigram overlap).
 * - Reciprocal Rank Fusion (RRF: 1/(k + rank_vec) + 1/(k + rank_lex), k = 60).
 *
 * Security invariant: Raw untrusted restaurant descriptions are NEVER indexed or vectorized,
 * making RAG poisoning from prompt injections structurally impossible.
 */

export const HYBRID_EMBEDDING_DIM = 64;
const RRF_K = 60;

/** Canonical culinary concept expansion bridging Hinglish, moods, cuisines & common typos. */
const SEMANTIC_CONCEPTS: Array<{ pattern: RegExp; anchors: string[] }> = [
  { pattern: /\b(spicy|teekha|tikha|mirch|masala|chilli|schezwan|pepper|fiery|hot|chatpata)\b/i, anchors: ["concept_spicy", "concept_heat", "masala", "chilli"] },
  { pattern: /\b(mild|light|bland|soft|soothing|comfort|comforting|not spicy|less spicy|khichdi|dal)\b/i, anchors: ["concept_mild", "concept_comfort", "light"] },
  { pattern: /\b(sweet|dessert|mithai|cake|ice\s*cream|gulab|jamun|brownie|pastry|halwa)\b/i, anchors: ["concept_sweet", "desserts"] },
  { pattern: /\b(biryani|biriyani|pulao|dum|hyderabadi|rice)\b/i, anchors: ["concept_biryani", "rice", "biryani"] },
  { pattern: /\b(dosa|idli|vada|sambar|upma|uttapam|south\s*indian|chettinad)\b/i, anchors: ["concept_south_indian", "dosa", "idli"] },
  { pattern: /\b(paneer|tikka|butter|naan|roti|paratha|dal|north\s*indian|kadai|chole)\b/i, anchors: ["concept_north_indian", "paneer", "tandoor"] },
  { pattern: /\b(chinese|noodles|hakka|manchurian|fried\s*rice|momos|kung\s*pao|chilli)\b/i, anchors: ["concept_chinese", "noodles", "asian"] },
  { pattern: /\b(chaat|samosa|pav|bhaji|bhel|street\s*food|roll|kathi|frankie|crispy)\b/i, anchors: ["concept_street_food", "concept_crispy", "chaat"] },
  { pattern: /\b(healthy|salad|bowl|oats|quinoa|grilled|protein|diet|fresh|low\s*cal)\b/i, anchors: ["concept_healthy", "salad", "bowl"] },
  { pattern: /\b(seafood|fish|prawn|prawns|crab|coastal|malabar)\b/i, anchors: ["concept_seafood", "coastal"] },
  { pattern: /\b(jain|no\s*onion|no\s*garlic|satvik)\b/i, anchors: ["concept_jain", "veg"] },
  { pattern: /\b(vegetarian|veg|shakahari|pure\s*veg)\b/i, anchors: ["concept_veg", "veg"] },
  { pattern: /\b(mumbai|mimbai|bombay)\b/i, anchors: ["city_mumbai", "mumbai"] },
  { pattern: /\b(bengaluru|bangalore|blr)\b/i, anchors: ["city_bengaluru", "bengaluru"] },
  { pattern: /\b(hyderabad|hyd)\b/i, anchors: ["city_hyderabad", "hyderabad"] },
  { pattern: /\b(chennai|madras)\b/i, anchors: ["city_chennai", "chennai"] }
];

export function computeSemanticEmbedding(text: string): number[] {
  const vec = new Float64Array(HYBRID_EMBEDDING_DIM);
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return Array.from(vec);

  const tokens = cleaned.split(" ").filter((t) => t.length > 1);
  const weightedFeatures: Array<{ token: string; weight: number }> = [];

  for (const tok of tokens) {
    weightedFeatures.push({ token: `w:${tok}`, weight: 1.4 });
    if (tok.length >= 3) {
      for (let i = 0; i <= tok.length - 3; i++) {
        weightedFeatures.push({ token: `g:${tok.slice(i, i + 3)}`, weight: 0.6 });
      }
    }
  }

  for (const concept of SEMANTIC_CONCEPTS) {
    if (concept.pattern.test(cleaned)) {
      for (const anchor of concept.anchors) {
        weightedFeatures.push({ token: `c:${anchor}`, weight: 1.8 });
      }
    }
  }

  for (const f of weightedFeatures) {
    const hash = crypto.createHash("sha256").update(f.token).digest();
    const bucket = hash[0] % HYBRID_EMBEDDING_DIM;
    const sign = (hash[1] & 1) === 0 ? 1 : -1;
    vec[bucket] += sign * f.weight;
  }

  let norm = 0;
  for (let i = 0; i < HYBRID_EMBEDDING_DIM; i++) norm += vec[i] * vec[i];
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

export function toPgVectorLiteral(vec: number[]): string {
  return `[${vec.join(",")}]`;
}

function charTrigrams(text: string): Set<string> {
  const s = text.toLowerCase().replace(/[^a-z0-9]/g, "");
  const out = new Set<string>();
  for (let i = 0; i <= s.length - 3; i++) {
    out.add(s.slice(i, i + 3));
  }
  return out;
}

/**
 * Sparse lexical + fuzzy trigram similarity score in [0..infinity).
 */
export function computeLexicalScore(query: string, docText: string): number {
  const qNorm = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const dNorm = docText.toLowerCase();
  if (!qNorm) return 0;

  let score = 0;
  if (dNorm.includes(qNorm)) score += 3.0;

  const qTokens = qNorm.split(" ").filter((t) => t.length > 1);
  const dTrigrams = charTrigrams(dNorm);

  for (const tok of qTokens) {
    if (dNorm.includes(tok)) {
      score += 1.2;
    } else if (tok.length >= 4) {
      const qTri = charTrigrams(tok);
      let hits = 0;
      for (const g of qTri) {
        if (dTrigrams.has(g)) hits++;
      }
      const ratio = qTri.size > 0 ? hits / qTri.size : 0;
      if (ratio >= 0.45) score += ratio * 1.1;
    }
  }

  return score;
}

export interface HybridCandidate<T> {
  id: string;
  item: T;
  docText: string;
  embedding?: number[];
  boost?: number;
}

export interface HybridScored<T> {
  item: T;
  rrfScore: number;
  vectorScore: number;
  lexicalScore: number;
}

/**
 * Combines Dense Vector Similarity + Sparse Lexical Score using Reciprocal Rank Fusion (RRF).
 */
export function rankHybridRRF<T>(
  query: string,
  candidates: Array<HybridCandidate<T>>,
  options: { vectorWeight?: number; lexicalWeight?: number; limit?: number } = {}
): Array<HybridScored<T>> {
  if (candidates.length === 0) return [];
  const vectorWeight = options.vectorWeight ?? 1.0;
  const lexicalWeight = options.lexicalWeight ?? 1.0;
  const limit = options.limit ?? candidates.length;

  const qVec = computeSemanticEmbedding(query);
  const scored = candidates.map((c) => {
    const vec = c.embedding ?? computeSemanticEmbedding(c.docText);
    const vectorScore = cosineSimilarity(qVec, vec);
    const lexicalScore = computeLexicalScore(query, c.docText);
    return {
      item: c.item,
      id: c.id,
      vectorScore,
      lexicalScore,
      boost: c.boost ?? 0
    };
  });

  const byVec = [...scored].sort((a, b) => b.vectorScore - a.vectorScore);
  const byLex = [...scored].sort((a, b) => b.lexicalScore - a.lexicalScore);

  const vecRank = new Map<string, number>();
  const lexRank = new Map<string, number>();
  byVec.forEach((s, i) => vecRank.set(s.id, i + 1));
  byLex.forEach((s, i) => lexRank.set(s.id, i + 1));

  const fused: Array<HybridScored<T>> = scored.map((s) => {
    const rv = vecRank.get(s.id) ?? candidates.length;
    const rl = lexRank.get(s.id) ?? candidates.length;
    const rrfScore =
      vectorWeight / (RRF_K + rv) +
      (s.lexicalScore > 0 ? lexicalWeight / (RRF_K + rl) : 0) +
      s.boost;
    return {
      item: s.item,
      rrfScore,
      vectorScore: Math.round(s.vectorScore * 1000) / 1000,
      lexicalScore: Math.round(s.lexicalScore * 1000) / 1000
    };
  });

  fused.sort((a, b) => b.rrfScore - a.rrfScore);
  return fused.slice(0, limit);
}

/**
 * Checks if a query looks like an explicit proper-noun restaurant lookup with numbers
 * (e.g. "Spice House 7") where strict lexical matching MUST apply so missing restaurants
 * do not falsely fuzzy-match unrelated kitchens.
 */
export function isStrictEntityQuery(query?: string): boolean {
  if (!query) return false;
  return /\b[A-Za-z]+\s+\d+\b/.test(query.trim()) || /\bR\d{3}\b/i.test(query.trim());
}
