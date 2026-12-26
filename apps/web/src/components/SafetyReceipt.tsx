"use client";

import { AlertTriangle, CheckCircle2, Clock, Minus, Plus, ShieldAlert, Trash2 } from "lucide-react";
import type { CartView, OrderView, TurnGateState } from "@/lib/types";
import { VegMark } from "./Marks";

interface SafetyReceiptProps {
  cart: CartView | null;
  gateState?: TurnGateState;
  placedOrder?: OrderView | null;
  busy?: boolean;
  onUpdateQty?: (dishId: string, nextQty: number) => void;
  onClearCart?: () => void;
  onPreview?: () => void;
  onConfirmOrder?: () => void;
  onAckOverBudget?: () => void;
  onAckHighValue?: () => void;
}

export function SafetyReceipt({
  cart,
  gateState,
  placedOrder,
  busy = false,
  onUpdateQty,
  onClearCart,
  onPreview,
  onConfirmOrder,
  onAckOverBudget,
  onAckHighValue
}: SafetyReceiptProps) {
  const budgetPct = cart
    ? Math.min(100, Math.round((cart.total / Math.max(cart.effectiveBudget, 1)) * 100))
    : 0;
  const overBudget = cart ? cart.total > cart.effectiveBudget : false;

  return (
    <aside
      aria-label="Safety Receipt kitchen ticket"
      className="relative rounded-t-xl border shadow-sm"
      style={{
        backgroundColor: "var(--ticket-bg)",
        borderColor: "var(--ticket-border)"
      }}
    >
      {/* Ticket Header */}
      <div
        className="flex items-center justify-between border-b border-dashed px-4 py-3"
        style={{ borderColor: "var(--ticket-border)" }}
      >
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color: "var(--ink-muted)" }}>
            Kitchen Order Ticket
          </p>
          <h2 className="font-display text-lg font-bold leading-tight">Safety Receipt</h2>
        </div>
        {cart && cart.etaMinutes !== null && (
          <div
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums"
            style={{ backgroundColor: "var(--surface-alt)" }}
          >
            <Clock className="h-3.5 w-3.5" />
            {cart.etaMinutes} min
          </div>
        )}
      </div>

      {/* Sent to kitchen stamp */}
      {placedOrder && (
        <div className="px-4 pt-4">
          <div
            className="stamp-sent inline-block rounded border-2 px-3 py-1 font-display text-sm font-extrabold uppercase tracking-[0.14em]"
            style={{
              borderColor: "var(--chutney)",
              color: "var(--chutney)"
            }}
          >
            Sent to Kitchen · {placedOrder.status}
          </div>
          <p className="mt-2 text-xs tabular-nums" style={{ color: "var(--ink-muted)" }}>
            Order {placedOrder.id} · ₹{placedOrder.total} · {placedOrder.restaurantName}
          </p>
        </div>
      )}

      {/* Body */}
      <div className="space-y-4 px-4 py-4">
        {!cart || cart.items.length === 0 ? (
          <div className="rounded-lg border border-dashed p-4 text-center" style={{ borderColor: "var(--ticket-border)" }}>
            <p className="text-sm font-medium">Your ticket is blank</p>
            <p className="mt-1 text-xs" style={{ color: "var(--ink-muted)" }}>
              Ask Genie or browse menus to add safe dishes. Every check updates here live.
            </p>
          </div>
        ) : (
          <>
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

            {/* Line Items */}
            <ul className="divide-y divide-dashed" style={{ borderColor: "var(--ticket-border)" }}>
              {cart.items.map((item) => (
                <li key={item.dishId} className="flex items-start justify-between gap-2 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <VegMark type={item.vegType} jain={item.jainFriendly} />
                      <span className="truncate text-sm font-medium">{item.name}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] tabular-nums" style={{ color: "var(--ink-muted)" }}>
                      ₹{item.unitPrice} each · {item.prepMinutes}m prep
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {onUpdateQty && (
                      <div
                        className="inline-flex items-center rounded border"
                        style={{ borderColor: "var(--ticket-border)" }}
                      >
                        <button
                          type="button"
                          onClick={() => onUpdateQty(item.dishId, item.quantity - 1)}
                          disabled={busy}
                          aria-label={`Decrease quantity of ${item.name}`}
                          className="p-1"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-5 text-center text-xs font-semibold tabular-nums">
                          {item.quantity}
                        </span>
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
                    <span className="w-12 text-right text-sm font-semibold tabular-nums">
                      ₹{item.lineTotal}
                    </span>
                  </div>
                </li>
              ))}
            </ul>

            {/* Total vs Budget */}
            <div className="space-y-1.5 border-t border-dashed pt-3" style={{ borderColor: "var(--ticket-border)" }}>
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-medium" style={{ color: "var(--ink-muted)" }}>
                  Total (DB-verified)
                </span>
                <span className="font-display text-xl font-bold tabular-nums">₹{cart.total}</span>
              </div>
              <div className="flex items-center justify-between text-[11px] tabular-nums" style={{ color: "var(--ink-muted)" }}>
                <span>Budget cap: ₹{cart.effectiveBudget}</span>
                <span style={{ color: overBudget ? "var(--chilli)" : "var(--chutney)" }}>
                  {overBudget ? `+₹${cart.total - cart.effectiveBudget} over` : `₹${cart.effectiveBudget - cart.total} left`}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: "var(--surface-alt)" }}>
                <div
                  className="h-full transition-all"
                  style={{
                    width: `${budgetPct}%`,
                    backgroundColor: overBudget ? "var(--chilli)" : "var(--chutney)"
                  }}
                />
              </div>
            </div>

            {/* Active Safety Kernel Checks */}
            <div className="space-y-1.5 border-t border-dashed pt-3" style={{ borderColor: "var(--ticket-border)" }}>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: "var(--ink-muted)" }}>
                Safety Kernel Checks
              </p>
              <ul className="space-y-1.5">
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
                    <li key={check.name} className="flex items-start gap-2 text-xs">
                      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color }} />
                      <div>
                        <span className="font-semibold">{check.name}:</span>{" "}
                        <span style={{ color: "var(--ink-muted)" }}>{check.detail}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

      {/* Explicit Confirmation Gate Controls */}
            <div className="space-y-2 border-t border-dashed pt-3" style={{ borderColor: "var(--ticket-border)" }}>
              {gateState?.sawOverBudgetWarning && onAckOverBudget && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onAckOverBudget}
                  className="w-full rounded-xl border px-3 py-2 text-xs font-semibold transition-colors hover:opacity-90"
                  style={{ borderColor: "var(--marigold)", backgroundColor: "color-mix(in srgb, var(--marigold) 14%, transparent)", color: "var(--marigold)" }}
                >
                  Acknowledge Over Budget
                </button>
              )}

              {gateState?.sawHighValueWarning && onAckHighValue && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onAckHighValue}
                  className="w-full rounded-xl border px-3 py-2 text-xs font-semibold transition-colors hover:opacity-90"
                  style={{ borderColor: "var(--chilli)", backgroundColor: "color-mix(in srgb, var(--chilli) 10%, transparent)", color: "var(--chilli)" }}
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
                    className="w-full rounded-xl px-4 py-2.5 text-sm font-semibold transition-transform active:scale-[0.98] hover:opacity-95"
                    style={{ backgroundColor: "var(--ink)", color: "var(--canvas)" }}
                  >
                    {busy ? "Checking Safety Kernel…" : "Preview & Run Checks"}
                  </button>
                )
              )}
            </div>
          </>
        )}

        {/* Active restrictions footer */}
        {cart && (
          <div className="rounded-md px-2.5 py-2 text-[11px]" style={{ backgroundColor: "var(--surface-alt)", color: "var(--ink-muted)" }}>
            Diet: <strong style={{ color: "var(--ink)" }}>{cart.effectiveDiet}</strong> · Allergens:{" "}
            <strong style={{ color: "var(--ink)" }}>
              {cart.effectiveAllergens.length > 0 ? cart.effectiveAllergens.join(", ") : "none"}
            </strong>
          </div>
        )}
      </div>

      {/* Serrated bottom border */}
      <div className="ticket-edge h-2.5 w-full" aria-hidden="true" />
    </aside>
  );
}
