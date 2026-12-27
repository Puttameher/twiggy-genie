"use client";

import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Minus,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2
} from "lucide-react";
import type { CartView, OrderView, TurnGateState } from "@/lib/types";
import { VegMark } from "./Marks";
import { OrderCycleTracker } from "./OrderCycleTracker";

interface SafetyReceiptProps {
  cart: CartView | null;
  gateState?: TurnGateState;
  placedOrder?: OrderView | null;
  busy?: boolean;
  constraintsEnabled?: boolean;
  onToggleConstraints?: () => void;
  onUpdateQty?: (dishId: string, nextQty: number) => void;
  onClearCart?: () => void;
  onPreview?: () => void;
  onConfirmOrder?: () => void;
  onAckOverBudget?: () => void;
  onAckHighValue?: () => void;
  onCancelOrder?: (orderId: string) => void;
  onDismissOrder?: () => void;
}

export function SafetyReceipt({
  cart,
  gateState,
  placedOrder,
  busy = false,
  constraintsEnabled = true,
  onToggleConstraints,
  onUpdateQty,
  onClearCart,
  onPreview,
  onConfirmOrder,
  onAckOverBudget,
  onAckHighValue,
  onCancelOrder,
  onDismissOrder
}: SafetyReceiptProps) {
  const hasBudgetCap = Boolean(cart && cart.effectiveBudget > 0);
  const budgetPct =
    cart && hasBudgetCap
      ? Math.min(100, Math.round((cart.total / Math.max(cart.effectiveBudget, 1)) * 100))
      : 0;
  const overBudget = Boolean(cart && hasBudgetCap && cart.total > cart.effectiveBudget);
  const hasBlock = cart ? cart.checks.some((c) => c.status === "blocked") : false;
  const trackingActiveOrder = Boolean(placedOrder && (!cart || cart.items.length === 0));

  return (
    <aside
      aria-label="Safety Receipt kitchen ticket"
      className="glass-card relative flex h-full flex-col justify-between overflow-hidden rounded-3xl"
    >
      <div>
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3.5">
        <div>
          <p className="text-[11px] font-medium tracking-[0.14em] uppercase" style={{ color: "var(--ink-muted)" }}>
            {trackingActiveOrder ? "Live Kitchen Cycle" : "Kitchen Order Ticket"}
          </p>
          <div className="mt-1 flex items-center gap-2">
            <h2 className="font-display text-xl font-bold leading-tight">
              {trackingActiveOrder ? "Order Tracker" : "Safety Receipt"}
            </h2>
            {hasBlock && !trackingActiveOrder ? (
              <ShieldAlert className="h-4.5 w-4.5" style={{ color: "var(--chilli)" }} />
            ) : (
              <span
                className="inline-flex h-5 w-5 items-center justify-center rounded-full"
                style={{ backgroundColor: "var(--chutney)", color: "#0B1510" }}
              >
                <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2.6} />
              </span>
            )}
          </div>
        </div>

        {cart && cart.etaMinutes !== null ? (
          <div
            className="inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-semibold tabular-nums"
            style={{ borderColor: "var(--border)", backgroundColor: "rgba(255,255,255,0.04)" }}
          >
            <Clock className="h-3.5 w-3.5" />
            {cart.etaMinutes}m
          </div>
        ) : (
          <Link
            href="/orders"
            className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors hover:border-white/30"
            style={{ borderColor: "var(--border)", backgroundColor: "rgba(255,255,255,0.05)" }}
          >
            All Orders <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>

      {/* Body: morphs into OrderCycleTracker on confirm, or active Cart Ticket, or Blank */}
      <div className="flex flex-1 flex-col space-y-3.5 px-5 pb-5">
        {trackingActiveOrder && placedOrder ? (
          <OrderCycleTracker
            order={placedOrder}
            compact
            busy={busy}
            onCancel={onCancelOrder}
            onNewOrder={onDismissOrder}
          />
        ) : !cart || cart.items.length === 0 ? (
          <div
            className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed px-5 py-10 text-center"
            style={{ borderColor: "var(--ticket-border)", backgroundColor: "rgba(255,255,255,0.02)" }}
          >
            <div className="inline-flex items-center gap-2 text-sm font-semibold">
              <span
                className="inline-flex h-5 w-5 items-center justify-center rounded-full"
                style={{ backgroundColor: "var(--chutney)", color: "#0B1510" }}
              >
                <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2.6} />
              </span>
              Your ticket is blank
            </div>
            <p className="mt-2 text-xs leading-relaxed" style={{ color: "var(--ink-muted)" }}>
              Ask Genie or browse menus to add safe dishes.
              <br />
              Every check updates here live.
            </p>
          </div>
        ) : (
          <div
            className="space-y-3 rounded-2xl border border-dashed p-4"
            style={{ borderColor: "var(--ticket-border)", backgroundColor: "rgba(255,255,255,0.02)" }}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">{cart.restaurantName}</span>
              {onClearCart && (
                <button
                  type="button"
                  onClick={onClearCart}
                  disabled={busy}
                  className="inline-flex items-center gap-1 text-[11px] font-medium hover:underline"
                  style={{ color: "var(--ink-muted)" }}
                >
                  <Trash2 className="h-3 w-3" /> Clear
                </button>
              )}
            </div>

            <ul className="divide-y divide-dashed" style={{ borderColor: "var(--ticket-border)" }}>
              {cart.items.map((item) => (
                <li key={item.dishId} className="flex items-start justify-between gap-2 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <VegMark type={item.vegType} jain={item.jainFriendly} />
                      <span className="truncate text-xs font-semibold">{item.name}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] tabular-nums" style={{ color: "var(--ink-muted)" }}>
                      ₹{item.unitPrice} each · {item.prepMinutes}m prep
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {onUpdateQty && (
                      <div className="inline-flex items-center rounded-md border" style={{ borderColor: "var(--border)" }}>
                        <button
                          type="button"
                          onClick={() => onUpdateQty(item.dishId, item.quantity - 1)}
                          disabled={busy}
                          aria-label={`Decrease quantity of ${item.name}`}
                          className="p-1"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-5 text-center text-[11px] font-semibold tabular-nums">{item.quantity}</span>
                        <button
                          type="button"
                          onClick={() => onUpdateQty(item.dishId, item.quantity + 1)}
                          disabled={busy}
                          aria-label={`Increase quantity of ${item.name}`}
                          className="p-1"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                    <span className="w-11 text-right text-xs font-bold tabular-nums">₹{item.lineTotal}</span>
                  </div>
                </li>
              ))}
            </ul>

            <div className="space-y-1.5 border-t border-dashed pt-3" style={{ borderColor: "var(--ticket-border)" }}>
              <div className="flex items-baseline justify-between">
                <span className="text-[11px]" style={{ color: "var(--ink-muted)" }}>Total (DB-verified)</span>
                <span className="font-display text-xl font-bold tabular-nums">₹{cart.total}</span>
              </div>
              {hasBudgetCap && (
                <>
                  <div className="flex items-center justify-between text-[11px] tabular-nums" style={{ color: "var(--ink-muted)" }}>
                    <span>Budget cap ₹{cart.effectiveBudget}</span>
                    <span style={{ color: overBudget ? "var(--chilli)" : "var(--chutney)" }}>
                      {overBudget ? `+₹${cart.total - cart.effectiveBudget} over` : `₹${cart.effectiveBudget - cart.total} left`}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: "rgba(255,255,255,0.08)" }}>
                    <div
                      className="h-full transition-all duration-300"
                      style={{ width: `${budgetPct}%`, backgroundColor: overBudget ? "var(--chilli)" : "var(--chutney)" }}
                    />
                  </div>
                </>
              )}
            </div>

            <ul className="space-y-1.5 border-t border-dashed pt-3" style={{ borderColor: "var(--ticket-border)" }}>
              {cart.checks.map((check) => {
                const Icon =
                  check.status === "passed"
                    ? CheckCircle2
                    : check.status === "warning"
                      ? AlertTriangle
                      : ShieldAlert;
                const color =
                  check.status === "passed"
                    ? "var(--chutney)"
                    : check.status === "warning"
                      ? "var(--marigold)"
                      : "var(--chilli)";
                return (
                  <li key={check.name} className="flex items-start gap-2 text-[11px]">
                    <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color }} />
                    <div>
                      <span className="font-semibold">{check.name}:</span>{" "}
                      <span style={{ color: "var(--ink-muted)" }}>{check.detail}</span>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="space-y-2 pt-2">
              {gateState?.sawOverBudgetWarning && onAckOverBudget && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onAckOverBudget}
                  className="w-full rounded-xl border px-3 py-2 text-xs font-semibold"
                  style={{ borderColor: "var(--marigold)", backgroundColor: "rgba(226,179,132,0.14)", color: "var(--marigold)" }}
                >
                  Acknowledge Over Budget
                </button>
              )}
              {gateState?.sawHighValueWarning && onAckHighValue && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onAckHighValue}
                  className="w-full rounded-xl border px-3 py-2 text-xs font-semibold"
                  style={{ borderColor: "var(--chilli)", backgroundColor: "rgba(240,108,120,0.1)", color: "var(--chilli)" }}
                >
                  Confirm High Value (&gt; ₹2,000)
                </button>
              )}
              {gateState?.pendingConfirmationId && onConfirmOrder ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onConfirmOrder}
                  className="w-full rounded-xl px-4 py-2.5 text-sm font-semibold transition-transform active:scale-[0.98]"
                  style={{ backgroundColor: "var(--chutney)", color: "#0B1510" }}
                >
                  {busy ? "Placing order…" : `Confirm & Send · ₹${cart.total}`}
                </button>
              ) : (
                onPreview && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onPreview}
                    className="copper-send-btn w-full rounded-xl px-4 py-2.5 text-sm font-semibold transition-opacity hover:opacity-95"
                  >
                    {busy ? "Checking Safety Kernel…" : "Preview & Run Checks"}
                  </button>
                )
              )}
            </div>
          </div>
        )}
      </div>
      </div>

      {/* Bottom footer stack pinned cleanly to the bottom edge */}
      <div className="space-y-3 px-5 pb-5">
        {/* Diet / Allergens bar + explicit user-controlled toggle */}
        {cart && (
          <div
            className="space-y-2 rounded-2xl border px-4 py-3 text-xs"
            style={{ borderColor: "var(--border)", backgroundColor: "rgba(255,255,255,0.025)" }}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span style={{ color: "var(--ink-muted)" }}>Diet:</span>
              <span
                className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize"
                style={{ backgroundColor: "rgba(198,144,94,0.22)", color: "var(--marigold)" }}
              >
                {cart.effectiveDiet}
              </span>
              <span className="h-3.5 w-px" style={{ backgroundColor: "var(--border)" }} />
              <span style={{ color: "var(--ink-muted)" }}>Allergens:</span>
              <span
                className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor:
                    cart.effectiveAllergens.length > 0 ? "rgba(255,255,255,0.08)" : "rgba(56,201,133,0.16)",
                  color: cart.effectiveAllergens.length > 0 ? "var(--ink)" : "var(--chutney)"
                }}
              >
                {cart.effectiveAllergens.length > 0 ? cart.effectiveAllergens.join(", ") : "none"}
              </span>
            </div>

            {onToggleConstraints && (
              <div className="flex items-center justify-between border-t pt-2" style={{ borderColor: "var(--border-subtle)" }}>
                <span className="text-[11px]" style={{ color: "var(--ink-muted)" }}>
                  Default profile constraints
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={constraintsEnabled}
                  disabled={busy}
                  onClick={onToggleConstraints}
                  className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold transition-colors"
                  style={{
                    borderColor: constraintsEnabled ? "var(--chutney)" : "var(--border)",
                    backgroundColor: constraintsEnabled ? "rgba(56,201,133,0.14)" : "rgba(255,255,255,0.04)",
                    color: constraintsEnabled ? "var(--chutney)" : "var(--ink-muted)"
                  }}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: constraintsEnabled ? "var(--chutney)" : "var(--ink-muted)" }}
                  />
                  {constraintsEnabled ? "ON" : "OFF"}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Bottom Food Safety First glass strip matching exact screenshot */}
        <div
          className="relative overflow-hidden rounded-2xl border p-4"
          style={{
            borderColor: "var(--border)",
            background:
              "radial-gradient(ellipse 60% 100% at 96% 80%, rgba(210,146,90,0.34) 0%, rgba(24,20,18,0.65) 75%)"
          }}
        >
          <div className="flex items-center gap-3.5">
            <span
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
              style={{
                borderColor: "rgba(226,179,132,0.35)",
                backgroundColor: "rgba(226,179,132,0.12)",
                color: "var(--marigold)"
              }}
            >
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-bold leading-snug">Food Safety First</p>
              <p className="text-[11px]" style={{ color: "var(--ink-muted)" }}>
                Real-time allergen &amp; diet checks
              </p>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
