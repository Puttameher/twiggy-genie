import { describe, expect, it } from "vitest";
import {
  computeLexicalScore,
  computeSemanticEmbedding,
  cosineSimilarity,
  isStrictEntityQuery,
  rankHybridRRF
} from "./hybridRag.js";

describe("Hybrid RAG Engine (Dense Vector + Sparse Lexical + RRF)", () => {
  it("bridges Hinglish, typos, and culinary concepts via semantic embeddings", () => {
    const qTeekha = computeSemanticEmbedding("teekha dinner");
    const spicyDoc = computeSemanticEmbedding("Chilli Paneer North Indian spicy masala");
    const dessertDoc = computeSemanticEmbedding("Chocolate Ice Cream Desserts sweet");
    expect(cosineSimilarity(qTeekha, spicyDoc)).toBeGreaterThan(
      cosineSimilarity(qTeekha, dessertDoc)
    );

    // Fuzzy trigram lexical matching handles typos cleanly
    expect(computeLexicalScore("biriyani", "Hyderabadi Dum Biryani Mumbai")).toBeGreaterThan(0.5);
  });

  it("fuses vector + lexical rankings with Reciprocal Rank Fusion (RRF)", () => {
    const ranked = rankHybridRRF("spicy masala dosa", [
      { id: "r1", item: { name: "Dosa Plaza" }, docText: "Dosa Plaza South Indian Mysore Masala Dosa" },
      { id: "r2", item: { name: "Sugar Bowl" }, docText: "Sugar Bowl Desserts Chocolate Cake" },
      { id: "r3", item: { name: "Wok Express" }, docText: "Wok Express Chinese Schezwan Noodles" }
    ]);

    expect(ranked[0].item.name).toBe("Dosa Plaza");
    expect(ranked[0].rrfScore).toBeGreaterThan(ranked[2].rrfScore);
  });

  it("detects strict entity lookups so missing numbered restaurants stay exact", () => {
    expect(isStrictEntityQuery("Spice House 7")).toBe(true);
    expect(isStrictEntityQuery("R007")).toBe(true);
    expect(isStrictEntityQuery("crispy evening snacks")).toBe(false);
  });
});
