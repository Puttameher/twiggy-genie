import { describe, expect, it } from "vitest";
import {
  buildRollingSummary,
  computeLocalEmbedding,
  cosineSimilarity,
  extractMemoriesFromChat,
  formatContextPromptBlock,
  HOT_WINDOW_SIZE,
  partitionContextWindow
} from "./contextEngine.js";

describe("3-Tier LLM Context Engine", () => {
  it("keeps the hot window capped at the last 6 messages and compresses older turns", () => {
    const messages = Array.from({ length: 10 }, (_, idx) => ({
      role: (idx % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      content: idx === 0 ? "show me spicy food under 350" : `turn ${idx}`,
      toolTrace:
        idx === 1
          ? [
              {
                toolName: "get_menu",
                input: { restaurantId: "R050" },
                blockedByGate: false,
                durationMs: 12,
                outputSummary: {
                  structuredContent: {
                    restaurant: { id: "R050", name: "Spice Point 50" },
                    dishes: [{ id: "D1234", name: "Chicken Roll", price: 204 }]
                  }
                }
              }
            ]
          : []
    }));

    const { hotWindow, summary } = partitionContextWindow(messages);
    expect(hotWindow).toHaveLength(HOT_WINDOW_SIZE);
    expect(summary.olderTurnsCount).toBe(4);
    expect(summary.activeMood).toBe("spicy");
    expect(summary.sessionBudget).toBe(350);
    expect(summary.lastRestaurantId).toBe("R050");
    expect(summary.lastDishesShown?.[0].id).toBe("D1234");
  });

  it("ranks semantically matching pgvector embeddings higher via cosine similarity", () => {
    const q = computeLocalEmbedding("spicy biryani tonight");
    const biryani = computeLocalEmbedding("Likes ordering biryani");
    const dessert = computeLocalEmbedding("Enjoys sweet mango ice cream");
    expect(cosineSimilarity(q, biryani)).toBeGreaterThan(cosineSimilarity(q, dessert));
  });

  it("extracts soft preferences from chat without touching safety rules", () => {
    const mems = extractMemoriesFromChat("I love spicy biryani and hate mushroom");
    expect(mems.some((m) => m.factText.includes("spicy"))).toBe(true);
    expect(mems.some((m) => m.factText.includes("biryani"))).toBe(true);
    expect(mems.some((m) => m.category === "avoid" && m.factText.includes("mushroom"))).toBe(true);

    const block = formatContextPromptBlock(
      { olderTurnsCount: 4, activeMood: "spicy" },
      [{ id: "m1", factText: "Likes ordering biryani", category: "preference", source: "chat", confidence: 0.9, updatedAt: new Date().toISOString() }]
    );
    expect(block).toContain("SESSION CONTEXT");
    expect(block).toContain("Safety Kernel always overrides");
  });
});
