"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Brain, Check, Mic, MicOff, Sparkles, Trash2 } from "lucide-react";
import { apiFetch, ApiError, getStoredToken } from "@/lib/api";
import type { Diet, UserProfile } from "@/lib/types";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];
const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];

interface SpeechRecLike {
  lang: string;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const ALLERGEN_KEYWORDS: Record<string, string> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  moongphali: "peanut",
  "tree nut": "tree_nut",
  nuts: "tree_nut",
  cashew: "tree_nut",
  almond: "tree_nut",
  badam: "tree_nut",
  kaju: "tree_nut",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  cheese: "dairy",
  paneer: "dairy",
  gluten: "gluten",
  wheat: "gluten",
  maida: "gluten",
  soy: "soy",
  soya: "soy",
  tofu: "soy",
  egg: "egg",
  eggs: "egg",
  anda: "egg",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish"
};

function parseSpokenProfile(transcript: string): {
  city?: string;
  diet?: Diet;
  allergens: string[];
  budget?: number;
} {
  const lower = transcript.toLowerCase();
  const foundCity = CITIES.find((c) => lower.includes(c.toLowerCase()));

  let diet: Diet | undefined;
  if (/\bjain\b/.test(lower)) diet = "jain";
  else if (/\beggetarian\b|\begg\s*only\b/.test(lower)) diet = "eggetarian";
  else if (/\bnon\s*-?\s*veg\b|\bchicken\b|\bmeat\b/.test(lower)) diet = "nonveg";
  else if (/\bveg\b|\bvegetarian\b|\bpure\s*veg\b/.test(lower)) diet = "veg";

  const allergenSet = new Set<string>();
  for (const [kw, canonical] of Object.entries(ALLERGEN_KEYWORDS)) {
    if (lower.includes(kw)) allergenSet.add(canonical);
  }

  let budget: number | undefined;
  const budgetMatch = /(?:budget|under|below|max|₹|rs\.?|rupees?)\s*(\d{2,5})/.exec(lower) ?? /(\d{3,5})\s*(?:rupees?|budget|rs)/.exec(lower);
  if (budgetMatch) {
    const val = Number(budgetMatch[1]);
    if (val >= 50 && val <= 100000) budget = val;
  }

  return { city: foundCity, diet, allergens: [...allergenSet], budget };
}

export default function ProfilePage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState<Diet>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [useBudgetCap, setUseBudgetCap] = useState(false);
  const [budget, setBudget] = useState(500);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [memories, setMemories] = useState<
    Array<{
      id: string;
      factText: string;
      category: "preference" | "order_habit" | "avoid";
      source: "order" | "chat";
      confidence: number;
      updatedAt: string;
    }>
  >([]);

  // Voice mascot assistant state
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [parsedSummary, setParsedSummary] = useState<string | null>(null);
  const recRef = useRef<SpeechRecLike | null>(null);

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

    apiFetch<UserProfile>("/api/profile")
      .then((p) => {
        setName(p.name);
        setCity(p.city);
        setAddress(p.address);
        setDiet(p.diet);
        setAllergens(p.allergens);
        setUseBudgetCap(p.defaultBudget > 0);
        setBudget(p.defaultBudget > 0 ? p.defaultBudget : 500);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
      });

    apiFetch<{
      memories: Array<{
        id: string;
        factText: string;
        category: "preference" | "order_habit" | "avoid";
        source: "order" | "chat";
        confidence: number;
        updatedAt: string;
      }>;
    }>("/api/memories")
      .then((res) => setMemories(res.memories ?? []))
      .catch(() => undefined);
  }, [router]);

  async function handleDeleteMemory(id: string) {
    try {
      await apiFetch(`/api/memories/${id}`, { method: "DELETE" });
      setMemories((prev) => prev.filter((m) => m.id !== id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete memory.");
    }
  }

  function startVoiceProfile() {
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
      const spoken = ev.results?.[0]?.[0]?.transcript ?? "";
      if (!spoken) return;
      setTranscript(spoken);
      const parsed = parseSpokenProfile(spoken);
      const changes: string[] = [];
      if (parsed.city) {
        setCity(parsed.city);
        changes.push(`City → ${parsed.city}`);
      }
      if (parsed.diet) {
        setDiet(parsed.diet);
        changes.push(`Diet → ${parsed.diet}`);
      }
      if (parsed.allergens.length > 0) {
        setAllergens((prev) => [...new Set([...prev, ...parsed.allergens])]);
        changes.push(`Allergens added → ${parsed.allergens.join(", ")}`);
      }
      if (parsed.budget) {
        setUseBudgetCap(true);
        setBudget(parsed.budget);
        changes.push(`Budget → ₹${parsed.budget}`);
      }
      setSaved(false);
      setParsedSummary(
        changes.length > 0
          ? `Updated: ${changes.join(" · ")}. Click Save changes to lock it in.`
          : "Didn't catch a city, diet, allergen, or budget — try saying e.g. 'Mumbai, Jain, no peanuts, budget 400'."
      );
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    setParsedSummary(null);
    rec.start();
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaved(false);
    setError(null);
    try {
      await apiFetch("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({
          name,
          city,
          address,
          diet,
          allergens,
          defaultBudget: useBudgetCap ? Number(budget) : 0
        })
      });
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save profile.");
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold tracking-tight">Safety Profile</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--ink-muted)" }}>
          Speak your preferences to the Twiggy assistant or edit them manually below.
        </p>
      </div>

      {/* Interactive Twiggy Mascot AI Voice Assistant */}
      <section
        className="flex flex-col items-center gap-5 rounded-2xl border p-6 sm:flex-row sm:justify-between"
        style={{
          borderColor: "var(--border)",
          background:
            "linear-gradient(125deg, var(--surface) 0%, color-mix(in srgb, var(--marigold) 7%, var(--surface)) 100%)"
        }}
      >
        <div className="flex items-center gap-4">
          {/* Playful minimal Twiggy AI Mascot */}
          <div
            className={`relative flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border ${
              listening ? "mascot-listening" : "anim-float"
            }`}
            style={{
              borderColor: listening ? "var(--marigold)" : "var(--border)",
              backgroundColor: "var(--surface-alt)"
            }}
          >
            <svg viewBox="0 0 64 64" className="h-11 w-11" aria-hidden="true">
              {/* Cute minimalist rounded bot/chef dome using our logo tones */}
              <rect x="12" y="18" width="40" height="32" rx="14" fill="#18181C" stroke="rgba(255,255,255,0.22)" strokeWidth="2" />
              <circle cx="25" cy="33" r={listening ? "3.5" : "3"} fill={listening ? "#FFB300" : "#3AD992"} />
              <circle cx="39" cy="33" r={listening ? "3.5" : "3"} fill={listening ? "#FFB300" : "#3AD992"} />
              <path d="M26 41 Q32 45 38 41" fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth="2.2" strokeLinecap="round" />
              <line x1="32" y1="10" x2="32" y2="18" stroke="#FFB300" strokeWidth="2.5" strokeLinecap="round" />
              <circle cx="32" cy="9" r="3" fill="#FFB300" />
            </svg>
          </div>

          <div>
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" style={{ color: "var(--marigold)" }} />
              <p className="font-display text-base font-bold">Speak your preferences</p>
            </div>
            <p className="mt-1 max-w-md text-xs leading-relaxed" style={{ color: "var(--ink-muted)" }}>
              Try: <em>&ldquo;I&rsquo;m in Mumbai, vegetarian, allergic to peanuts and dairy, budget 400&rdquo;</em>
            </p>
            {transcript && (
              <p className="mt-2 text-xs italic" style={{ color: "var(--ink)" }}>
                Heard: &ldquo;{transcript}&rdquo;
              </p>
            )}
            {parsedSummary && (
              <p className="mt-1 text-xs font-medium" style={{ color: "var(--chutney)" }}>
                {parsedSummary}
              </p>
            )}
          </div>
        </div>

        {voiceSupported ? (
          <button
            type="button"
            onClick={startVoiceProfile}
            className="inline-flex shrink-0 items-center gap-2 rounded-full border px-5 py-2.5 text-xs font-bold transition-transform duration-150 hover:scale-105 active:scale-95"
            style={{
              borderColor: listening ? "var(--chilli)" : "var(--marigold)",
              backgroundColor: listening
                ? "color-mix(in srgb, var(--chilli) 16%, transparent)"
                : "color-mix(in srgb, var(--marigold) 16%, transparent)",
              color: listening ? "var(--chilli)" : "var(--marigold)"
            }}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            {listening ? "Listening…" : "Tap to speak"}
          </button>
        ) : (
          <span className="text-[11px]" style={{ color: "var(--ink-muted)" }}>
            Voice unsupported in this browser — edit below
          </span>
        )}
      </section>

      {/* Manual form */}
      <form
        onSubmit={handleSave}
        className="glass-card space-y-5 rounded-2xl p-6"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="p-name" className="mb-1.5 block text-xs font-semibold">Name</label>
            <input
              id="p-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border px-3 py-2 text-sm outline-none focus:border-white/35"
              style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
            />
          </div>
          <div>
            <label htmlFor="p-city" className="mb-1.5 block text-xs font-semibold">City</label>
            <select
              id="p-city"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full rounded-xl border px-3 py-2 text-sm outline-none focus:border-white/35"
              style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
            >
              {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="p-address" className="mb-1.5 block text-xs font-semibold">Delivery address</label>
          <input
            id="p-address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full rounded-xl border px-3 py-2 text-sm outline-none focus:border-white/35"
            style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="p-diet" className="mb-1.5 block text-xs font-semibold">Diet</label>
            <select
              id="p-diet"
              value={diet}
              onChange={(e) => setDiet(e.target.value as Diet)}
              className="w-full rounded-xl border px-3 py-2 text-sm outline-none focus:border-white/35"
              style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
            >
              <option value="jain">Jain</option>
              <option value="veg">Vegetarian</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-veg</option>
            </select>
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="p-budget" className="text-xs font-semibold">
                Spending limit (optional)
              </label>
              <button
                type="button"
                onClick={() => setUseBudgetCap((v) => !v)}
                className="rounded-full border px-2.5 py-0.5 text-[10px] font-bold"
                style={{
                  borderColor: useBudgetCap ? "var(--chutney)" : "var(--border)",
                  color: useBudgetCap ? "var(--chutney)" : "var(--ink-muted)"
                }}
              >
                {useBudgetCap ? "Cap ON" : "No limit"}
              </button>
            </div>
            {useBudgetCap ? (
              <input
                id="p-budget"
                type="number"
                min={50}
                max={100000}
                value={budget}
                onChange={(e) => setBudget(Number(e.target.value))}
                className="w-full rounded-xl border px-3 py-2 text-sm tabular-nums outline-none focus:border-white/35"
                style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
              />
            ) : (
              <div
                className="rounded-xl border px-3 py-2 text-sm"
                style={{ borderColor: "var(--border)", color: "var(--ink-muted)", backgroundColor: "var(--canvas)" }}
              >
                No budget limit
              </div>
            )}
          </div>
        </div>

        <div>
          <p className="mb-2 text-xs font-semibold">Allergens strictly blocked by Safety Kernel</p>
          <div className="flex flex-wrap gap-2">
            {ALLERGENS.map((a) => {
              const active = allergens.includes(a);
              return (
                <button
                  key={a}
                  type="button"
                  onClick={() =>
                    setAllergens((prev) =>
                      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
                    )
                  }
                  className="rounded-full border px-3.5 py-1.5 text-xs font-semibold capitalize transition-colors"
                  style={{
                    borderColor: active ? "var(--chilli)" : "var(--border)",
                    backgroundColor: active ? "color-mix(in srgb, var(--chilli) 14%, transparent)" : "var(--canvas)",
                    color: active ? "var(--chilli)" : "var(--ink-muted)"
                  }}
                >
                  {a.replace("_", " ")}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between pt-2">
          <div>
            {saved && (
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: "var(--chutney)" }}>
                <Check className="h-3.5 w-3.5" /> Saved to your Safety Profile
              </p>
            )}
            {error && <p className="text-xs font-semibold" style={{ color: "var(--chilli)" }}>{error}</p>}
          </div>

          <button
            type="submit"
            className="rounded-xl px-6 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90"
            style={{ backgroundColor: "var(--ink)", color: "var(--canvas)" }}
          >
            Save changes
          </button>
        </div>
      </form>

      {/* Tier 3: Cross-Session Hybrid RAG Memory (pgvector + tsvector + RRF) */}
      <section className="glass-card space-y-4 rounded-2xl p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Brain className="h-4 w-4" style={{ color: "var(--marigold)" }} />
              <h2 className="font-display text-lg font-semibold">What Genie remembers</h2>
              <span
                className="rounded-full border px-2 py-0.5 text-[10px] font-semibold"
                style={{
                  borderColor: "rgba(226,179,132,0.28)",
                  backgroundColor: "rgba(226,179,132,0.08)",
                  color: "var(--marigold)"
                }}
              >
                Hybrid RAG · pgvector + FTS
              </span>
            </div>
            <p className="mt-1 text-xs" style={{ color: "var(--ink-muted)" }}>
              Soft preference hints derived from your real orders and chats. Safety Kernel always overrides them.
            </p>
          </div>
          <span className="shrink-0 text-xs font-medium tabular-nums" style={{ color: "var(--ink-muted)" }}>
            {memories.length} stored
          </span>
        </div>

        {memories.length === 0 ? (
          <div
            className="rounded-xl border border-dashed px-4 py-6 text-center text-xs"
            style={{ borderColor: "var(--border)", color: "var(--ink-muted)" }}
          >
            No memories yet. Mention what you enjoy in chat (e.g. &ldquo;I love spicy biryani&rdquo;) or place an order to build Hybrid RAG memory automatically.
          </div>
        ) : (
          <ul className="space-y-2">
            {memories.map((mem) => (
              <li
                key={mem.id}
                className="flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5"
                style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{mem.factText}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px]">
                    <span
                      className="rounded-full px-2 py-0.5 font-semibold capitalize"
                      style={{
                        backgroundColor:
                          mem.category === "avoid"
                            ? "color-mix(in srgb, var(--chilli) 14%, transparent)"
                            : mem.category === "order_habit"
                            ? "color-mix(in srgb, var(--chutney) 14%, transparent)"
                            : "color-mix(in srgb, var(--marigold) 14%, transparent)",
                        color:
                          mem.category === "avoid"
                            ? "var(--chilli)"
                            : mem.category === "order_habit"
                            ? "var(--chutney)"
                            : "var(--marigold)"
                      }}
                    >
                      {mem.category.replace("_", " ")}
                    </span>
                    <span style={{ color: "var(--ink-muted)" }}>from {mem.source}</span>
                    <span className="tabular-nums" style={{ color: "var(--ink-muted)" }}>
                      {Math.round(mem.confidence * 100)}% confidence
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteMemory(mem.id)}
                  aria-label={`Delete memory ${mem.factText}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors hover:border-[var(--chilli)] hover:text-[var(--chilli)]"
                  style={{ borderColor: "var(--border)", color: "var(--ink-muted)" }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
