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
  Ticket,
  Trash2
} from "lucide-react";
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
  const hasBlock = cart ? cart.checks.some((c) => c.status === "blocked") : false;

  return (
    <aside
      aria-label="Safety Receipt kitchen ticket"
      className="relative overflow-hidden rounded-2xl border shadow-2xl shadow-black/40"
      style={{
        backgroundColor: "var(--ticket-bg)",
        borderColor: "var(--ticket-border)"
      }}
    >
      {/* Header matching Image 1 structure in obsidian theme */}
      <div className="flex items-center justify-between gap-3 px-5 pt-5 pb-4">
        <div className="flex items-center gap-3">
          <span
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
            style={{
              backgroundColor: "color-mix(in srgb, var(--marigold) 14%, transparent)",
              borderColor: "color-mix(in srgb, var(--marigold) 30%, transparent)",
              color: "var(--marigold)"
            }}
          >
            <Ticket className="h-4 w-4" />
          </span>
          <div>
            <p className="text-[10px] font-medium tracking-[0.14em] uppercase" style={{ color: "var(--ink-muted)" }}>
              Kitchen Order Ticket
            </p>
            <div className="flex items-center gap-1.5">
              <h2 className="font-display text-base font-bold leading-tight">Safety Receipt</h2>
              {hasBlock ? (
                <ShieldAlert className="h-3.5 w-3.5" style={{ color: "var(--chilli)" }} />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" style={{ color: "var(--chutney)" }} />
              )}
            </div>
          </div>
        </div>

        {cart && cart.etaMinutes !== null ? (
          <div
            className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold tabular-nums"
            style={{ borderColor: "var(--border)", backgroundColor: "var(--surface-alt)" }}
          >
            <Clock className="h-3 w-3" />
            {cart.etaMinutes}m
          </div>
        ) : (
          <Link
            href="/orders"
            className="inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-medium transition-colors hover:opacity-100 opacity-85"
            style={{ borderColor: "var(--border)", backgroundColor: "var(--surface-alt)" }}
          >
            View Orders <ArrowRight className="h-3 w-3" />
          </Link>
        )}
      </div>

      {/* Sent to kitchen stamp */}
      {placedOrder && (
        <div className="px-5 pb-3">
          <div
            className="stamp-sent inline-block rounded-md border-2 px-3 py-1 font-display text-xs font-extrabold uppercase tracking-[0.12em]"
            style={{ borderColor: "var(--chutney)", color: "var(--chutney)" }}
          >
            Sent to Kitchen · {placedOrder.status.replaceAll("_", " ")}
          </div>
          <p className="mt-1.5 text-[11px] tabular-nums" style={{ color: "var(--ink-muted)" }}>
            Order {placedOrder.id} · ₹{placedOrder.total} · {placedOrder.restaurantName}
          </p>
        </div>
      )}

      {/* Body */}
      <div className="space-y-4 px-5 pb-5">
        {!cart || cart.items.length === 0 ? (
          <div
            className="rounded-xl border border-dashed px-4 py-6 text-center"
            style={{ borderColor: "var(--ticket-border)", backgroundColor: "rgba(255,255,255,0.015)" }}
          >
            <div className="inline-flex items-center gap-2 text-sm font-semibold">
              <CheckCircle2 className="h-4 w-4" style={{ color: "var(--chutney)" }} />
              Your ticket is blank
            </div>
            <p className="mt-1.5 text-xs leading-relaxed" style={{ color: "var(--ink-muted)" }}>
              Ask Genie or browse menus to add safe dishes. Every check updates here live.
            </p>
          </div>
        ) : (
          <div
            className="space-y-3 rounded-xl border border-dashed p-3.5"
            style={{ borderColor: "var(--ticket-border)" }}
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
                        <span className="w-5 text-center text-[11px] font-semibold tabular-nums">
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
                    <span className="w-11 text-right text-xs font-bold tabular-nums">₹{item.lineTotal}</span>
                  </div>
                </li>
              ))}
            </ul>

            {/* Total vs Budget */}
            <div className="space-y-1.5 border-t border-dashed pt-3" style={{ borderColor: "var(--ticket-border)" }}>
              <div className="flex items-baseline justify-between">
                <span className="text-[11px]" style={{ color: "var(--ink-muted)" }}>Total (DB-verified)</span>
                <span className="font-display text-xl font-bold tabular-nums">₹{cart.total}</span>
              </div>
              <div className="flex items-center justify-between text-[11px] tabular-nums" style={{ color: "var(--ink-muted)" }}>
                <span>Budget cap ₹{cart.effectiveBudget}</span>
                <span style={{ color: overBudget ? "var(--chilli)" : "var(--chutney)" }}>
                  {overBudget ? `+₹${cart.total - cart.effectiveBudget} over` : `₹${cart.effectiveBudget - cart.total} left`}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: "var(--surface-alt)" }}>
                <div
                  className="h-full transition-all duration-300"
                  style={{
                    width: `${budgetPct}%`,
                    backgroundColor: overBudget ? "var(--chilli)" : "var(--chutney)"
                  }}
                />
              </div>
            </div>

            {/* Checks */}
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

            {/* Gate Controls */}
            <div className="space-y-2 pt-2">
              {gateState?.sawOverBudgetWarning && onAckOverBudget && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onAckOverBudget}
                  className="w-full rounded-xl border px-3 py-2 text-xs font-semibold"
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
                  className="w-full rounded-xl border px-3 py-2 text-xs font-semibold"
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
                    className="w-full rounded-xl px-4 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90"
                    style={{ backgroundColor: "var(--ink)", color: "var(--canvas)" }}
                  >
                    {busy ? "Checking Safety Kernel…" : "Preview & Run Checks"}
                  </button>
                )
              )}
            </div>
          </div>
        )}

        {/* Active restrictions pill row (matches Image 1!) */}
        {cart && (
          <div
            className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2.5 text-[11px]"
            style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
          >
            <span style={{ color: "var(--ink-muted)" }}>Diet</span>
            <span
              className="rounded-md px-2 py-0.5 font-semibold capitalize"
              style={{
                backgroundColor: "color-mix(in srgb, var(--marigold) 16%, transparent)",
                color: "var(--marigold)"
              }}
            >
              {cart.effectiveDiet}
            </span>
            <span className="ml-1" style={{ color: "var(--ink-muted)" }}>Allergens</span>
            <span
              className="rounded-md px-2 py-0.5 font-semibold"
              style={{
                backgroundColor:
                  cart.effectiveAllergens.length > 0
                    ? "color-mix(in srgb, var(--chilli) 14%, transparent)"
                    : "color-mix(in srgb, var(--chutney) 14%, transparent)",
                color: cart.effectiveAllergens.length > 0 ? "var(--chilli)" : "var(--chutney)"
              }}
            >
              {cart.effectiveAllergens.length > 0 ? cart.effectiveAllergens.join(", ") : "none"}
            </span>
          </div>
        )}

        {/* Bottom "Food Safety First" card matching Image 1 */}
        <div
          className="relative overflow-hidden rounded-xl border p-3.5"
          style={{
            borderColor: "var(--border)",
            background:
              "linear-gradient(120deg, rgba(255,255,255,0.02) 0%, rgba(255,179,0,0.08) 100%)"
          }}
        >
          <div className="flex items-center gap-3">
            <span
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
              style={{
                borderColor: "color-mix(in srgb, var(--marigold) 30%, transparent)",
                backgroundColor: "color-mix(in srgb, var(--marigold) 12%, transparent)",
                color: "var(--marigold)"
              }}
            >
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div>
              <p className="text-xs font-bold">Food Safety First</p>
              <p className="text-[11px]" style={{ color: "var(--ink-muted)" }}>
                Real-time allergen, diet &amp; IST checks
              </p>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
