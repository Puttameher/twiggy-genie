"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Mic,
  MicOff,
  ReceiptText,
  Send,
  ShieldBan,
  Sparkles,
  Volume2,
  VolumeX,
  Wrench,
  X
} from "lucide-react";
import { SafetyReceipt } from "@/components/SafetyReceipt";
import { API_URL, apiFetch, ApiError, getStoredToken } from "@/lib/api";
import type { CartView, OrderView, ToolTraceEntry, TurnGateState } from "@/lib/types";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolTrace?: ToolTraceEntry[];
  streamingTools?: string[];
  meta?: string;
}

interface SuggestionItem {
  dishId: string;
  dishName: string;
  restaurantName: string;
  price: number;
  etaMinutes: number;
  orderCount?: number;
}

const ORDER_STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;

const QUICK_PROMPTS = [
  "Order something spicy under ₹300, no peanuts",
  "Kuch teekha veg mangwa do ₹300 ke andar",
  "Show me open Jain options nearby"
];

interface SpeechRecLike {
  lang: string;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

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
  const [usuals, setUsuals] = useState<SuggestionItem[]>([]);
  const [timePicks, setTimePicks] = useState<{ label: string; suggestions: SuggestionItem[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [expandedTrace, setExpandedTrace] = useState<Record<string, boolean>>({});

  // Bonus: Voice ordering (hidden where browser lacks support)
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [ttsSupported, setTtsSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const recRef = useRef<SpeechRecLike | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  async function refreshCart() {
    try {
      const c = await apiFetch<CartView>("/api/cart");
      setCart(c);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) router.replace("/login");
    }
  }

  async function loadSuggestions() {
    try {
      const [u, t] = await Promise.all([
        apiFetch<{ suggestions: SuggestionItem[] }>("/api/suggestions/usual"),
        apiFetch<{ label: string; suggestions: SuggestionItem[] }>("/api/suggestions/time")
      ]);
      setUsuals(u.suggestions);
      setTimePicks(t);
    } catch {
      // Non-fatal
    }
  }

  useEffect(() => {
    if (!getStoredToken()) {
      router.replace("/login");
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecLike;
      webkitSpeechRecognition?: new () => SpeechRecLike;
    };
    setVoiceSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
    setTtsSupported("speechSynthesis" in window);
    void refreshCart();
    void loadSuggestions();
  }, [router]);

  // G3: Live order tracking pushed over SSE directly into chat + Safety Receipt
  useEffect(() => {
    if (!placedOrder || placedOrder.status === "DELIVERED" || placedOrder.status === "CANCELLED") {
      return;
    }
    const token = getStoredToken();
    if (!token) return;

    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(`${API_URL}/api/orders/${placedOrder.id}/stream`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal
        });
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split("\n\n");
          buffer = blocks.pop() ?? "";
          for (const block of blocks) {
            const line = block.split("\n").find((l) => l.startsWith("data: "));
            if (!line) continue;
            const parsed = JSON.parse(line.slice(6)) as OrderView;
            setPlacedOrder(parsed);
          }
        }
      } catch {
        // Stream aborted on unmount
      }
    })();

    return () => controller.abort();
  }, [placedOrder?.id, placedOrder?.status]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy, placedOrder]);

  function toggleVoiceInput() {
    if (listening && recRef.current) {
      recRef.current.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecLike;
      webkitSpeechRecognition?: new () => SpeechRecLike;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript ?? "";
      if (transcript) {
        setInput(transcript);
        void sendTurn(transcript);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  }

  function speakText(text: string) {
    if (!speakReplies || !("speechSynthesis" in window) || !text) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text.slice(0, 400));
    utter.lang = "en-IN";
    window.speechSynthesis.speak(utter);
  }

  // G1: True SSE streaming turn against POST /api/agent/stream
  async function sendTurn(
    text: string,
    signals?: { confirmOrderClick?: boolean; ackOverBudgetClick?: boolean; ackHighValueClick?: boolean }
  ) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    const token = getStoredToken();
    if (!token) {
      router.replace("/login");
      return;
    }

    setError(null);
    setBusy(true);

    const userMsg: ChatMessage = { id: `u_${Date.now()}`, role: "user", content: trimmed };
    const assistantId = `a_${Date.now() + 1}`;
    const nextHistory = [...messages, userMsg];
    setMessages([...nextHistory, { id: assistantId, role: "assistant", content: "", toolTrace: [], streamingTools: [] }]);
    setInput("");

    try {
      const res = await fetch(`${API_URL}/api/agent/stream`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
          signals
        })
      });

      if (!res.ok || !res.body) {
        const fallbackText = await res.text();
        let msg = `Request failed (${res.status})`;
        try {
          const j = JSON.parse(fallbackText) as { error?: { message?: string } };
          if (j.error?.message) msg = j.error.message;
        } catch {
          // keep fallback
        }
        throw new Error(msg);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finalReply = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() ?? "";

        for (const block of blocks) {
          const lines = block.split("\n");
          const eventName = lines.find((l) => l.startsWith("event: "))?.slice(7).trim();
          const dataRaw = lines.find((l) => l.startsWith("data: "))?.slice(6);
          if (!eventName || !dataRaw) continue;
          const payload = JSON.parse(dataRaw);

          if (eventName === "tool-call") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, streamingTools: [...(m.streamingTools ?? []), payload.toolName] }
                  : m
              )
            );
          } else if (eventName === "tool-result") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      streamingTools: (m.streamingTools ?? []).filter((t, i, arr) => i !== arr.indexOf(payload.toolName)),
                      toolTrace: [
                        ...(m.toolTrace ?? []),
                        {
                          toolName: payload.toolName,
                          input: payload.input ?? {},
                          outputSummary: payload.outputSummary,
                          blockedByGate: payload.blockedByGate,
                          durationMs: payload.durationMs
                        }
                      ]
                    }
                  : m
              )
            );
          } else if (eventName === "text-delta") {
            finalReply += payload.text;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + payload.text } : m
              )
            );
          } else if (eventName === "done") {
            setGateState(payload.gateState);
            setCart(payload.cart);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      content: payload.text || m.content || "Done.",
                      toolTrace: payload.toolTrace,
                      streamingTools: [],
                      meta: `${payload.provider}/${payload.modelId}, ${(payload.latencyMs / 1000).toFixed(1)}s`
                    }
                  : m
              )
            );
            speakText(payload.text || finalReply);
          } else if (eventName === "error") {
            setError(payload.message || "Genie encountered an error. Please retry.");
          }
        }
      }
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== assistantId || m.content.length > 0));
      setError(err instanceof Error ? err.message : "Genie could not complete that turn. Please retry.");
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

  async function handleDirectAdd(dishId: string, dishName: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ cart: CartView }>("/api/cart/items", {
        method: "POST",
        body: JSON.stringify({ dishId, quantity: 1 })
      });
      setCart(res.cart);
      setMessages((prev) => [
        ...prev,
        { id: `sys_${Date.now()}`, role: "assistant", content: `Added ${dishName} to your Safety Receipt.` }
      ]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Blocked by Safety Kernel.");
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
      }>("/api/orders/preview", { method: "POST", body: JSON.stringify(flags) });
      setCart(res.cart);
      if (res.allowed && res.confirmationId) {
        setGateState({ pendingConfirmationId: res.confirmationId, sawOverBudgetWarning: false, sawHighValueWarning: false });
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
      void loadSuggestions();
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
      {/* Left: Streaming Chat */}
      <section
        className="flex h-[calc(100vh-7.5rem)] flex-col rounded-xl border lg:col-span-7"
        style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
      >
        <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: "var(--border)" }}>
          <div>
            <h1 className="font-display text-lg font-bold leading-tight">Twiggy Genie</h1>
            <p className="text-xs" style={{ color: "var(--ink-muted)" }}>
              Streaming over MCP with live Safety Kernel checks
            </p>
          </div>
          {ttsSupported && (
            <button
              type="button"
              onClick={() => setSpeakReplies((v) => !v)}
              title={speakReplies ? "Mute voice replies" : "Read replies aloud"}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border"
              style={{
                borderColor: speakReplies ? "var(--chutney)" : "var(--border)",
                color: speakReplies ? "var(--chutney)" : "var(--ink-muted)"
              }}
            >
              {speakReplies ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
          )}
        </div>

        <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {messages.length === 0 && (
            <div className="space-y-5 py-6">
              <div className="text-center">
                <p className="font-display text-2xl font-bold">What are you craving?</p>
                <p className="mx-auto mt-1 max-w-sm text-sm" style={{ color: "var(--ink-muted)" }}>
                  Ask in English or Hinglish. Genie searches safe options, shows a ticket preview, and waits for your yes.
                </p>
              </div>

              <div className="flex flex-wrap justify-center gap-2">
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

              {/* G2: Your Usual */}
              {usuals.length > 0 && (
                <div className="rounded-xl border p-3.5" style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}>
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-bold">
                    <Sparkles className="h-3.5 w-3.5" style={{ color: "var(--marigold)" }} />
                    Your usual (re-checked for safety)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {usuals.map((u) => (
                      <button
                        key={u.dishId}
                        type="button"
                        onClick={() => void handleDirectAdd(u.dishId, u.dishName)}
                        className="rounded-lg border px-3 py-1.5 text-left text-xs"
                        style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
                      >
                        <span className="font-semibold">{u.dishName}</span>
                        <span className="ml-1.5 tabular-nums" style={{ color: "var(--ink-muted)" }}>
                          ₹{u.price}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Bonus: Time-of-day IST picks */}
              {timePicks && timePicks.suggestions.length > 0 && (
                <div className="rounded-xl border p-3.5" style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}>
                  <p className="mb-2 text-xs font-bold">{timePicks.label} (IST)</p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {timePicks.suggestions.map((s) => (
                      <button
                        key={s.dishId}
                        type="button"
                        onClick={() => void handleDirectAdd(s.dishId, s.dishName)}
                        className="rounded-lg border p-2.5 text-left text-xs transition-colors hover:border-[var(--marigold)]"
                        style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
                      >
                        <p className="truncate font-semibold">{s.dishName}</p>
                        <p className="truncate text-[11px]" style={{ color: "var(--ink-muted)" }}>{s.restaurantName}</p>
                        <p className="mt-1 font-semibold tabular-nums" style={{ color: "var(--chutney)" }}>
                          ₹{s.price}, {s.etaMinutes}m
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {messages.map((m) => (
            <div key={m.id} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
              {m.streamingTools && m.streamingTools.length > 0 && (
                <div className="mb-1.5 flex flex-wrap gap-1.5">
                  {m.streamingTools.map((t, i) => (
                    <span
                      key={`${t}_${i}`}
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                      style={{ backgroundColor: "color-mix(in srgb, var(--marigold) 20%, transparent)" }}
                    >
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full" style={{ backgroundColor: "var(--marigold)" }} />
                      Calling {t}
                    </span>
                  ))}
                </div>
              )}

              {(m.content || m.role === "user") && (
                <div
                  className="max-w-[88%] rounded-xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap"
                  style={{
                    backgroundColor: m.role === "user" ? "var(--ink)" : "var(--surface-alt)",
                    color: m.role === "user" ? "var(--canvas)" : "var(--ink)"
                  }}
                >
                  {m.content}
                </div>
              )}

              {m.toolTrace && m.toolTrace.length > 0 && (
                <div className="mt-1.5 w-full max-w-[88%]">
                  <button
                    type="button"
                    onClick={() => setExpandedTrace((prev) => ({ ...prev, [m.id]: !prev[m.id] }))}
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium"
                    style={{ color: "var(--ink-muted)" }}
                  >
                    <Wrench className="h-3 w-3" />
                    {m.toolTrace.length} tool call{m.toolTrace.length === 1 ? "" : "s"}
                    {m.toolTrace.some((t) => t.blockedByGate) && (
                      <span className="inline-flex items-center gap-0.5 font-semibold" style={{ color: "var(--chilli)" }}>
                        <ShieldBan className="h-3 w-3" /> Guardrail blocked
                      </span>
                    )}
                    {expandedTrace[m.id] ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  </button>

                  {expandedTrace[m.id] && (
                    <ul
                      className="mt-1.5 space-y-1.5 rounded-lg border p-2.5 text-[11px]"
                      style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
                    >
                      {m.toolTrace.map((t, idx) => (
                        <li key={`${m.id}_${idx}`} className="font-mono">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold" style={{ color: t.blockedByGate ? "var(--chilli)" : "var(--chutney)" }}>
                              {t.toolName} {t.blockedByGate ? "[BLOCKED BY GATE]" : ""}
                            </span>
                            <span className="tabular-nums" style={{ color: "var(--ink-muted)" }}>{t.durationMs}ms</span>
                          </div>
                          <div className="truncate" style={{ color: "var(--ink-muted)" }}>
                            {JSON.stringify(t.input)}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {m.meta && (
                <p className="mt-1 text-[10px]" style={{ color: "var(--ink-muted)" }}>{m.meta}</p>
              )}
            </div>
          ))}

          {/* G3: Live order tracking card pushed right into chat */}
          {placedOrder && (
            <div
              className="rounded-xl border p-3.5"
              style={{
                borderColor: placedOrder.status === "CANCELLED" ? "var(--chilli)" : "var(--chutney)",
                backgroundColor: "var(--canvas)"
              }}
            >
              <div className="flex items-center justify-between text-xs font-bold">
                <span>Live kitchen tracker: {placedOrder.restaurantName}</span>
                <span style={{ color: placedOrder.status === "CANCELLED" ? "var(--chilli)" : "var(--chutney)" }}>
                  {placedOrder.status.replaceAll("_", " ")}
                </span>
              </div>
              {placedOrder.status !== "CANCELLED" && (
                <div className="mt-2.5 grid grid-cols-5 gap-1">
                  {ORDER_STEPS.map((st, idx) => {
                    const active = idx <= ORDER_STEPS.indexOf(placedOrder.status as (typeof ORDER_STEPS)[number]);
                    return (
                      <div key={st} className="space-y-1">
                        <div className="h-1.5 rounded-full" style={{ backgroundColor: active ? "var(--chutney)" : "var(--surface-alt)" }} />
                        <p className="truncate text-[9px] font-medium" style={{ color: active ? "var(--ink)" : "var(--ink-muted)" }}>
                          {st.replaceAll("_", " ")}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="mx-4 mb-2 rounded-lg border px-3 py-2 text-xs font-medium"
            style={{ borderColor: "var(--chilli)", color: "var(--chilli)", backgroundColor: "color-mix(in srgb, var(--chilli) 8%, transparent)" }}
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
          {voiceSupported && (
            <button
              type="button"
              onClick={toggleVoiceInput}
              aria-label={listening ? "Stop voice input" : "Start voice input"}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border"
              style={{
                borderColor: listening ? "var(--chilli)" : "var(--border)",
                color: listening ? "var(--chilli)" : "var(--ink)"
              }}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
          )}
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={listening ? "Listening…" : "Ask in English or Hinglish, e.g. 'make it two'…"}
            className="flex-1 rounded-lg border px-3 py-2 text-sm"
            style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            aria-label="Send message"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg disabled:opacity-50"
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
              <button type="button" onClick={() => setSheetOpen(false)} aria-label="Close ticket" className="rounded-md p-1">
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
