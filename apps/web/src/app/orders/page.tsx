"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Radio, RefreshCw } from "lucide-react";
import { OrderCycleTracker } from "@/components/OrderCycleTracker";
import { API_URL, apiFetch, ApiError, getStoredToken } from "@/lib/api";
import type { OrderView } from "@/lib/types";

export default function OrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [loading, setLoading] = useState(true);
  const [liveCount, setLiveCount] = useState(0);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  const activeIdsKey = orders
    .filter((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED")
    .map((o) => o.id)
    .join(",");

  useEffect(() => {
    const token = getStoredToken();
    if (!token || !activeIdsKey) {
      setLiveCount(0);
      return;
    }
    const ids = activeIdsKey.split(",").filter(Boolean);
    setLiveCount(ids.length);
    const controllers = ids.map((id) => {
      const controller = new AbortController();
      void (async () => {
        try {
          const res = await fetch(`${API_URL}/api/orders/${id}/stream`, {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal
          });
          if (!res.ok || !res.body) return;
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buf = "";
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const blocks = buf.split("\n\n");
            buf = blocks.pop() ?? "";
            for (const block of blocks) {
              const line = block.split("\n").find((l) => l.startsWith("data: "));
              if (!line) continue;
              const updated = JSON.parse(line.slice(6)) as OrderView;
              setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
            }
          }
        } catch {
          // aborted cleanly
        }
      })();
      return controller;
    });

    return () => controllers.forEach((c) => c.abort());
  }, [activeIdsKey]);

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
      <div className="anim-reveal mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="inline-flex items-center gap-2 text-xs font-medium" style={{ color: "var(--ink-muted)" }}>
            Clock-derived lifecycle over SSE
            {liveCount > 0 && (
              <span className="inline-flex items-center gap-1 font-semibold" style={{ color: "var(--chutney)" }}>
                <Radio className="h-3.5 w-3.5 animate-pulse" /> {liveCount} live
              </span>
            )}
          </p>
          <h1 className="mt-1.5 font-display text-3xl font-extrabold tracking-tight md:text-4xl">Orders</h1>
        </div>
        <button
          type="button"
          onClick={() => void loadOrders()}
          className="glass-card inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition-transform hover:-translate-y-0.5"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border px-3.5 py-2.5 text-xs font-medium" style={{ borderColor: "var(--chilli)", color: "var(--chilli)", backgroundColor: "color-mix(in srgb, var(--chilli) 8%, transparent)" }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="glass-card h-36 animate-pulse rounded-2xl opacity-50" />
      ) : orders.length === 0 ? (
        <div className="glass-card rounded-2xl p-12 text-center">
          <p className="font-display text-lg font-bold">No orders yet</p>
          <p className="mt-1 text-xs" style={{ color: "var(--ink-muted)" }}>
            Ask Genie for a safe pick and watch your live kitchen ticker appear right here.
          </p>
          <Link
            href="/chat"
            className="mt-5 inline-block rounded-full px-5 py-2.5 text-xs font-semibold transition-transform hover:-translate-y-0.5"
            style={{ backgroundColor: "var(--ink)", color: "var(--canvas)" }}
          >
            Order with Genie
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <article key={order.id} className="glass-card rounded-2xl p-6">
              <OrderCycleTracker order={order} onCancel={(id) => void handleCancel(id)} />
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
