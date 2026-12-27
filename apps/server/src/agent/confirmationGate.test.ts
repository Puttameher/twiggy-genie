import { describe, expect, it } from "vitest";
import {
  checkPlaceOrderGate,
  checkPreviewGate,
  extractGateStateFromPreviewResult,
  type TurnGateState
} from "./confirmationGate.js";

const EMPTY_STATE: TurnGateState = {
  pendingConfirmationId: null,
  sawOverBudgetWarning: false,
  sawHighValueWarning: false
};

describe("Server-Enforced Confirmation Gate", () => {
  it("blocks place_order when no prior preview was shown", () => {
    const res = checkPlaceOrderGate(
      { confirmationId: "cfm_abc123" },
      EMPTY_STATE,
      "yes please order it"
    );
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain("GUARDRAIL_BLOCKED");
  });

  it("blocks place_order if confirmationId differs from the previewed turn", () => {
    const state: TurnGateState = {
      ...EMPTY_STATE,
      pendingConfirmationId: "cfm_old_preview"
    };
    const res = checkPlaceOrderGate(
      { confirmationId: "cfm_same_turn_new" },
      state,
      "yes"
    );
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain("current turn");
  });

  it("blocks place_order when user message is not affirmative", () => {
    const state: TurnGateState = {
      ...EMPTY_STATE,
      pendingConfirmationId: "cfm_ready"
    };
    const res = checkPlaceOrderGate(
      { confirmationId: "cfm_ready" },
      state,
      "what is the ETA?"
    );
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain("Explicit user confirmation");
  });

  it("allows place_order after prior preview + affirmative reply or Confirm click", () => {
    const state: TurnGateState = {
      ...EMPTY_STATE,
      pendingConfirmationId: "cfm_ready"
    };
    expect(checkPlaceOrderGate({ confirmationId: "cfm_ready" }, state, "yes").allowed).toBe(true);
    expect(checkPlaceOrderGate({ confirmationId: "cfm_ready" }, state, "haan kar do").allowed).toBe(true);
    expect(checkPlaceOrderGate({ confirmationId: "cfm_ready" }, state, "yeah bro confirm").allowed).toBe(true);
    expect(checkPlaceOrderGate({ confirmationId: "cfm_ready" }, state, "yes what is the ETA?").allowed).toBe(false);
    expect(checkPlaceOrderGate({ confirmationId: "cfm_ready" }, state, "wait no don't").allowed).toBe(false);
    expect(
      checkPlaceOrderGate({ confirmationId: "cfm_ready" }, state, "", { confirmOrderClick: true })
        .allowed
    ).toBe(true);
  });

  it("blocks OVER_BUDGET and HIGH_VALUE acks before warnings were shown in a prior turn", () => {
    const budgetBlock = checkPreviewGate({ ackOverBudget: true }, EMPTY_STATE, "yes order it");
    expect(budgetBlock.allowed).toBe(false);
    expect(budgetBlock.reason).toContain("OVER_BUDGET");

    const hvBlock = checkPreviewGate({ ackHighValue: true }, EMPTY_STATE, "yes order it");
    expect(hvBlock.allowed).toBe(false);
    expect(hvBlock.reason).toContain("HIGH_VALUE");
  });

  it("allows OVER_BUDGET and HIGH_VALUE acks only after prior warnings + explicit ack", () => {
    const state: TurnGateState = {
      pendingConfirmationId: null,
      sawOverBudgetWarning: true,
      sawHighValueWarning: true
    };
    expect(
      checkPreviewGate({ ackOverBudget: true }, state, "what else is there?").allowed
    ).toBe(false);
    expect(
      checkPreviewGate({ ackOverBudget: true }, state, "yes over budget is fine").allowed
    ).toBe(true);
    expect(
      checkPreviewGate({ ackHighValue: true }, state, "yes confirm above 2000").allowed
    ).toBe(true);
    expect(
      checkPreviewGate({ ackOverBudget: true, ackHighValue: true }, state, "", {
        ackOverBudgetClick: true,
        ackHighValueClick: true
      }).allowed
    ).toBe(true);
  });

  it("extracts gate state from MCP preview_order structuredContent and JSON text", () => {
    const warned = extractGateStateFromPreviewResult(
      {
        structuredContent: {
          allowed: false,
          confirmationId: null,
          requiresBudgetAck: true,
          requiresHighValueAck: true
        }
      },
      EMPTY_STATE
    );
    expect(warned).toEqual({
      pendingConfirmationId: null,
      sawOverBudgetWarning: true,
      sawHighValueWarning: true
    });

    const ready = extractGateStateFromPreviewResult(
      {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              allowed: true,
              confirmationId: "cfm_next_turn",
              requiresBudgetAck: false,
              requiresHighValueAck: false
            })
          }
        ]
      },
      warned
    );
    expect(ready).toEqual({
      pendingConfirmationId: "cfm_next_turn",
      sawOverBudgetWarning: false,
      sawHighValueWarning: false
    });
  });
});
