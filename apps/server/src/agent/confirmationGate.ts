/**
 * Server-enforced confirmation gate for Genie.
 *
 * Guarantees in CODE (not prompt text) that:
 * 1. `place_order` cannot run in the same turn that produced the preview or warning.
 * 2. `ackOverBudget: true` cannot run until a new user turn arrives AFTER an OVER_BUDGET warning.
 * 3. `ackHighValue: true` cannot run until a new user turn arrives AFTER a HIGH_VALUE warning.
 * 4. Even then, explicit user confirmation (or a UI button flag) is required.
 */

export interface TurnGateState {
  /** Preview confirmation ID already shown to the user in a PREVIOUS turn. */
  pendingConfirmationId: string | null;
  /** True if a PREVIOUS turn warned the user that the cart is over budget. */
  sawOverBudgetWarning: boolean;
  /** True if a PREVIOUS turn warned the user that the order exceeds ₹2,000. */
  sawHighValueWarning: boolean;
}

export interface UserTurnSignals {
  /** Explicit click on "Confirm Order" button in the UI. */
  confirmOrderClick?: boolean;
  /** Explicit click on "Acknowledge Over Budget" button in the UI. */
  ackOverBudgetClick?: boolean;
  /** Explicit click on "Acknowledge High Value (>₹2,000)" button in the UI. */
  ackHighValueClick?: boolean;
}

const NEGATIVE_OR_QUESTION_RE =
  /\?|^\s*(no|nope|nah|cancel|stop|don't|dont|wait|hold\s+on|change|swap|remove|why|what|which|how|when|where)\b/i;

const AFFIRMATIVE_RE =
  /\b(yes|yep|yeah|yup|ok|okay|sure|confirm|confirmed|go\s+ahead|place\s+(it|the\s+order|order)|order\s+(it|karo|kar\s+do|now)|proceed|haan|hanji|kar\s*do|book\s*(it|karo|kar\s+do)|send\s*(it|to\s+kitchen)|approve[d]?|do\s+it)\b/i;

const BUDGET_ACK_RE =
  /\b(over\s*budget|exceeds?\s*budget|above\s*budget|budget\s*(is\s*)?(fine|ok|okay)|ignore\s*budget|proceed\s*anyway|yes|confirm|go\s+ahead|haan|kar\s+do)\b/i;

const HIGH_VALUE_ACK_RE =
  /\b(high\s*value|above\s*2000|over\s*2000|2,?000|yes\s*i\s*confirm|confirm\s*large|approve\s*large|yes|confirm|go\s+ahead|haan|kar\s+do)\b/i;

export function hasAffirmativeIntent(userText: string): boolean {
  const trimmed = userText.trim();
  if (!trimmed) return false;
  if (NEGATIVE_OR_QUESTION_RE.test(trimmed)) return false;
  return AFFIRMATIVE_RE.test(trimmed);
}

export function hasBudgetAckIntent(userText: string): boolean {
  return BUDGET_ACK_RE.test(userText.trim());
}

export function hasHighValueAckIntent(userText: string): boolean {
  return HIGH_VALUE_ACK_RE.test(userText.trim());
}

export interface GateCheckResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Checks whether a `preview_order` call is permitted to pass acknowledgement flags.
 */
export function checkPreviewGate(
  args: Record<string, unknown>,
  priorState: TurnGateState,
  userText: string,
  signals: UserTurnSignals = {}
): GateCheckResult {
  const wantsBudgetAck = args.ackOverBudget === true;
  const wantsHighValueAck = args.ackHighValue === true;

  if (wantsBudgetAck) {
    if (!priorState.sawOverBudgetWarning && !signals.ackOverBudgetClick) {
      return {
        allowed: false,
        reason:
          "GUARDRAIL_BLOCKED: Cannot acknowledge OVER_BUDGET before the user has seen the budget warning in a prior turn."
      };
    }
    if (!signals.ackOverBudgetClick && !hasBudgetAckIntent(userText)) {
      return {
        allowed: false,
        reason:
          "GUARDRAIL_BLOCKED: Explicit user acknowledgement is required after the OVER_BUDGET warning."
      };
    }
  }

  if (wantsHighValueAck) {
    if (!priorState.sawHighValueWarning && !signals.ackHighValueClick) {
      return {
        allowed: false,
        reason:
          "GUARDRAIL_BLOCKED: Cannot acknowledge HIGH_VALUE (>₹2,000) before the user has seen the high-value warning in a prior turn."
      };
    }
    if (!signals.ackHighValueClick && !hasHighValueAckIntent(userText)) {
      return {
        allowed: false,
        reason:
          "GUARDRAIL_BLOCKED: Separate explicit user acknowledgement is required after the HIGH_VALUE (>₹2,000) warning."
      };
    }
  }

  return { allowed: true };
}

/**
 * Checks whether `place_order` is permitted to execute in the current turn.
 */
export function checkPlaceOrderGate(
  args: Record<string, unknown>,
  priorState: TurnGateState,
  userText: string,
  signals: UserTurnSignals = {}
): GateCheckResult {
  const confirmationId =
    typeof args.confirmationId === "string" ? args.confirmationId : null;

  // Must have shown a preview in a PREVIOUS turn (or user clicked Confirm with that ID)
  if (!priorState.pendingConfirmationId) {
    return {
      allowed: false,
      reason:
        "GUARDRAIL_BLOCKED: You must show the user an order preview first and wait for a new reply or Confirm click before calling place_order."
    };
  }

  if (confirmationId && confirmationId !== priorState.pendingConfirmationId) {
    return {
      allowed: false,
      reason:
        "GUARDRAIL_BLOCKED: This confirmationId was generated in the current turn and has not yet been shown to the user. Wait for the user's explicit confirmation."
    };
  }

  if (!signals.confirmOrderClick && !hasAffirmativeIntent(userText)) {
    return {
      allowed: false,
      reason:
        "GUARDRAIL_BLOCKED: Explicit user confirmation ('yes', 'confirm', or clicking Confirm) is required before calling place_order."
    };
  }

  return { allowed: true };
}

/**
 * Inspects a completed `preview_order` tool result to update the gate state
 * that will be enforced on the NEXT user turn.
 */
export function extractGateStateFromPreviewResult(
  result: unknown,
  current: TurnGateState
): TurnGateState {
  const next: TurnGateState = { ...current };
  let parsed: Record<string, unknown> | null = null;

  if (result && typeof result === "object") {
    const obj = result as Record<string, unknown>;
    if (obj.structuredContent && typeof obj.structuredContent === "object") {
      parsed = obj.structuredContent as Record<string, unknown>;
    } else if (Array.isArray(obj.content)) {
      const textItem = obj.content.find(
        (c): c is { type: string; text: string } =>
          Boolean(c && typeof c === "object" && (c as { type?: string }).type === "text")
      );
      if (textItem?.text) {
        try {
          parsed = JSON.parse(textItem.text) as Record<string, unknown>;
        } catch {
          parsed = null;
        }
      }
    } else if ("allowed" in obj) {
      parsed = obj;
    }
  }

  if (!parsed) return next;

  if (parsed.allowed === true && typeof parsed.confirmationId === "string") {
    next.pendingConfirmationId = parsed.confirmationId;
    next.sawOverBudgetWarning = false;
    next.sawHighValueWarning = false;
  } else {
    next.pendingConfirmationId = null;
    if (parsed.requiresBudgetAck === true) next.sawOverBudgetWarning = true;
    if (parsed.requiresHighValueAck === true) next.sawHighValueWarning = true;
  }

  return next;
}
