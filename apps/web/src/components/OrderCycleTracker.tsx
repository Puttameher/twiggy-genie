"use client";

import { useEffect, useState } from "react";
import {
  Bike,
  CheckCircle2,
  ChefHat,
  Clock,
  Flame,
  Maximize2,
  PackageCheck,
  Plus,
  ReceiptText,
  XCircle
} from "lucide-react";
import type { OrderView } from "@/lib/types";

export const CYCLE_STAGES = [
  { key: "PLACED", label: "Placed", icon: ReceiptText },
  { key: "ACCEPTED", label: "Accepted", icon: ChefHat },
  { key: "PREPARING", label: "Preparing", icon: Flame },
  { key: "OUT_FOR_DELIVERY", label: "On the way", icon: Bike },
  { key: "DELIVERED", label: "Delivered", icon: PackageCheck }
] as const;

export function getNextStageInfo(order: OrderView, nowMs: number): string {
  if (order.status === "CANCELLED") return "Order cancelled";
  if (order.status === "DELIVERED") return "Delivered safely";

  const targets: Array<{ label: string; at: string; step: OrderView["status"] }> = [
    { label: "Accepts", at: order.acceptedAt, step: "PLACED" },
    { label: "Prepares", at: order.preparingAt, step: "ACCEPTED" },
    { label: "Rider pickup", at: order.outForDeliveryAt, step: "PREPARING" },
    { label: "Arrives", at: order.deliveredAt, step: "OUT_FOR_DELIVERY" }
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

function formatIstShort(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true
  });
}

function getSimulationProgressPct(order: OrderView, nowMs: number): number {
  if (order.status === "CANCELLED") return 0;
  if (order.status === "DELIVERED") return 100;
  const start = new Date(order.placedAt).getTime();
  const end = new Date(order.deliveredAt).getTime();
  if (end <= start) return 100;
  return Math.max(6, Math.min(99, Math.round(((nowMs - start) / (end - start)) * 100)));
}

export function OrderCycleTracker({
  order,
  compact = false,
  busy = false,
  onCancel,
  onNewOrder,
  dismissLabel = "Start new order"
}: {
  order: OrderView;
  compact?: boolean;
  busy?: boolean;
  onCancel?: (orderId: string) => void;
  onNewOrder?: () => void;
  dismissLabel?: string;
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
  const pct = getSimulationProgressPct(order, nowMs);

  const stageTimes: Record<string, string> = {
    PLACED: order.placedAt,
    ACCEPTED: order.acceptedAt,
    PREPARING: order.preparingAt,
    OUT_FOR_DELIVERY: order.outForDeliveryAt,
    DELIVERED: order.deliveredAt
  };

  return (
    <div className={compact ? "space-y-3.5" : "space-y-5"}>
      {/* Stamp + header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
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
            {!compact && order.demoSpeed > 1 && !isCancelled && (
              <span
                className="rounded-full border px-2.5 py-0.5 text-[10px] font-semibold tabular-nums"
                style={{
                  borderColor: "rgba(226,179,132,0.28)",
                  backgroundColor: "rgba(226,179,132,0.08)",
                  color: "var(--marigold)"
                }}
              >
                {order.demoSpeed}× live cycle simulation
              </span>
            )}
          </div>
          <p className={`mt-2 font-display font-bold ${compact ? "text-base" : "text-2xl"}`}>
            {order.restaurantName}
          </p>
          <p className="text-[11px] tabular-nums" style={{ color: "var(--ink-muted)" }}>
            {order.id} · {order.address}
          </p>
        </div>

        <div className="text-right">
          <p className={`font-display font-extrabold tabular-nums ${compact ? "text-lg" : "text-3xl"}`}>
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

      {/* 5-stage visual Order Cycle Simulation */}
      {!isCancelled && (
        <div
          className="space-y-4 rounded-2xl border p-4"
          style={{
            borderColor: "var(--ticket-border)",
            backgroundColor: "rgba(255,255,255,0.025)"
          }}
        >
          {/* Smooth continuous progress track */}
          {!compact && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium" style={{ color: "var(--ink-muted)" }}>
                  Live simulation progress
                </span>
                <span className="font-bold tabular-nums" style={{ color: "var(--chutney)" }}>
                  {pct}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: "rgba(255,255,255,0.08)" }}>
                <div
                  className="h-full rounded-full transition-all duration-700"
                  style={{
                    width: `${pct}%`,
                    background: "linear-gradient(90deg, var(--marigold) 0%, var(--chutney) 100%)"
                  }}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
            {CYCLE_STAGES.map((stage, idx) => {
              const Icon = stage.icon;
              const reached = idx <= activeIdx;
              const isCurrent = idx === activeIdx && !isDone;
              const targetIso = stageTimes[stage.key];
              const secLeft = targetIso
                ? Math.max(0, Math.ceil((new Date(targetIso).getTime() - nowMs) / 1000))
                : 0;
              return (
                <div key={stage.key} className="flex flex-col items-center text-center">
                  <div
                    className={`relative flex h-9 w-9 items-center justify-center rounded-full border transition-all duration-300 ${
                      isCurrent ? "ring-4 ring-[var(--chutney)]/25" : ""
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
                    <Icon className="h-4 w-4" />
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
                  {!compact && targetIso && (
                    <span className="mt-0.5 text-[9px] tabular-nums" style={{ color: "var(--ink-muted)" }}>
                      {reached ? formatIstShort(targetIso) : secLeft > 0 ? `in ${secLeft}s` : "soon"}
                    </span>
                  )}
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
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed pt-3" style={{ borderColor: "var(--ticket-border)" }}>
          {order.canCancel && onCancel ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onCancel(order.id)}
              className="rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors hover:bg-[var(--chilli)]/10 disabled:opacity-45"
              style={{ borderColor: "var(--chilli)", color: "var(--chilli)" }}
            >
              Cancel order
            </button>
          ) : (
            <span className="text-[11px]" style={{ color: "var(--ink-muted)" }}>
              {isCancelled || isDone ? "Cycle complete" : "Preparing in kitchen — lock active"}
            </span>
          )}

          {onNewOrder && (
            <button
              type="button"
              disabled={busy}
              onClick={onNewOrder}
              className="inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors hover:border-[var(--marigold)]"
              style={{ borderColor: "var(--border)", color: "var(--ink)" }}
            >
              <Plus className="h-3.5 w-3.5" /> {dismissLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Compact tilted card designed to float diagonally half-sticking off the corner
 * of the Safety Receipt box; clicking it opens the centered full-screen simulation modal.
 */
export function FloatingCornerOrderCard({
  order,
  onClick,
  className = ""
}: {
  order: OrderView;
  onClick: () => void;
  className?: string;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (order.status === "DELIVERED" || order.status === "CANCELLED") return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [order.status]);

  const activeIdx = CYCLE_STAGES.findIndex((s) => s.key === order.status);
  const isCancelled = order.status === "CANCELLED";
  const isDone = order.status === "DELIVERED";
  const accent = isCancelled ? "var(--chilli)" : "var(--chutney)";
  const nextInfo = getNextStageInfo(order, nowMs);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Open live order cycle for ${order.restaurantName}`}
      className={`anim-corner-peek group w-[218px] origin-bottom-left rotate-[6deg] rounded-2xl border p-3.5 text-left shadow-2xl backdrop-blur-2xl transition-all duration-200 hover:-translate-y-1 hover:rotate-[2deg] hover:scale-[1.03] focus-visible:ring-2 ${className}`}
      style={{
        borderColor: isCancelled ? "rgba(240,108,120,0.45)" : "rgba(56,201,133,0.42)",
        background:
          "linear-gradient(140deg, rgba(29,24,22,0.92) 0%, rgba(20,17,16,0.96) 65%, rgba(36,28,22,0.95) 100%)",
        boxShadow: isCancelled
          ? "0 18px 40px -12px rgba(240,108,120,0.3), inset 0 1px 0 rgba(255,255,255,0.14)"
          : "0 18px 42px -12px rgba(56,201,133,0.28), 0 10px 28px -8px rgba(0,0,0,0.85), inset 0 1px 0 rgba(255,235,214,0.18)"
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-extrabold tracking-[0.1em] uppercase" style={{ color: accent }}>
          {!isDone && !isCancelled && <span className="h-1.5 w-1.5 animate-ping rounded-full" style={{ backgroundColor: accent }} />}
          {order.status.replaceAll("_", " ")}
        </span>
        <span
          className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-semibold transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
          style={{ backgroundColor: "rgba(255,255,255,0.08)", color: "var(--marigold)" }}
        >
          <Maximize2 className="h-2.5 w-2.5" /> Cycle
        </span>
      </div>

      <p className="mt-1.5 truncate font-display text-xs font-bold text-white">
        {order.restaurantName}
      </p>

      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] tabular-nums">
        <span style={{ color: "var(--ink-muted)" }}>{nextInfo}</span>
        <span className="font-display font-extrabold text-white">₹{order.total}</span>
      </div>

      {!isCancelled && (
        <div className="mt-2.5 grid grid-cols-5 gap-1">
          {CYCLE_STAGES.map((st, idx) => (
            <div
              key={st.key}
              className="h-1 rounded-full transition-colors duration-300"
              style={{
                backgroundColor: idx <= activeIdx ? accent : "rgba(255,255,255,0.12)"
              }}
            />
          ))}
        </div>
      )}
    </button>
  );
}
