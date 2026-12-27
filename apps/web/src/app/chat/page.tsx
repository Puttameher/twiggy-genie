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
  RotateCcw,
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
import { FloatingCornerOrderCard, OrderCycleTracker } from "@/components/OrderCycleTracker";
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

interface InlineRestaurantCard {
  id: string;
  name: string;
  cuisine: string;
  city?: string;
  rating: number;
  etaMinutes: number;
  isOpenNow: boolean;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolTrace?: ToolTraceEntry[];
  streamingTools?: string[];
  inlineDishes?: InlineDishCard[];
  inlineRestaurants?: InlineRestaurantCard[];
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

function getIstGreeting(): { prefix: string; accent: string; suffix: string; quote: string } {
  const hourStr = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    hour12: false
  }).format(new Date());
  const h = Number(hourStr) === 24 ? 0 : Number(hourStr);

  if (h >= 5 && h < 12) {
    return {
      prefix: "Good morning — what's",
      accent: "fresh",
      suffix: "today?",
    quote: "Crisp dosas, healthy bowls, and breakfast picks screened for your diet & allergens."
    };
  }
  if (h >= 12 && h < 17) {
    return {
      prefix: "What sounds right for",
      accent: "lunch",
      suffix: "today?",
      quote: "Balanced meals and fast midday deliveries tailored to your cravings."
    };
  }
  if (h >= 17 && h < 20) {
    return {
      prefix: "Ready for",
      accent: "evening",
      suffix: "snacks?",
      quote: "Chai-time favourites and light bites, verified in IST right now."
    };
  }
  if (h >= 20 && h < 23) {
    return {
      prefix: "What are you",
      accent: "craving",
      suffix: "tonight?",
      quote: "Ask in English or Hinglish. Every allergen, diet, and kitchen hour check runs live."
    };
  }
  return {
    prefix: "Late-night",
    accent: "cravings",
    suffix: "tonight?",
    quote: "Showing overnight IST kitchens still open and safe for your profile."
  };
}

const PROMPT_CARDS = [
  {
    icon: Flame,
    accent: "var(--chilli)",
    line1: "Something spicy",
    line2: "bold heat, no peanuts",
    prompt: "Show me spicy dishes open right now, no peanuts"
  },
  {
    icon: Leaf,
    accent: "var(--chutney)",
    line1: "Kuch teekha veg",
    line2: "batao aaj dinner ke liye",
    prompt: "Kuch teekha veg batao aaj dinner ke liye"
  },
  {
    icon: Star,
    accent: "var(--marigold)",
    line1: "Open Jain picks",
    line2: "fresh & high rated nearby",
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

function extractInlineDishes(trace: ToolTraceEntry[], assistantText = ""): InlineDishCard[] {
  if (trace.some((t) => t.toolName === "place_order")) return [];

  const byId = new Map<string, InlineDishCard>();

  for (const t of trace) {
    const payload = parseTracePayload(t.outputSummary);
    if (!payload) continue;

    if (t.toolName === "get_menu") {
      const rest = payload.restaurant as { name?: string; etaMinutes?: number } | undefined;
      const dishes = Array.isArray(payload.dishes) ? payload.dishes : [];
      for (const d of dishes) {
        if (!d || typeof d !== "object") continue;
        const rec = d as Record<string, unknown>;
        if (rec.safeForUser === false) continue;
        const id = String(rec.id);
        byId.set(id, {
          id,
          name: String(rec.name),
          restaurantName: rest?.name,
          price: Number(rec.price),
          vegType: (rec.vegType as VegType) ?? "veg",
          jainFriendly: Boolean(rec.jainFriendly),
          spiceLevel: Number(rec.spiceLevel ?? 0),
          etaMinutes: rest?.etaMinutes,
          safeForUser: true
        });
      }
    } else if (t.toolName === "search_restaurants") {
      const rests = Array.isArray(payload.restaurants) ? payload.restaurants : [];
      for (const r of rests) {
        if (!r || typeof r !== "object") continue;
        const rr = r as Record<string, unknown>;
        const top = Array.isArray(rr.topSafeDishes) ? rr.topSafeDishes : [];
        for (const d of top) {
          if (!d || typeof d !== "object") continue;
          const rec = d as Record<string, unknown>;
          const id = String(rec.id);
          if (!byId.has(id)) {
            byId.set(id, {
              id,
              name: String(rec.name),
              restaurantName: String(rr.name ?? ""),
              price: Number(rec.price),
              vegType: (rec.vegType as VegType) ?? "veg",
              jainFriendly: Boolean(rec.jainFriendly),
              spiceLevel: Number(rec.spiceLevel ?? 0),
              etaMinutes: typeof rr.etaMinutes === "number" ? rr.etaMinutes : undefined,
              safeForUser: true
            });
          }
        }
      }
    }
  }

  const all = [...byId.values()];
  if (all.length === 0) return [];

  const lowerText = assistantText.toLowerCase();
  if (lowerText.length > 0) {
    all.sort((a, b) => {
      const aHit = lowerText.includes(a.name.toLowerCase()) || lowerText.includes(a.id.toLowerCase()) ? 1 : 0;
      const bHit = lowerText.includes(b.name.toLowerCase()) || lowerText.includes(b.id.toLowerCase()) ? 1 : 0;
      return bHit - aHit;
    });
  }

  return all.slice(0, 3);
}

function extractOrderFromTrace(trace: ToolTraceEntry[]): OrderView | null {
  const entry = [...trace]
    .reverse()
    .find((t) => t.toolName === "place_order" || t.toolName === "cancel_order");
  if (!entry) return null;
  const payload = parseTracePayload(entry.outputSummary);
  if (payload && typeof payload.id === "string" && typeof payload.status === "string" && Array.isArray(payload.items)) {
    return payload as unknown as OrderView;
  }
  return null;
}

function extractInlineRestaurants(trace: ToolTraceEntry[]): InlineRestaurantCard[] {
  const searchEntry = [...trace].reverse().find((t) => t.toolName === "search_restaurants");
  if (!searchEntry) return [];
  const payload = parseTracePayload(searchEntry.outputSummary);
  const rests = Array.isArray(payload?.restaurants) && payload.restaurants.length > 0
    ? payload.restaurants
    : Array.isArray(payload?.suggestedOpenAlternatives)
      ? payload.suggestedOpenAlternatives
      : [];
  return rests
    .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
    .slice(0, 3)
    .map((r) => ({
      id: String(r.id),
      name: String(r.name),
      cuisine: String(r.cuisine ?? ""),
      city: typeof r.city === "string" ? r.city : undefined,
      rating: Number(r.rating ?? 4),
      etaMinutes: Number(r.etaMinutes ?? 25),
      isOpenNow: Boolean(r.isOpenNow)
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
  const [greeting, setGreeting] = useState(() => ({
    prefix: "What are you",
    accent: "craving",
    suffix: "tonight?",
    quote: "Ask in English or Hinglish. Every allergen, diet, and price check runs live."
  }));
  const [busy, setBusy] = useState(false);
  const [constraintsEnabled, setConstraintsEnabled] = useState(true);
  const [addedId, setAddedId] = useState<string | null>(null);
  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [contextInfo, setContextInfo] = useState({
    olderTurnsCount: 0,
    memoriesCount: 0
  });
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [expandedTrace, setExpandedTrace] = useState<Record<string, boolean>>({});

  const [voiceSupported, setVoiceSupported] = useState(false);
  const [ttsSupported, setTtsSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const resetGateNextRef = useRef(false);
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

  async function loadActiveOrder() {
    try {
      const res = await apiFetch<{ orders: OrderView[] }>("/api/orders");
      const active = res.orders.find((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED");
      if (active) setPlacedOrder(active);
    } catch {
      // non-fatal
    }
  }

  async function loadSession() {
    try {
      const s = await apiFetch<{
        id: string | null;
        summary?: { olderTurnsCount?: number };
        messages: Array<{
          id: string;
          role: "user" | "assistant";
          content: string;
          toolTrace?: ToolTraceEntry[];
          modelId?: string | null;
          latencyMs?: number | null;
        }>;
        memories?: Array<{ id: string }>;
      }>("/api/chat/session");

      if (Array.isArray(s.messages) && s.messages.length > 0) {
        setMessages(
          s.messages
            .filter((m) => m.content && m.content.trim().length > 0)
            .map((m) => {
              const trace = Array.isArray(m.toolTrace) ? m.toolTrace : [];
              return {
                id: m.id,
                role: m.role,
                content: m.content,
                toolTrace: trace,
                inlineDishes: m.role === "assistant" ? extractInlineDishes(trace, m.content) : undefined,
                inlineRestaurants: m.role === "assistant" ? extractInlineRestaurants(trace) : undefined,
                meta:
                  m.modelId && typeof m.latencyMs === "number"
                    ? `${m.modelId} · ${(m.latencyMs / 1000).toFixed(1)}s`
                    : undefined
              };
            })
        );
      }

      setContextInfo({
        olderTurnsCount: s.summary?.olderTurnsCount ?? 0,
        memoriesCount: Array.isArray(s.memories) ? s.memories.length : 0
      });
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
    setGreeting(getIstGreeting());
    void refreshCart();
    void loadUsuals();
    void loadActiveOrder();
    void loadSession();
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

  useEffect(() => {
    if (!orderModalOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setOrderModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [orderModalOpen]);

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
    // Filter out any prior empty bubbles so Zod min(1) on the server never fails!
    const cleanPrior = messages.filter((m) => m.content.trim().length > 0);
    const nextHistory = [...cleanPrior, userMsg];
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
          signals,
          resetGate: resetGateNextRef.current || undefined
        })
      });
      resetGateNextRef.current = false;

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
            if (payload.toolName === "add_to_cart") {
              const p = parseTracePayload(payload.outputSummary);
              if (p?.added === true) {
                setPlacedOrder((prev) =>
                  prev && (prev.status === "DELIVERED" || prev.status === "CANCELLED") ? null : prev
                );
              }
            }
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
                  inlineDishes: extractInlineDishes(nextTrace, m.content),
                  inlineRestaurants: extractInlineRestaurants(nextTrace)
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
            if (payload.contextMeta) {
              setContextInfo((prev) => ({
                olderTurnsCount: payload.contextMeta.summary?.olderTurnsCount ?? prev.olderTurnsCount,
                memoriesCount: Math.max(prev.memoriesCount, payload.contextMeta.memoriesUsed ?? 0)
              }));
            }
            const trace = (payload.toolTrace as ToolTraceEntry[]) ?? [];
            const updatedOrder = extractOrderFromTrace(trace);
            if (updatedOrder) {
              setPlacedOrder(updatedOrder);
              void loadUsuals();
            } else if (payload.cart?.items?.length > 0) {
              setPlacedOrder((prev) =>
                prev && (prev.status === "DELIVERED" || prev.status === "CANCELLED") ? null : prev
              );
            }
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== assistantId) return m;
                const finalTrace = trace.length > 0 ? trace : m.toolTrace ?? [];
                const textOut = (payload.text || m.content || "").trim() || "Pick one of the safe dishes below.";
                return {
                  ...m,
                  content: textOut,
                  toolTrace: finalTrace,
                  inlineDishes: extractInlineDishes(finalTrace, textOut),
                  inlineRestaurants: extractInlineRestaurants(finalTrace),
                  streamingTools: [],
                  meta: `${payload.modelId} · ${(payload.latencyMs / 1000).toFixed(1)}s`
                };
              })
            );
            speakText(payload.text || finalReply);
          } else if (eventName === "error") {
            setMessages((prev) => prev.filter((m) => m.id !== assistantId || m.content.trim().length > 0));
            setError(payload.message || "Genie encountered an error. Please retry.");
          }
        }
      }
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== assistantId || m.content.trim().length > 0));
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
      setPlacedOrder((prev) =>
        prev && (prev.status === "DELIVERED" || prev.status === "CANCELLED") ? null : prev
      );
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

  async function handleToggleConstraints() {
    if (!cart || busy) return;
    setBusy(true);
    setError(null);
    const SAVED_KEY = "twiggy_saved_constraints";
    try {
      if (constraintsEnabled) {
        window.localStorage.setItem(
          SAVED_KEY,
          JSON.stringify({
            diet: cart.effectiveDiet,
            allergens: cart.effectiveAllergens
          })
        );
        await apiFetch("/api/profile", {
          method: "PATCH",
          body: JSON.stringify({ diet: "nonveg", allergens: [] })
        });
        setConstraintsEnabled(false);
      } else {
        const raw = window.localStorage.getItem(SAVED_KEY);
        const restored = raw
          ? (JSON.parse(raw) as { diet: string; allergens: string[] })
          : { diet: "veg", allergens: [] };
        await apiFetch("/api/profile", {
          method: "PATCH",
          body: JSON.stringify({
            diet: restored.diet,
            allergens: restored.allergens
          })
        });
        setConstraintsEnabled(true);
      }
      await refreshCart();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not toggle profile constraints.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelOrder(orderId: string) {
    setBusy(true);
    setError(null);
    try {
      const updated = await apiFetch<OrderView>(`/api/orders/${orderId}/cancel`, { method: "POST" });
      setPlacedOrder(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not cancel order.");
    } finally {
      setBusy(false);
    }
  }

  function handleDismissOrder() {
    setOrderModalOpen(false);
    setPlacedOrder(null);
  }

  async function handleNewChat() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/api/chat/reset", { method: "POST" });
      setMessages([]);
      setGateState({ pendingConfirmationId: null, sawOverBudgetWarning: false, sawHighValueWarning: false });
      setContextInfo((prev) => ({ ...prev, olderTurnsCount: 0 }));
      resetGateNextRef.current = true;
      if (placedOrder && (placedOrder.status === "DELIVERED" || placedOrder.status === "CANCELLED")) {
        setPlacedOrder(null);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not start a new chat.");
    } finally {
      setBusy(false);
    }
  }

  const receiptProps = {
    cart,
    gateState,
    hasFloatingOrder: Boolean(placedOrder),
    busy,
    constraintsEnabled,
    onToggleConstraints: () => void handleToggleConstraints(),
    onUpdateQty: handleUpdateQty,
    onClearCart: handleClearCart,
    onPreview: () => void handleDirectPreview(),
    onConfirmOrder: () => void handleDirectConfirm(),
    onAckOverBudget: () => void handleDirectPreview({ ackOverBudget: true }),
    onAckHighValue: () => void handleDirectPreview({ ackHighValue: true, ackOverBudget: true })
  };

  return (
    <div className="relative mx-auto flex min-h-[calc(100dvh-4.5rem)] max-w-[1380px] flex-col justify-between px-5 pt-1 pb-4 md:px-8 lg:h-[calc(100dvh-4.5rem)]">
      {/* Main split area: Left hero/chat + Right fixed-width 395px Safety Receipt */}
      <div className="grid min-h-0 flex-1 items-center gap-6 lg:grid-cols-[minmax(0,1fr)_395px] lg:gap-10">
        <section className="flex h-full min-h-0 flex-col">
          {/* Top bar: Genie left, mute button right */}
          <div className="flex shrink-0 items-center justify-between pt-2 pb-1">
            <div className="flex items-center gap-3">
              <span
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border"
                style={{
                  backgroundColor: "rgba(198,144,94,0.14)",
                  borderColor: "rgba(226,179,132,0.3)",
                  color: "var(--marigold)"
                }}
              >
                <Sparkles className="h-4.5 w-4.5" />
              </span>
              <div>
                <div className="flex items-center gap-1.5">
                  <h1 className="font-display text-[15px] font-bold leading-none">Genie</h1>
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: "var(--chutney)" }} />
                </div>
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]" style={{ color: "var(--ink-muted)" }}>
                  <span>Connected to 10 live MCP tools</span>
                  <span className="opacity-40">·</span>
                  <span
                    className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium"
                    style={{
                      borderColor: "rgba(226,179,132,0.22)",
                      backgroundColor: "rgba(226,179,132,0.06)",
                      color: "var(--marigold)"
                    }}
                    title="3-Tier Context + Hybrid RAG (pgvector HNSW + tsvector RRF)"
                  >
                    Hybrid RAG · T1–T3
                    {contextInfo.memoriesCount > 0 ? ` · ${contextInfo.memoriesCount} mem` : ""}
                    {contextInfo.olderTurnsCount > 0 ? ` · ${contextInfo.olderTurnsCount} summed` : ""}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleNewChat()}
                  disabled={busy}
                  title="New chat (preserves Hybrid RAG long-term memories)"
                  className="glass-panel inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-[11px] font-medium transition-colors hover:border-white/30 disabled:opacity-45"
                  style={{ borderColor: "var(--border)", color: "var(--ink-muted)" }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">New chat</span>
                </button>
              )}

              {ttsSupported && (
                <button
                  type="button"
                  onClick={() => setSpeakReplies((v) => !v)}
                  title={speakReplies ? "Mute voice replies" : "Read replies aloud"}
                  className="glass-panel inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors hover:border-white/30"
                  style={{
                    borderColor: speakReplies ? "var(--chutney)" : "var(--border)",
                    color: speakReplies ? "var(--chutney)" : "var(--ink-muted)"
                  }}
                >
                  {speakReplies ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                </button>
              )}
            </div>
          </div>

          {/* Scrollable conversation / vertically centered hero */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto pr-1">
            {messages.length === 0 ? (
              <div className="relative flex min-h-full flex-col items-center justify-center py-2 text-center">
                <h2 className="anim-reveal font-display text-[clamp(2.35rem,4.3vw,3.85rem)] font-extrabold leading-[1.07] tracking-tight">
                  {greeting.prefix}
                  <br />
                  <span className="headline-sheen italic pr-1.5">{greeting.accent}</span> {greeting.suffix}
                </h2>

                <p className="anim-reveal mt-3 max-w-lg text-[13px] md:text-sm" style={{ color: "var(--ink-muted)", animationDelay: "80ms" }}>
                  {greeting.quote}
                </p>

                <p className="anim-reveal mt-2 inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: "var(--ink-muted)", animationDelay: "130ms" }}>
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: "var(--chutney)" }} />
                  Powered by Twiggy MCP
                </p>

                {/* 3 horizontal pill cards balanced inside the left frame */}
                <div className="anim-reveal mt-7 grid w-full max-w-[760px] gap-3 sm:grid-cols-3" style={{ animationDelay: "190ms" }}>
                  {PROMPT_CARDS.map((card) => {
                    const Icon = card.icon;
                    return (
                      <button
                        key={card.prompt}
                        type="button"
                        onClick={() => void sendTurn(card.prompt)}
                        className="glass-card group flex items-center justify-between gap-2 rounded-full px-3.5 py-2.5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-[rgba(226,179,132,0.42)]"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Icon className="h-4 w-4 shrink-0" style={{ color: card.accent }} />
                          <div className="min-w-0 text-[11.5px] leading-snug">
                            <p className="truncate font-semibold">{card.line1}</p>
                            <p className="truncate" style={{ color: "var(--ink-muted)" }}>{card.line2}</p>
                          </div>
                        </div>
                        <span
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-transform duration-200 group-hover:translate-x-0.5"
                          style={{ color: "var(--ink-muted)" }}
                        >
                          <ArrowRight className="h-3.5 w-3.5" />
                        </span>
                      </button>
                    );
                  })}
                </div>

                {usuals.length > 0 && (
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs">
                    <span style={{ color: "var(--ink-muted)" }}>Your usual:</span>
                    {usuals.map((u) => (
                      <button
                        key={u.dishId}
                        type="button"
                        onClick={() => void handleDirectAdd(u.dishId, u.dishName)}
                        className="glass-panel rounded-full border px-3 py-1 font-medium transition-colors hover:border-[var(--chutney)]"
                        style={{ borderColor: "var(--border)" }}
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
                                    className="glass-card flex flex-col justify-between rounded-2xl p-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[rgba(226,179,132,0.42)]"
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
                                      <span className="font-display text-sm font-extrabold tabular-nums">₹{d.price}</span>
                                      <button
                                        type="button"
                                        onClick={() => void handleDirectAdd(d.id, d.name)}
                                        className="inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-bold transition-transform active:scale-95"
                                        style={{
                                          borderColor: isAdded ? "var(--chutney)" : "rgba(226,179,132,0.3)",
                                          backgroundColor: isAdded ? "var(--chutney)" : "rgba(226,179,132,0.12)",
                                          color: isAdded ? "#0B1510" : "var(--marigold)"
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

                          {/* Interactive Restaurant Cards when search returns kitchens but menu hasn't been opened yet */}
                          {(!m.inlineDishes || m.inlineDishes.length === 0) &&
                            m.inlineRestaurants &&
                            m.inlineRestaurants.length > 0 && (
                              <div className="grid gap-2 pt-1 sm:grid-cols-3">
                                {m.inlineRestaurants.map((r) => (
                                  <button
                                    key={r.id}
                                    type="button"
                                    onClick={() =>
                                      void sendTurn(`Show me top 3 safe dishes from ${r.name} (${r.id})`)
                                    }
                                    className="glass-card flex flex-col justify-between rounded-2xl p-3.5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-[rgba(226,179,132,0.42)]"
                                  >
                                    <div>
                                      <div className="flex items-center justify-between gap-1 text-[10px]">
                                        <span style={{ color: r.isOpenNow ? "var(--chutney)" : "var(--chilli)" }}>
                                          {r.isOpenNow ? "Open now" : "Closed (IST)"}
                                        </span>
                                        <span className="font-semibold tabular-nums" style={{ color: "var(--marigold)" }}>
                                          {r.rating}★
                                        </span>
                                      </div>
                                      <p className="mt-1.5 truncate text-xs font-bold">{r.name}</p>
                                      <p className="mt-0.5 truncate text-[10px]" style={{ color: "var(--ink-muted)" }}>
                                        {r.cuisine}{r.city ? ` · ${r.city}` : ""} · {r.etaMinutes}m
                                      </p>
                                    </div>
                                    <span
                                      className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold"
                                      style={{ color: "var(--marigold)" }}
                                    >
                                      View dishes <ArrowRight className="h-3 w-3" />
                                    </span>
                                  </button>
                                ))}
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

          {/* Composer aligned strictly inside the left column (ends right where Safety Receipt starts!) */}
          <div className="w-full shrink-0 space-y-2 pt-2">
            {voiceSupported && messages.length === 0 && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  className="glass-panel inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-medium transition-colors hover:border-[rgba(226,179,132,0.4)]"
                  style={{ borderColor: "var(--border)" }}
                >
                  <AudioLines className="h-3.5 w-3.5" style={{ color: listening ? "var(--chilli)" : "var(--marigold)" }} />
                  <span>{listening ? "Listening…" : "Try voice mode"}</span>
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                    style={{ backgroundColor: "rgba(226,179,132,0.18)", color: "var(--marigold)" }}
                  >
                    New
                  </span>
                </button>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendTurn(input);
              }}
              className="composer-glow flex h-14 items-center gap-3 rounded-full py-1.5 pr-1.5 pl-4 md:h-[60px]"
            >
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center" style={{ color: "var(--marigold)" }}>
                <Sparkles className="h-4.5 w-4.5" />
              </span>

              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={listening ? "Listening…" : "Message Genie in English or Hinglish..."}
                className="flex-1 bg-transparent py-2 text-sm outline-none placeholder:text-white/45"
              />

              {voiceSupported && (
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  aria-label={listening ? "Stop voice input" : "Start voice input"}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors hover:border-white/30"
                  style={{
                    borderColor: listening ? "var(--chilli)" : "rgba(255,255,255,0.14)",
                    backgroundColor: listening ? "rgba(240,108,120,0.15)" : "rgba(255,255,255,0.03)",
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
                className="copper-send-btn inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-transform duration-150 hover:scale-105 active:scale-95 disabled:opacity-45"
              >
                {busy ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : <Send className="h-4.5 w-4.5" />}
              </button>
            </form>
          </div>
        </section>

        {/* Right: Warm Glass Safety Receipt + diagonal corner floating Order Card */}
        <div className="hidden lg:flex lg:h-full lg:items-center lg:pt-5 lg:pb-4">
          <div className="relative h-full max-h-[580px] w-full">
            <div className="h-full w-full overflow-y-auto rounded-3xl">
              <SafetyReceipt {...receiptProps} />
            </div>

            {placedOrder && (
              <div className="pointer-events-none absolute -top-3 -right-3 z-30">
                <FloatingCornerOrderCard
                  order={placedOrder}
                  onClick={() => setOrderModalOpen(true)}
                  className="pointer-events-auto"
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mobile floating diagonal corner order stub above cart bar */}
      {placedOrder && (
        <div className="fixed right-4 bottom-20 z-30 lg:hidden">
          <FloatingCornerOrderCard
            order={placedOrder}
            onClick={() => setOrderModalOpen(true)}
            className="w-[215px] -rotate-2"
          />
        </div>
      )}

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

      {/* Full-screen centered blurred Order Simulation Cycle Modal */}
      {placedOrder && orderModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Live order simulation cycle"
          onClick={() => setOrderModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xl"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="anim-modal-zoom glass-card relative max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl p-6 shadow-2xl md:p-8"
          >
            <div className="mb-4 flex items-center justify-between">
              <p className="text-[11px] font-semibold tracking-[0.16em] uppercase" style={{ color: "var(--ink-muted)" }}>
                Live Order Simulation Cycle
              </p>
              <button
                type="button"
                onClick={() => setOrderModalOpen(false)}
                aria-label="Minimize to floating corner card"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors hover:border-white/35"
                style={{ borderColor: "var(--border)", color: "var(--ink-muted)" }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <OrderCycleTracker
              order={placedOrder}
              busy={busy}
              onCancel={(id) => void handleCancelOrder(id)}
              onNewOrder={handleDismissOrder}
              dismissLabel={
                placedOrder.status === "DELIVERED" || placedOrder.status === "CANCELLED"
                  ? "Done & clear card"
                  : "Hide order card"
              }
            />
          </div>
        </div>
      )}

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
