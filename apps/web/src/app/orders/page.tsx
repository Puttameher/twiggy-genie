"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CheckCircle2, RefreshCw } from "lucide-react";
import { apiFetch, ApiError, getStoredToken } from "@/lib/api";
import type { OrderView } from "@/lib/types";

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;

export default function OrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadOrders() {
    try {
      const res = await apiFetch<{ orders: OrderView[] }>("/api/orders");
      setOrders(res.orders);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
      } else {
        setError(err instanceof ApiError ? err.message : "Could not load orders.");
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!getStoredToken()) {
      router.replace("/login");
      return;
    }
    void loadOrders();
    const timer = window.setInterval(() => void loadOrders(), 5000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  async function handleCancel(orderId: string) {
    setError(null);
    try {
      await apiFetch(`/api/orders/${orderId}/cancel`, { method: "POST" });
      await loadOrders();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not cancel order.");
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold">Orders</h1>
          <p className="text-sm" style={{ color: "var(--ink-muted)" }}>
            Status is derived from persisted timestamps and updates automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOrders()}
          className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
          style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border px-3 py-2 text-xs font-medium" style={{ borderColor: "var(--chilli)", color: "var(--chilli)" }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-32 animate-pulse rounded-xl" style={{ backgroundColor: "var(--surface-alt)" }} />
      ) : orders.length === 0 ? (
        <div className="rounded-xl border p-8 text-center" style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}>
          <p className="text-sm font-medium">No orders yet</p>
          <Link
            href="/chat"
            className="mt-3 inline-block rounded-lg px-4 py-2 text-xs font-bold"
            style={{ backgroundColor: "var(--marigold)", color: "var(--marigold-ink)" }}
          >
            Order with Genie
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const stepIdx = STEPS.indexOf(order.status as (typeof STEPS)[number]);
            return (
              <article
                key={order.id}
                className="rounded-xl border p-5"
                style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-display text-lg font-bold">{order.restaurantName}</p>
                    <p className="text-xs tabular-nums" style={{ color: "var(--ink-muted)" }}>
                      {order.id} · {order.address}
                    </p>
                  </div>
                  <div className="text-right">
                    <span
                      className="rounded-full px-2.5 py-1 text-xs font-bold"
                      style={{
                        backgroundColor:
                          order.status === "CANCELLED"
                            ? "color-mix(in srgb, var(--chilli) 14%, transparent)"
                            : "color-mix(in srgb, var(--chutney) 14%, transparent)",
                        color: order.status === "CANCELLED" ? "var(--chilli)" : "var(--chutney)"
                      }}
                    >
                      {order.status.replaceAll("_", " ")}
                    </span>
                    <p className="mt-1 font-display text-lg font-bold tabular-nums">₹{order.total}</p>
                  </div>
                </div>

                {order.status !== "CANCELLED" && (
                  <div className="mt-4 grid grid-cols-5 gap-1.5">
                    {STEPS.map((step, i) => {
                      const done = i <= stepIdx;
                      return (
                        <div key={step} className="space-y-1">
                          <div
                            className="h-1.5 rounded-full"
                            style={{ backgroundColor: done ? "var(--chutney)" : "var(--surface-alt)" }}
                          />
                          <p className="truncate text-[10px] font-medium" style={{ color: done ? "var(--ink)" : "var(--ink-muted)" }}>
                            {done && <CheckCircle2 className="mr-0.5 inline h-2.5 w-2.5" style={{ color: "var(--chutney)" }} />}
                            {step.replaceAll("_", " ")}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                <ul className="mt-4 space-y-1 border-t pt-3 text-xs tabular-nums" style={{ borderColor: "var(--border)" }}>
                  {order.items.map((item) => (
                    <li key={`${order.id}_${item.dishId}`} className="flex justify-between">
                      <span>{item.quantity}× {item.dishName}</span>
                      <span>₹{item.lineTotal}</span>
                    </li>
                  ))}
                </ul>

                {order.canCancel && (
                  <div className="mt-4 flex justify-end">
                    <button
                      type="button"
                      onClick={() => void handleCancel(order.id)}
                      className="rounded-lg border px-3 py-1.5 text-xs font-semibold"
                      style={{ borderColor: "var(--chilli)", color: "var(--chilli)" }}
                    >
                      Cancel order
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
