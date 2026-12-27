"use client";

import { useEffect, useState } from "react";
import {
  Bike,
  CheckCircle2,
  ChefHat,
  Clock,
  Flame,
  PackageCheck,
  Plus,
  ReceiptText,
  XCircle
} from "lucide-react";
import type { OrderView } from "@/lib/types";

const CYCLE_STAGES = [
  { key: "PLACED", label: "Placed", icon: ReceiptText },
  { key: "ACCEPTED", label: "Accepted", icon: ChefHat },
  { key: "PREPARING", label: "Preparing", icon: Flame },
  { key: "OUT_FOR_DELIVERY", label: "On the way", icon: Bike },
  { key: "DELIVERED", label: "Delivered", icon: PackageCheck }
] as const;

function getNextStageInfo(order: OrderView, nowMs: number): string {
  if (order.status === "CANCELLED") return "Order cancelled";
  if (order.status === "DELIVERED") return "Delivered safely";

  const targets: Array<{ label: string; at: string; step: OrderView["status"] }> = [
    { label: "Kitchen accepts", at: order.acceptedAt, step: "PLACED" },
    { label: "Kitchen prepares", at: order.preparingAt, step: "ACCEPTED" },
    { label: "Rider picks up", at: order.outForDeliveryAt, step: "PREPARING" },
    { label: "Arrives at door", at: order.deliveredAt, step: "OUT_FOR_DELIVERY" }
  ];

  const current = targets.find((t) => t.step === order.status);
  if (!current) return "In progress";
  const secLeft = Math.max(0, Math.ceil((new Date(current.at).getTime() - nowMs) / 1000));
  if (secLeft >= 60) {
    const mins = Math.ceil(secLeft / 60);
    return `${current.label} in ~${mins}m`;
  }
  return secLeft > 0 ? `${current.label} in ${secLeft}s` : `${current.label} now…`;
}

export function OrderCycleTracker({
  order,
  compact = false,
  busy = false,
  onCancel,
  onNewOrder
}: {
  order: OrderView;
  compact?: boolean;
  busy?: boolean;
  onCancel?: (orderId: string) => void;
  onNewOrder?: () => void;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (order.status === "DELIVERED" || order.status === "CANCELLED") return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [order.status]);

  const activeIdx = CYCLE_STAGES.findIndex((s) => s.key === order.status);
  const isDone = order.status === "DELIVERED";
  const isCancelled = order.status === "CANCELLED";
  const nextInfo = getNextStageInfo(order, nowMs);

  return (
    <div className={compact ? "space-y-3.5" : "space-y-5"}>
      {/* Stamp + header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <span
            className="stamp-sent inline-flex items-center gap-1.5 rounded-md border-2 px-2.5 py-0.5 font-display text-[11px] font-extrabold uppercase tracking-[0.12em]"
            style={{
              borderColor: isCancelled ? "var(--chilli)" : "var(--chutney)",
              color: isCancelled ? "var(--chilli)" : "var(--chutney)"
            }}
          >
            {isCancelled ? (
              <>
                <XCircle className="h-3 w-3" /> Cancelled
              </>
            ) : (
              <>
                <CheckCircle2 className="h-3 w-3" /> Sent to Kitchen
              </>
            )}
          </span>
          <p className={`mt-2 font-display font-bold ${compact ? "text-base" : "text-xl"}`}>
            {order.restaurantName}
          </p>
          <p className="text-[11px] tabular-nums" style={{ color: "var(--ink-muted)" }}>
            {order.id} · {order.address}
          </p>
        </div>

        <div className="text-right">
          <p className={`font-display font-extrabold tabular-nums ${compact ? "text-lg" : "text-2xl"}`}>
            ₹{order.total}
          </p>
          <p
            className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums"
            style={{
              color: isCancelled ? "var(--chilli)" : "var(--chutney)"
            }}
          >
            {!isDone && !isCancelled && <Clock className="h-3 w-3 animate-pulse" />}
            {nextInfo}
          </p>
        </div>
      </div>

      {/* 5-stage visual Order Cycle */}
      {!isCancelled && (
        <div
          className="rounded-2xl border p-3.5"
          style={{
            borderColor: "var(--ticket-border)",
            backgroundColor: "rgba(255,255,255,0.025)"
          }}
        >
          <div className="grid grid-cols-5 gap-1.5">
            {CYCLE_STAGES.map((stage, idx) => {
              const Icon = stage.icon;
              const reached = idx <= activeIdx;
              const isCurrent = idx === activeIdx && !isDone;
              return (
                <div key={stage.key} className="flex flex-col items-center text-center">
                  <div
                    className={`relative flex h-8 w-8 items-center justify-center rounded-full border transition-all duration-300 ${
                      isCurrent ? "ring-2 ring-[var(--chutney)]/35" : ""
                    }`}
                    style={{
                      borderColor: reached ? "var(--chutney)" : "var(--border)",
                      backgroundColor: reached
                        ? isCurrent
                          ? "var(--chutney)"
                          : "color-mix(in srgb, var(--chutney) 18%, transparent)"
                        : "rgba(255,255,255,0.03)",
                      color: reached
                        ? isCurrent
                          ? "#0B1510"
                          : "var(--chutney)"
                        : "var(--ink-muted)"
                    }}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                  <div
                    className="mt-2 h-1 w-full rounded-full transition-colors duration-500"
                    style={{
                      backgroundColor: reached ? "var(--chutney)" : "rgba(255,255,255,0.08)"
                    }}
                  />
                  <span
                    className="mt-1.5 truncate text-[10px] font-semibold"
                    style={{ color: reached ? "var(--ink)" : "var(--ink-muted)" }}
                  >
                    {stage.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Ordered items */}
      <ul
        className="space-y-1.5 border-t border-dashed pt-3 text-xs tabular-nums"
        style={{ borderColor: "var(--ticket-border)" }}
      >
        {order.items.map((item) => (
          <li key={`${order.id}_${item.dishId}`} className="flex justify-between gap-2">
            <span className="truncate" style={{ color: "var(--ink-muted)" }}>
              {item.quantity}× {item.dishName}
            </span>
            <span className="shrink-0 font-semibold">₹{item.lineTotal}</span>
          </li>
        ))}
      </ul>

      {/* Contextual action bar */}
      {(order.canCancel || onNewOrder) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {order.canCancel && onCancel ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onCancel(order.id)}
              className="rounded-full border px-3.5 py-1.5 text-[11px] font-semibold transition-colors hover:bg-[var(--chilli)]/10 disabled:opacity-45"
              style={{ borderColor: "var(--chilli)", color: "var(--chilli)" }}
            >
              Cancel order
            </button>
          ) : (
            <span className="text-[10px]" style={{ color: "var(--ink-muted)" }}>
              {isCancelled || isDone ? "Cycle complete" : "Preparing in kitchen — lock active"}
            </span>
          )}

          {onNewOrder && (
            <button
              type="button"
              disabled={busy}
              onClick={onNewOrder}
              className="inline-flex items-center gap-1 rounded-full border px-3.5 py-1.5 text-[11px] font-semibold transition-colors hover:border-[var(--marigold)]"
              style={{ borderColor: "var(--border)", color: "var(--ink)" }}
            >
              <Plus className="h-3 w-3" /> Start new order
            </button>
          )}
        </div>
      )}
    </div>
  );
}
