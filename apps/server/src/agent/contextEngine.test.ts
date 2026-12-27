import { describe, expect, it } from "vitest";
import {
  extractMemoriesFromChat,
  formatContextPromptBlock,
  HOT_WINDOW_SIZE,
  partitionContextWindow
} from "./contextEngine.js";

describe("3-Tier LLM Context Engine", () => {
  it("keeps the hot window at last 6 messages and compresses older turns without inventing a budget", () => {
    const messages = Array.from({ length: 10 }, (_, idx) => ({
      role: (idx % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      content:
        idx === 0
          ? "show me spicy south indian food"
          : idx === 2
            ? "avoid mushroom please"
            : `turn ${idx}`,
      toolTrace:
        idx === 1
          ? [
              {
                toolName: "get_menu",
                input: { restaurantId: "R001" },
                blockedByGate: false,
                durationMs: 12,
                outputSummary: {
                  structuredContent: {
                    restaurant: { id: "R001", name: "Chaat Hub 1" },
                    dishes: [{ id: "D0001", name: "Idli Sambar (Combo)", price: 343, spiceLevel: 2 }]
                  }
                }
              }
            ]
          : []
    }));

    const { hotWindow, summary } = partitionContextWindow(messages);
    expect(hotWindow).toHaveLength(HOT_WINDOW_SIZE);
    expect(summary.olderTurnsCount).toBe(4);
    expect(summary.spicePreference).toBe("spicy");
    expect(summary.sessionBudget).toBeUndefined();
    expect(summary.dislikedNotes).toContain("mushroom");
    expect(summary.lastRestaurantId).toBe("R001");
    expect(summary.lastDishesShown?.[0].id).toBe("D0001");
  });

  it("extracts soft preferences cleanly and formats soft-hint Hybrid RAG block", () => {
    const mems = extractMemoriesFromChat("I love spicy biryani and hate mushroom");
    expect(mems.some((m) => m.factText.includes("spicy"))).toBe(true);
    expect(mems.some((m) => m.factText.includes("biryani"))).toBe(true);
    expect(mems.some((m) => m.category === "avoid" && m.factText.includes("mushroom"))).toBe(true);

    const block = formatContextPromptBlock(
      { olderTurnsCount: 4, spicePreference: "spicy" },
      [
        {
          id: "m1",
          factText: "Likes ordering biryani",
          category: "preference",
          source: "chat",
          confidence: 0.9,
          updatedAt: new Date().toISOString()
        }
      ]
    );
    expect(block).toContain("SESSION CONTEXT");
    expect(block).toContain("HYBRID RAG USER PREFERENCES");
    expect(block).toContain("Safety Kernel always overrides");
  });
});
