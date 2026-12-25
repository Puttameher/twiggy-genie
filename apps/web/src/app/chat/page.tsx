"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, ReceiptText, Send, ShieldBan, Wrench, X } from "lucide-react";
import { SafetyReceipt } from "@/components/SafetyReceipt";
import { apiFetch, ApiError, getStoredToken } from "@/lib/api";
import type { CartView, OrderView, ToolTraceEntry, TurnGateState } from "@/lib/types";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolTrace?: ToolTraceEntry[];
  meta?: string;
}

const QUICK_PROMPTS = [
  "Order something spicy under ₹300, no peanuts",
  "Show me open Jain options nearby",
  "What is in my cart?"
];

export default function ChatPage() {
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [cart, setCart] = useState<CartView | null>(null);
  const [gateState, setGateState] = useState<TurnGateState>({
    pendingConfirmationId: null,
    sawOverBudgetWarning: false,
    sawHighValueWarning: false
  });
  const [placedOrder, setPlacedOrder] = useState<OrderView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [expandedTrace, setExpandedTrace] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement>(null);

  async function refreshCart() {
    try {
      const c = await apiFetch<CartView>("/api/cart");
      setCart(c);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
      }
    }
  }

  useEffect(() => {
    if (!getStoredToken()) {
      router.replace("/login");
      return;
    }
    void refreshCart();
  }, [router]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  async function sendTurn(
    text: string,
    signals?: { confirmOrderClick?: boolean; ackOverBudgetClick?: boolean; ackHighValueClick?: boolean }
  ) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setError(null);
    setBusy(true);

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      content: trimmed
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput("");

    try {
      const res = await apiFetch<{
        text: string;
        toolTrace: ToolTraceEntry[];
        gateState: TurnGateState;
        latencyMs: number;
        provider: string;
        modelId: string;
        cart: CartView;
      }>("/api/agent/chat", {
        method: "POST",
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
          signals
        })
      });

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          content: res.text || "Done.",
          toolTrace: res.toolTrace,
          meta: `${res.provider}/${res.modelId} · ${(res.latencyMs / 1000).toFixed(1)}s`
        }
      ]);
      setGateState(res.gateState);
      setCart(res.cart);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Genie could not complete that turn. Please retry."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateQty(dishId: string, nextQty: number) {
    setBusy(true);
    setError(null);
    try {
      const updated = await apiFetch<CartView>(`/api/cart/items/${dishId}`, {
        method: "PATCH",
        body: JSON.stringify({ quantity: nextQty })
      });
      setCart(updated);
      setGateState({ pendingConfirmationId: null, sawOverBudgetWarning: false, sawHighValueWarning: false });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update quantity.");
    } finally {
      setBusy(false);
    }
  }

  async function handleClearCart() {
    setBusy(true);
    setError(null);
    try {
      const cleared = await apiFetch<CartView>("/api/cart", { method: "DELETE" });
      setCart(cleared);
      setGateState({ pendingConfirmationId: null, sawOverBudgetWarning: false, sawHighValueWarning: false });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not clear cart.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDirectPreview(flags: { ackOverBudget?: boolean; ackHighValue?: boolean } = {}) {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{
        allowed: boolean;
        confirmationId: string | null;
        requiresBudgetAck: boolean;
        requiresHighValueAck: boolean;
        cart: CartView;
        violations: Array<{ code: string; message: string }>;
      }>("/api/orders/preview", {
        method: "POST",
        body: JSON.stringify(flags)
      });
      setCart(res.cart);
      if (res.allowed && res.confirmationId) {
        setGateState({
          pendingConfirmationId: res.confirmationId,
          sawOverBudgetWarning: false,
          sawHighValueWarning: false
        });
      } else {
        setGateState((prev) => ({
          pendingConfirmationId: null,
          sawOverBudgetWarning: prev.sawOverBudgetWarning || res.requiresBudgetAck,
          sawHighValueWarning: prev.sawHighValueWarning || res.requiresHighValueAck
        }));
        if (res.violations.length > 0) {
          setError(res.violations.map((v) => `${v.code}: ${v.message}`).join(" "));
        }
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Preview failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDirectConfirm() {
    if (!gateState.pendingConfirmationId) return;
    setBusy(true);
    setError(null);
    try {
      const order = await apiFetch<OrderView>("/api/orders", {
        method: "POST",
        body: JSON.stringify({ confirmationId: gateState.pendingConfirmationId })
      });
      setPlacedOrder(order);
      setGateState({ pendingConfirmationId: null, sawOverBudgetWarning: false, sawHighValueWarning: false });
      await refreshCart();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not place order.");
    } finally {
      setBusy(false);
    }
  }

  const receiptProps = {
    cart,
    gateState,
    placedOrder,
    busy,
    onUpdateQty: handleUpdateQty,
    onClearCart: handleClearCart,
    onPreview: () => void handleDirectPreview(),
    onConfirmOrder: () => void handleDirectConfirm(),
    onAckOverBudget: () => void handleDirectPreview({ ackOverBudget: true }),
    onAckHighValue: () => void handleDirectPreview({ ackHighValue: true, ackOverBudget: true })
  };

  return (
    <div className="mx-auto grid max-w-6xl gap-6 px-4 py-6 lg:grid-cols-12">
      {/* Left: Chat Workspace */}
      <section className="flex h-[calc(100vh-8rem)] flex-col rounded-xl border lg:col-span-7" style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}>
        <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: "var(--border)" }}>
          <div>
            <h1 className="font-display text-lg font-bold leading-tight">Twiggy Genie</h1>
            <p className="text-xs" style={{ color: "var(--ink-muted)" }}>
              Powered strictly by your authenticated MCP tools
            </p>
          </div>
        </div>

        <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {messages.length === 0 && (
            <div className="space-y-4 py-8 text-center">
              <p className="font-display text-xl font-bold">What are you craving?</p>
              <p className="mx-auto max-w-sm text-sm" style={{ color: "var(--ink-muted)" }}>
                Genie checks diet, allergens, IST opening hours, and budget through the server&rsquo;s Safety Kernel.
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void sendTurn(q)}
                    className="rounded-full border px-3 py-1.5 text-xs font-medium transition-colors"
                    style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
            >
              <div
                className="max-w-[88%] rounded-xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap"
                style={{
                  backgroundColor: m.role === "user" ? "var(--ink)" : "var(--surface-alt)",
                  color: m.role === "user" ? "var(--canvas)" : "var(--ink)"
                }}
              >
                {m.content}
              </div>

              {m.toolTrace && m.toolTrace.length > 0 && (
                <div className="mt-1.5 w-full max-w-[88%]">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedTrace((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                    }
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium"
                    style={{ color: "var(--ink-muted)" }}
                  >
                    <Wrench className="h-3 w-3" />
                    {m.toolTrace.length} tool call{m.toolTrace.length === 1 ? "" : "s"}
                    {m.toolTrace.some((t) => t.blockedByGate) && (
                      <span className="inline-flex items-center gap-0.5 font-semibold" style={{ color: "var(--chilli)" }}>
                        · <ShieldBan className="h-3 w-3" /> Guardrail blocked
                      </span>
                    )}
                    {expandedTrace[m.id] ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  </button>

                  {expandedTrace[m.id] && (
                    <ul className="mt-1.5 space-y-1.5 rounded-lg border p-2.5 text-[11px]" style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}>
                      {m.toolTrace.map((t, idx) => (
                        <li key={`${m.id}_${idx}`} className="font-mono">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold" style={{ color: t.blockedByGate ? "var(--chilli)" : "var(--chutney)" }}>
                              {t.toolName} {t.blockedByGate ? "[BLOCKED BY GATE]" : ""}
                            </span>
                            <span className="tabular-nums" style={{ color: "var(--ink-muted)" }}>
                              {t.durationMs}ms
                            </span>
                          </div>
                          <div className="truncate" style={{ color: "var(--ink-muted)" }}>
                            args: {JSON.stringify(t.input)}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {m.meta && (
                <p className="mt-1 text-[10px]" style={{ color: "var(--ink-muted)" }}>
                  {m.meta}
                </p>
              )}
            </div>
          ))}

          {busy && (
            <div className="flex items-center gap-2 text-xs" style={{ color: "var(--ink-muted)" }}>
              <span className="h-2 w-2 animate-pulse rounded-full" style={{ backgroundColor: "var(--marigold)" }} />
              Genie is checking menus &amp; Safety Kernel…
            </div>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mx-4 mb-2 rounded-lg border px-3 py-2 text-xs font-medium"
            style={{
              borderColor: "var(--chilli)",
              color: "var(--chilli)",
              backgroundColor: "color-mix(in srgb, var(--chilli) 8%, transparent)"
            }}
          >
            {error}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendTurn(input);
          }}
          className="flex items-center gap-2 border-t p-3"
          style={{ borderColor: "var(--border)" }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask Genie to find dishes, swap items, or preview your cart…"
            className="flex-1 rounded-lg border px-3 py-2 text-sm"
            style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            aria-label="Send message"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg disabled:opacity-50"
            style={{ backgroundColor: "var(--marigold)", color: "var(--marigold-ink)" }}
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </section>

      {/* Right: Desktop fixed Safety Receipt */}
      <div className="hidden lg:col-span-5 lg:block">
        <div className="sticky top-20">
          <SafetyReceipt {...receiptProps} />
        </div>
      </div>

      {/* Mobile sticky cart bar */}
      <button
        type="button"
        onClick={() => setSheetOpen(true)}
        className="fixed right-4 bottom-4 left-4 z-30 flex items-center justify-between rounded-xl px-4 py-3 text-sm font-bold shadow-lg lg:hidden"
        style={{ backgroundColor: "var(--ink)", color: "var(--canvas)" }}
      >
        <span className="inline-flex items-center gap-2">
          <ReceiptText className="h-4 w-4" />
          Safety Receipt ({cart?.items.reduce((s, i) => s + i.quantity, 0) ?? 0})
        </span>
        <span className="tabular-nums">₹{cart?.total ?? 0}</span>
      </button>

      {/* Mobile bottom sheet */}
      {sheetOpen && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/50 lg:hidden">
          <div className="max-h-[85vh] w-full overflow-y-auto rounded-t-2xl p-4" style={{ backgroundColor: "var(--canvas)" }}>
            <div className="mb-3 flex items-center justify-between">
              <span className="font-display text-base font-bold">Safety Receipt</span>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                aria-label="Close ticket"
                className="rounded-md p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <SafetyReceipt {...receiptProps} />
          </div>
        </div>
      )}
    </div>
  );
}
