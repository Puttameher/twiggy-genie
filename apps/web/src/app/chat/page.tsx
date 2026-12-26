"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  AudioLines,
  Check,
  ChevronDown,
  ChevronUp,
  Flame,
  Leaf,
  Loader2,
  Mic,
  MicOff,
  Plus,
  ReceiptText,
  Send,
  ShieldBan,
  Sparkles,
  Star,
  Volume2,
  VolumeX,
  Wrench,
  X
} from "lucide-react";
import { SpiceMeter, VegMark } from "@/components/Marks";
import { SafetyReceipt } from "@/components/SafetyReceipt";
import { API_URL, apiFetch, ApiError, getStoredToken } from "@/lib/api";
import type { CartView, OrderView, ToolTraceEntry, TurnGateState, VegType } from "@/lib/types";

interface InlineDishCard {
  id: string;
  name: string;
  restaurantName?: string;
  price: number;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  etaMinutes?: number;
  safeForUser?: boolean;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolTrace?: ToolTraceEntry[];
  streamingTools?: string[];
  inlineDishes?: InlineDishCard[];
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

const PROMPT_CARDS = [
  {
    icon: Flame,
    accent: "var(--chilli)",
    line1: "Something spicy",
    line2: "under ₹300, no peanuts",
    prompt: "Order something spicy under ₹300, no peanuts"
  },
  {
    icon: Leaf,
    accent: "var(--chutney)",
    line1: "Kuch teekha veg",
    line2: "mangwa do ₹300 ke andar",
    prompt: "Kuch teekha veg mangwa do ₹300 ke andar"
  },
  {
    icon: Star,
    accent: "var(--marigold)",
    line1: "Show me open",
    line2: "Jain options nearby",
    prompt: "Show me open Jain options nearby"
  }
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

function parseTracePayload(output: unknown): Record<string, unknown> | null {
  if (!output || typeof output !== "object") return null;
  const obj = output as Record<string, unknown>;
  if (obj.structuredContent && typeof obj.structuredContent === "object") {
    return obj.structuredContent as Record<string, unknown>;
  }
  if (Array.isArray(obj.content)) {
    const first = obj.content.find(
      (c): c is { type: string; text: string } =>
        Boolean(c && typeof c === "object" && (c as { type?: string }).type === "text")
    );
    if (first?.text) {
      try {
        return JSON.parse(first.text) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
  }
  return obj;
}

function extractInlineDishes(trace: ToolTraceEntry[]): InlineDishCard[] {
  const menuEntry = [...trace].reverse().find((t) => t.toolName === "get_menu");
  if (!menuEntry) return [];
  const payload = parseTracePayload(menuEntry.outputSummary);
  const rest = payload?.restaurant as { name?: string; etaMinutes?: number } | undefined;
  const dishes = Array.isArray(payload?.dishes) ? payload.dishes : [];
  return dishes
    .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === "object"))
    .filter((d) => d.safeForUser !== false)
    .slice(0, 3)
    .map((d) => ({
      id: String(d.id),
      name: String(d.name),
      restaurantName: rest?.name,
      price: Number(d.price),
      vegType: (d.vegType as VegType) ?? "veg",
      jainFriendly: Boolean(d.jainFriendly),
      spiceLevel: Number(d.spiceLevel ?? 0),
      etaMinutes: rest?.etaMinutes,
      safeForUser: d.safeForUser !== false
    }));
}

function renderInlineBold(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((p, idx) =>
    p.startsWith("**") && p.endsWith("**") ? (
      <strong key={idx} className="font-semibold">
        {p.slice(2, -2)}
      </strong>
    ) : (
      <span key={idx}>{p}</span>
    )
  );
}

function renderFormattedText(text: string) {
  return text.split("\n").map((line, i) => {
    if (line.trim().startsWith("- ")) {
      return (
        <div key={i} className="flex gap-2 pl-1">
          <span className="mt-2 h-1 w-1 shrink-0 rounded-full" style={{ backgroundColor: "var(--marigold)" }} />
          <span>{renderInlineBold(line.trim().slice(2))}</span>
        </div>
      );
    }
    return (
      <p key={i} className={line.trim() === "" ? "h-2" : ""}>
        {renderInlineBold(line)}
      </p>
    );
  });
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
  const [busy, setBusy] = useState(false);
  const [addedId, setAddedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [expandedTrace, setExpandedTrace] = useState<Record<string, boolean>>({});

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

  async function loadUsuals() {
    try {
      const u = await apiFetch<{ suggestions: SuggestionItem[] }>("/api/suggestions/usual");
      setUsuals(u.suggestions);
    } catch {
      // non-fatal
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
    void loadUsuals();
  }, [router]);

  // G3: SSE live order tracking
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
            setPlacedOrder(JSON.parse(line.slice(6)) as OrderView);
          }
        }
      } catch {
        // aborted on unmount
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
    const utter = new SpeechSynthesisUtterance(text.replace(/\*\*/g, "").slice(0, 400));
    utter.lang = "en-IN";
    window.speechSynthesis.speak(utter);
  }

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
              prev.map((m) => {
                if (m.id !== assistantId) return m;
                const nextTrace: ToolTraceEntry[] = [
                  ...(m.toolTrace ?? []),
                  {
                    toolName: payload.toolName,
                    input: payload.input ?? {},
                    outputSummary: payload.outputSummary,
                    blockedByGate: payload.blockedByGate,
                    durationMs: payload.durationMs
                  }
                ];
                return {
                  ...m,
                  streamingTools: (m.streamingTools ?? []).filter((t, i, arr) => i !== arr.indexOf(payload.toolName)),
                  toolTrace: nextTrace,
                  inlineDishes: extractInlineDishes(nextTrace)
                };
              })
            );
          } else if (eventName === "text-delta") {
            finalReply += payload.text;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + payload.text } : m))
            );
          } else if (eventName === "done") {
            setGateState(payload.gateState);
            setCart(payload.cart);
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== assistantId) return m;
                const trace = (payload.toolTrace as ToolTraceEntry[]) ?? m.toolTrace ?? [];
                return {
                  ...m,
                  content: (payload.text || m.content || "").trim() || "Pick one of the safe dishes below.",
                  toolTrace: trace,
                  inlineDishes: extractInlineDishes(trace),
                  streamingTools: [],
                  meta: `${payload.modelId} · ${(payload.latencyMs / 1000).toFixed(1)}s`
                };
              })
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
    setError(null);
    try {
      const res = await apiFetch<{ cart: CartView }>("/api/cart/items", {
        method: "POST",
        body: JSON.stringify({ dishId, quantity: 1 })
      });
      setCart(res.cart);
      setAddedId(dishId);
      window.setTimeout(() => setAddedId(null), 1200);
      setGateState({ pendingConfirmationId: null, sawOverBudgetWarning: false, sawHighValueWarning: false });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `Could not add ${dishName}.`);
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
      void loadUsuals();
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
    <div className="relative mx-auto max-w-7xl px-4 pt-2 pb-4">
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Exact Image 1 spatial layout in our obsidian theme */}
        <section className="relative flex h-[calc(100vh-5.75rem)] flex-col lg:col-span-8">
          {/* Top bar */}
          <div className="flex items-center justify-between py-2">
            <div className="flex items-center gap-3">
              <span
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border"
                style={{
                  backgroundColor: "color-mix(in srgb, var(--marigold) 12%, transparent)",
                  borderColor: "color-mix(in srgb, var(--marigold) 28%, transparent)",
                  color: "var(--marigold)"
                }}
              >
                <Sparkles className="h-4 w-4" />
              </span>
              <div>
                <div className="flex items-center gap-1.5">
                  <h1 className="font-display text-sm font-bold leading-none">Genie</h1>
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: "var(--chutney)" }} />
                </div>
                <p className="mt-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
                  Connected to 10 live MCP tools
                </p>
              </div>
            </div>

            {ttsSupported && (
              <button
                type="button"
                onClick={() => setSpeakReplies((v) => !v)}
                title={speakReplies ? "Mute voice replies" : "Read replies aloud"}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors"
                style={{
                  borderColor: speakReplies ? "var(--chutney)" : "var(--border)",
                  backgroundColor: "var(--surface)",
                  color: speakReplies ? "var(--chutney)" : "var(--ink-muted)"
                }}
              >
                {speakReplies ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>
            )}
          </div>

          {/* Main scrollable body */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto pr-1 pb-4">
            {messages.length === 0 ? (
              <div className="relative flex min-h-full flex-col items-center justify-center py-6 text-center">
                {/* Subtle calm monochrome ambient glow (no noisy wallpaper!) */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-1/2 h-[340px] w-[520px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-25 blur-3xl"
                  style={{
                    background: "radial-gradient(circle, rgba(255,179,0,0.22) 0%, rgba(255,255,255,0.06) 50%, transparent 75%)"
                  }}
                />

                <h2 className="relative anim-reveal font-display text-4xl font-extrabold leading-[1.06] tracking-tight sm:text-5xl md:text-[3.4rem]">
                  What are you
                  <br />
                  <span className="headline-sheen italic pr-1.5">craving</span> tonight?
                </h2>

                <p className="relative anim-reveal mt-4 max-w-md text-sm" style={{ color: "var(--ink-muted)", animationDelay: "80ms" }}>
                  Ask in English or Hinglish. Genie checks allergens, diet, and IST hours in real time.
                </p>

                <p className="relative anim-reveal mt-2.5 inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: "var(--ink-muted)", animationDelay: "130ms" }}>
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: "var(--chutney)" }} />
                  Powered by Twiggy MCP
                </p>

                {/* 3 horizontal pill prompt cards with circular arrow (matches Image 1!) */}
                <div className="relative anim-reveal mt-8 grid w-full max-w-3xl gap-3 sm:grid-cols-3" style={{ animationDelay: "190ms" }}>
                  {PROMPT_CARDS.map((card) => {
                    const Icon = card.icon;
                    return (
                      <button
                        key={card.prompt}
                        type="button"
                        onClick={() => void sendTurn(card.prompt)}
                        className="group flex items-center justify-between gap-2.5 rounded-2xl border px-4 py-3 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-white/25"
                        style={{ borderColor: "var(--border)", backgroundColor: "rgba(255,255,255,0.025)" }}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Icon className="h-4 w-4 shrink-0" style={{ color: card.accent }} />
                          <div className="min-w-0 text-xs leading-snug">
                            <p className="truncate font-semibold">{card.line1}</p>
                            <p className="truncate" style={{ color: "var(--ink-muted)" }}>{card.line2}</p>
                          </div>
                        </div>
                        <span
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-transform duration-200 group-hover:translate-x-0.5"
                          style={{ borderColor: "var(--border)", color: "var(--ink-muted)" }}
                        >
                          <ArrowRight className="h-3 w-3" />
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* G2: Your Usual pill strip when user has past orders */}
                {usuals.length > 0 && (
                  <div className="relative mt-5 flex flex-wrap items-center justify-center gap-2 text-xs">
                    <span style={{ color: "var(--ink-muted)" }}>Your usual:</span>
                    {usuals.map((u) => (
                      <button
                        key={u.dishId}
                        type="button"
                        onClick={() => void handleDirectAdd(u.dishId, u.dishName)}
                        className="rounded-full border px-3 py-1 font-medium transition-colors hover:border-[var(--chutney)]"
                        style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
                      >
                        {u.dishName} <span className="tabular-nums opacity-70">₹{u.price}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-6 pt-3">
                {messages.map((m) => (
                  <div key={m.id} className={`anim-msg flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
                    {m.role === "user" ? (
                      <div
                        className="max-w-[82%] rounded-2xl rounded-tr-sm px-4 py-2.5 text-sm leading-relaxed"
                        style={{ backgroundColor: "var(--surface-alt)", color: "var(--ink)" }}
                      >
                        {m.content}
                      </div>
                    ) : (
                      <div className="flex w-full max-w-[92%] gap-3">
                        <span
                          className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                          style={{
                            borderColor: "color-mix(in srgb, var(--marigold) 26%, transparent)",
                            backgroundColor: "color-mix(in srgb, var(--marigold) 12%, transparent)",
                            color: "var(--marigold)"
                          }}
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                        </span>

                        <div className="min-w-0 flex-1 space-y-2.5">
                          {m.streamingTools && m.streamingTools.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {m.streamingTools.map((t, i) => (
                                <span
                                  key={`${t}_${i}`}
                                  className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium"
                                  style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
                                >
                                  <Loader2 className="h-3 w-3 animate-spin" style={{ color: "var(--marigold)" }} />
                                  {t.replaceAll("_", " ")}
                                </span>
                              ))}
                            </div>
                          )}

                          {m.content ? (
                            <div className="space-y-1 text-sm leading-relaxed">{renderFormattedText(m.content)}</div>
                          ) : busy && m === messages[messages.length - 1] && (!m.streamingTools || m.streamingTools.length === 0) ? (
                            <div className="flex items-center gap-1.5 py-2">
                              <span className="h-1.5 w-1.5 animate-pulse rounded-full" style={{ backgroundColor: "var(--ink-muted)" }} />
                              <span className="h-1.5 w-1.5 animate-pulse rounded-full" style={{ backgroundColor: "var(--ink-muted)", animationDelay: "150ms" }} />
                              <span className="h-1.5 w-1.5 animate-pulse rounded-full" style={{ backgroundColor: "var(--ink-muted)", animationDelay: "300ms" }} />
                            </div>
                          ) : null}

                          {m.inlineDishes && m.inlineDishes.length > 0 && (
                            <div className="grid gap-2 pt-1 sm:grid-cols-3">
                              {m.inlineDishes.map((d) => {
                                const isAdded = addedId === d.id;
                                return (
                                  <div
                                    key={d.id}
                                    className="flex flex-col justify-between rounded-xl border p-3 transition-all duration-200 hover:border-white/25"
                                    style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
                                  >
                                    <div>
                                      <div className="flex items-center justify-between gap-1">
                                        <VegMark type={d.vegType} jain={d.jainFriendly} />
                                        <SpiceMeter level={d.spiceLevel} />
                                      </div>
                                      <p className="mt-2 line-clamp-2 text-xs font-bold leading-snug">{d.name}</p>
                                      {d.restaurantName && (
                                        <p className="mt-0.5 truncate text-[10px]" style={{ color: "var(--ink-muted)" }}>
                                          {d.restaurantName}
                                        </p>
                                      )}
                                    </div>
                                    <div className="mt-3 flex items-center justify-between">
                                      <span className="text-xs font-extrabold tabular-nums">₹{d.price}</span>
                                      <button
                                        type="button"
                                        onClick={() => void handleDirectAdd(d.id, d.name)}
                                        className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition-transform active:scale-95"
                                        style={{
                                          backgroundColor: isAdded ? "var(--chutney)" : "var(--surface-alt)",
                                          color: isAdded ? "#0B1510" : "var(--ink)"
                                        }}
                                      >
                                        {isAdded ? <><Check className="h-3 w-3" /> Added</> : <><Plus className="h-3 w-3" /> Add</>}
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {m.toolTrace && m.toolTrace.length > 0 && (
                            <div className="pt-0.5">
                              <button
                                type="button"
                                onClick={() => setExpandedTrace((prev) => ({ ...prev, [m.id]: !prev[m.id] }))}
                                className="inline-flex items-center gap-1.5 text-[11px] font-medium opacity-70 transition-opacity hover:opacity-100"
                                style={{ color: "var(--ink-muted)" }}
                              >
                                <Wrench className="h-3 w-3" />
                                {m.toolTrace.length} tool call{m.toolTrace.length === 1 ? "" : "s"}
                                {m.toolTrace.some((t) => t.blockedByGate) && (
                                  <span className="inline-flex items-center gap-0.5 font-semibold" style={{ color: "var(--chilli)" }}>
                                    <ShieldBan className="h-3 w-3" /> Blocked
                                  </span>
                                )}
                                {m.meta && <span>· {m.meta}</span>}
                                {expandedTrace[m.id] ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                              </button>

                              {expandedTrace[m.id] && (
                                <ul
                                  className="anim-msg mt-2 space-y-1.5 rounded-xl border p-3 text-[11px]"
                                  style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
                                >
                                  {m.toolTrace.map((t, idx) => (
                                    <li key={`${m.id}_${idx}`} className="font-mono">
                                      <div className="flex items-center justify-between">
                                        <span className="font-semibold" style={{ color: t.blockedByGate ? "var(--chilli)" : "var(--chutney)" }}>
                                          {t.toolName} {t.blockedByGate ? "[BLOCKED]" : ""}
                                        </span>
                                        <span className="tabular-nums" style={{ color: "var(--ink-muted)" }}>{t.durationMs}ms</span>
                                      </div>
                                      <div className="truncate opacity-70" style={{ color: "var(--ink-muted)" }}>
                                        {JSON.stringify(t.input)}
                                      </div>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))}

                {placedOrder && (
                  <div
                    className="anim-msg rounded-2xl border p-4"
                    style={{
                      borderColor: placedOrder.status === "CANCELLED" ? "var(--chilli)" : "var(--chutney)",
                      backgroundColor: "var(--surface)"
                    }}
                  >
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span>Live kitchen tracker — {placedOrder.restaurantName}</span>
                      <span style={{ color: placedOrder.status === "CANCELLED" ? "var(--chilli)" : "var(--chutney)" }}>
                        {placedOrder.status.replaceAll("_", " ")}
                      </span>
                    </div>
                    {placedOrder.status !== "CANCELLED" && (
                      <div className="mt-3 grid grid-cols-5 gap-1.5">
                        {ORDER_STEPS.map((st, idx) => {
                          const active = idx <= ORDER_STEPS.indexOf(placedOrder.status as (typeof ORDER_STEPS)[number]);
                          return (
                            <div key={st} className="space-y-1">
                              <div className="h-1.5 rounded-full transition-colors duration-500" style={{ backgroundColor: active ? "var(--chutney)" : "var(--surface-alt)" }} />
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
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="mb-2 rounded-xl border px-3.5 py-2 text-xs font-medium"
              style={{ borderColor: "var(--chilli)", color: "var(--chilli)", backgroundColor: "color-mix(in srgb, var(--chilli) 8%, transparent)" }}
            >
              {error}
            </div>
          )}

          {/* Floating "Try voice mode" pill + Glowing Capsule Composer (matches Image 1!) */}
          <div className="space-y-2.5 pt-1">
            {voiceSupported && messages.length === 0 && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  className="inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors hover:border-white/30"
                  style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
                >
                  <AudioLines className="h-3.5 w-3.5" style={{ color: listening ? "var(--chilli)" : "var(--marigold)" }} />
                  <span>{listening ? "Listening…" : "Try voice mode"}</span>
                  <span
                    className="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                    style={{ backgroundColor: "color-mix(in srgb, var(--marigold) 18%, transparent)", color: "var(--marigold)" }}
                  >
                    Live
                  </span>
                </button>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendTurn(input);
              }}
              className="composer-glow flex items-center gap-2 rounded-full px-3 py-2"
              style={{ backgroundColor: "rgba(22,22,26,0.9)" }}
            >
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center" style={{ color: "var(--marigold)" }}>
                <Sparkles className="h-4 w-4" />
              </span>

              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={listening ? "Listening…" : "Message Genie in English or Hinglish…"}
                className="flex-1 bg-transparent py-1.5 text-sm outline-none placeholder:text-white/40"
              />

              {voiceSupported && (
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  aria-label={listening ? "Stop voice input" : "Start voice input"}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors"
                  style={{
                    borderColor: listening ? "var(--chilli)" : "var(--border)",
                    color: listening ? "var(--chilli)" : "var(--ink-muted)"
                  }}
                >
                  {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>
              )}

              <button
                type="submit"
                disabled={busy || !input.trim()}
                aria-label="Send message"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-transform duration-150 hover:scale-105 active:scale-95 disabled:opacity-40"
                style={{ backgroundColor: "var(--ink)", color: "var(--canvas)" }}
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </button>
            </form>
          </div>
        </section>

        {/* Right: Image 1 Safety Receipt Card */}
        <div className="hidden lg:col-span-4 lg:flex lg:items-center">
          <div className="w-full">
            <SafetyReceipt {...receiptProps} />
          </div>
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

      {sheetOpen && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/65 backdrop-blur-xs lg:hidden">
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
