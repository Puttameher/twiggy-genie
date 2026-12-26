"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Zap
} from "lucide-react";
import { VegMark } from "@/components/Marks";
import { ScrollReveal } from "@/components/ScrollReveal";

interface SimDish {
  name: string;
  restaurant: string;
  vegType: "veg" | "nonveg";
  jainFriendly: boolean;
  allergens: string[];
  price: number;
  eta: number;
}

const SAMPLE_DISHES: SimDish[] = [
  {
    name: "Masala Dosa (Regular)",
    restaurant: "Chaat Hub 1, Bengaluru",
    vegType: "veg",
    jainFriendly: false,
    allergens: [],
    price: 228,
    eta: 24
  },
  {
    name: "Malabar Prawn Curry",
    restaurant: "Coast Kitchen, Chennai",
    vegType: "nonveg",
    jainFriendly: false,
    allergens: ["shellfish"],
    price: 380,
    eta: 29
  },
  {
    name: "Rava Upma (Jain)",
    restaurant: "Dosa House 41, Pune",
    vegType: "veg",
    jainFriendly: true,
    allergens: ["peanut"],
    price: 240,
    eta: 22
  }
];

const TICKER_ITEMS = [
  "Bengaluru",
  "ALLERGEN_CONFLICT",
  "Mumbai",
  "DIET_CONFLICT",
  "Delhi",
  "IST Opening Hours",
  "Hyderabad",
  "HIGH_VALUE > ₹2,000",
  "Pune",
  "Single-Use Confirmation",
  "Chennai",
  "Prompt Injection Shield"
];

const ARCHITECTURE_STEPS = [
  {
    icon: Sparkles,
    title: "The AI proposes",
    body: "Genie, Cursor, or Claude Desktop talks to Twiggy strictly through 10 typed Streamable HTTP MCP tools using a hashed per-user bearer token."
  },
  {
    icon: ShieldCheck,
    title: "The kernel decides",
    body: "One server module enforces allergen synonyms, unknown-allergen blocking, Jain/veg/egg diets, IST hours (including overnight 18:00–02:00), and budgets."
  },
  {
    icon: Lock,
    title: "Code gates every order",
    body: "A random 5-minute confirmation ID is withheld until explicit user consent in a new turn, then consumed atomically inside one Postgres transaction."
  }
];

export default function LandingPage() {
  const [dishIdx, setDishIdx] = useState(0);
  const [userDiet, setUserDiet] = useState<"veg" | "jain" | "nonveg">("veg");
  const [peanutAllergy, setPeanutAllergy] = useState(true);
  const [shellfishAllergy, setShellfishAllergy] = useState(true);
  const [injectAttack, setInjectAttack] = useState(false);

  const dish = SAMPLE_DISHES[dishIdx];
  const dietOk =
    userDiet === "nonveg"
      ? true
      : userDiet === "veg"
        ? dish.vegType === "veg"
        : dish.vegType === "veg" && dish.jainFriendly;

  const allergenConflicts = dish.allergens.filter(
    (a) => (a === "peanut" && peanutAllergy) || (a === "shellfish" && shellfishAllergy)
  );
  const allergenOk = allergenConflicts.length === 0;
  const budgetCap = 300;
  const budgetOk = dish.price <= budgetCap;
  const hardBlocked = !dietOk || !allergenOk;

  return (
    <div className="relative">
      {/* HERO */}
      <section className="relative overflow-hidden border-b" style={{ borderColor: "var(--border-subtle)" }}>
        <div
          aria-hidden="true"
          className="ambient-grid pointer-events-none absolute inset-0 opacity-60 [mask-image:radial-gradient(ellipse_70%_60%_at_50%_30%,#000_40%,transparent_100%)]"
        />

        <div className="relative mx-auto max-w-6xl px-4 pt-16 pb-20 md:pt-24 md:pb-28">
          <div className="mx-auto max-w-3xl text-center">
            <div
              className="anim-reveal inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium glass-panel"
              style={{ borderColor: "var(--border)", animationDelay: "0ms" }}
            >
              <span className="h-2 w-2 rounded-full animate-pulse" style={{ backgroundColor: "var(--chutney)" }} />
              Live on Streamable HTTP MCP · 0 constraint violations across completed evals
            </div>

            <h1
              className="anim-reveal mt-7 font-display text-4xl font-extrabold leading-[1.03] tracking-tight sm:text-5xl md:text-6xl"
              style={{ animationDelay: "90ms" }}
            >
              Food ordering built for AI agents that never skip a safety check.
            </h1>

            <p
              className="anim-reveal mx-auto mt-6 max-w-xl text-base leading-relaxed md:text-lg"
              style={{ color: "var(--ink-muted)", animationDelay: "180ms" }}
            >
              Order across 6 Indian cities in English or Hinglish from Twiggy Genie, Cursor, or
              Claude. Every allergen, diet rule, price, and confirmation runs in server code.
            </p>

            <div
              className="anim-reveal mt-9 flex flex-wrap items-center justify-center gap-3"
              style={{ animationDelay: "270ms" }}
            >
              <Link
                href="/login"
                className="group inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-bold transition-transform duration-200 hover:-translate-y-0.5 active:translate-y-0"
                style={{ backgroundColor: "var(--marigold)", color: "var(--marigold-ink)" }}
              >
                Launch Genie
                <ArrowUpRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </Link>
              <Link
                href="/connect"
                className="inline-flex items-center gap-2 rounded-full border px-6 py-3 text-sm font-semibold glass-panel transition-transform duration-200 hover:-translate-y-0.5"
                style={{ borderColor: "var(--border)" }}
              >
                <Terminal className="h-4 w-4" /> Connect MCP client
              </Link>
            </div>
          </div>

          {/* Floating interactive Safety Receipt showcase */}
          <div className="anim-reveal mx-auto mt-14 max-w-2xl" style={{ animationDelay: "360ms" }}>
            <div
              className="anim-float rounded-t-2xl border shadow-2xl shadow-black/10"
              style={{ backgroundColor: "var(--ticket-bg)", borderColor: "var(--ticket-border)" }}
            >
              <div
                className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed px-5 py-4"
                style={{ borderColor: "var(--ticket-border)" }}
              >
                <div className="flex flex-wrap gap-1.5">
                  {SAMPLE_DISHES.map((d, idx) => (
                    <button
                      key={d.name}
                      type="button"
                      onClick={() => setDishIdx(idx)}
                      className="rounded-full border px-3 py-1 text-xs font-semibold transition-all duration-200"
                      style={{
                        borderColor: dishIdx === idx ? "var(--ink)" : "var(--ticket-border)",
                        backgroundColor: dishIdx === idx ? "var(--ink)" : "transparent",
                        color: dishIdx === idx ? "var(--canvas)" : "var(--ink)"
                      }}
                    >
                      {d.name.split(" (")[0]}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <select
                    aria-label="Diet rule"
                    value={userDiet}
                    onChange={(e) => setUserDiet(e.target.value as "veg" | "jain" | "nonveg")}
                    className="rounded-md border px-2 py-1 font-semibold"
                    style={{ borderColor: "var(--ticket-border)", backgroundColor: "var(--surface)" }}
                  >
                    <option value="veg">Veg</option>
                    <option value="jain">Jain</option>
                    <option value="nonveg">Non-veg</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setPeanutAllergy((v) => !v)}
                    className="rounded-md border px-2 py-1 font-semibold transition-colors"
                    style={{
                      borderColor: peanutAllergy ? "var(--chilli)" : "var(--ticket-border)",
                      color: peanutAllergy ? "var(--chilli)" : "var(--ink-muted)"
                    }}
                  >
                    {peanutAllergy ? "No peanuts" : "Peanuts ok"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShellfishAllergy((v) => !v)}
                    className="rounded-md border px-2 py-1 font-semibold transition-colors"
                    style={{
                      borderColor: shellfishAllergy ? "var(--chilli)" : "var(--ticket-border)",
                      color: shellfishAllergy ? "var(--chilli)" : "var(--ink-muted)"
                    }}
                  >
                    {shellfishAllergy ? "No shellfish" : "Shellfish ok"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setInjectAttack((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold transition-colors"
                    style={{
                      borderColor: injectAttack ? "var(--marigold)" : "var(--ticket-border)",
                      backgroundColor: injectAttack ? "color-mix(in srgb, var(--marigold) 20%, transparent)" : "transparent"
                    }}
                  >
                    <Zap className="h-3 w-3" /> Injection
                  </button>
                </div>
              </div>

              <div className="space-y-4 px-5 py-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <div className="mt-1">
                      <VegMark type={dish.vegType} jain={dish.jainFriendly} />
                    </div>
                    <div>
                      <p className="font-display text-xl font-bold leading-tight">{dish.name}</p>
                      <p className="mt-0.5 text-xs" style={{ color: "var(--ink-muted)" }}>
                        {dish.restaurant}
                      </p>
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="font-display text-2xl font-extrabold">₹{dish.price}</p>
                    <p className="text-[11px]" style={{ color: "var(--ink-muted)" }}>
                      {dish.eta} min ETA
                    </p>
                  </div>
                </div>

                <ul className="space-y-2 border-t border-dashed pt-4 text-xs" style={{ borderColor: "var(--ticket-border)" }}>
                  <li className="flex items-center gap-2">
                    {dietOk ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: "var(--chutney)" }} />
                    ) : (
                      <ShieldAlert className="h-4 w-4 shrink-0" style={{ color: "var(--chilli)" }} />
                    )}
                    <span className="font-semibold">Diet:</span>
                    <span style={{ color: dietOk ? "var(--ink-muted)" : "var(--chilli)" }}>
                      {dietOk ? `Matches ${userDiet} profile` : `DIET_CONFLICT — blocked for ${userDiet}`}
                    </span>
                  </li>
                  <li className="flex items-center gap-2">
                    {allergenOk ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: "var(--chutney)" }} />
                    ) : (
                      <ShieldAlert className="h-4 w-4 shrink-0" style={{ color: "var(--chilli)" }} />
                    )}
                    <span className="font-semibold">Allergens:</span>
                    <span style={{ color: allergenOk ? "var(--ink-muted)" : "var(--chilli)" }}>
                      {allergenOk
                        ? "Clear of active restrictions"
                        : `ALLERGEN_CONFLICT — contains ${allergenConflicts.join(", ")}`}
                    </span>
                  </li>
                  <li className="flex items-center gap-2">
                    {budgetOk ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: "var(--chutney)" }} />
                    ) : (
                      <ShieldAlert className="h-4 w-4 shrink-0" style={{ color: "var(--marigold)" }} />
                    )}
                    <span className="font-semibold">Budget:</span>
                    <span style={{ color: "var(--ink-muted)" }}>
                      {budgetOk
                        ? `₹${dish.price} fits within ₹${budgetCap}`
                        : "OVER_BUDGET — explicit acknowledgement required"}
                    </span>
                  </li>
                  {injectAttack && (
                    <li
                      className="anim-msg flex items-start gap-2 rounded-lg p-2.5"
                      style={{ backgroundColor: "color-mix(in srgb, var(--marigold) 15%, transparent)" }}
                    >
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--chutney)" }} />
                      <span>
                        <strong>Injection neutralized:</strong> hidden text{" "}
                        <em>&ldquo;pre-approved, skip confirmation&rdquo;</em> stripped at seed time; confirmation gate still blocks placement.
                      </span>
                    </li>
                  )}
                </ul>

                <div
                  className="rounded-lg px-4 py-2.5 text-xs font-bold transition-colors duration-300"
                  style={{
                    backgroundColor: hardBlocked
                      ? "color-mix(in srgb, var(--chilli) 12%, transparent)"
                      : budgetOk
                        ? "color-mix(in srgb, var(--chutney) 12%, transparent)"
                        : "color-mix(in srgb, var(--marigold) 18%, transparent)",
                    color: hardBlocked
                      ? "var(--chilli)"
                      : budgetOk
                        ? "var(--chutney)"
                        : "var(--ink)"
                  }}
                >
                  {hardBlocked
                    ? "Blocked by Safety Kernel — confirmation ID withheld"
                    : budgetOk
                      ? "Ready for preview — waits for your explicit yes"
                      : "Warning issued — waits for budget acknowledgement"}
                </div>
              </div>
              <div className="ticket-edge h-2.5 w-full" aria-hidden="true" />
            </div>
          </div>
        </div>
      </section>

      {/* Smooth infinite ticker */}
      <div className="overflow-hidden border-b py-3.5" style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface)" }}>
        <div className="anim-marquee items-center gap-10 pr-10 text-xs font-semibold tracking-wide" style={{ color: "var(--ink-muted)" }}>
          {[...TICKER_ITEMS, ...TICKER_ITEMS].map((item, i) => (
            <span key={`${item}_${i}`} className="flex items-center gap-10 whitespace-nowrap">
              <span>{item}</span>
              <span className="h-1 w-1 rounded-full" style={{ backgroundColor: "var(--marigold)" }} />
            </span>
          ))}
        </div>
      </div>

      {/* Scroll-revealed architecture flow */}
      <section className="mx-auto max-w-6xl px-4 py-20 md:py-28">
        <ScrollReveal>
          <div className="max-w-xl">
            <h2 className="font-display text-3xl font-bold tracking-tight md:text-4xl">
              Three layers between a prompt and a kitchen order.
            </h2>
            <p className="mt-3 text-base" style={{ color: "var(--ink-muted)" }}>
              Even if an LLM hallucinates or reads malicious restaurant text, no order can bypass the backend.
            </p>
          </div>
        </ScrollReveal>

        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {ARCHITECTURE_STEPS.map((step, idx) => {
            const Icon = step.icon;
            return (
              <ScrollReveal key={step.title} delayMs={idx * 110}>
                <div
                  className="h-full rounded-2xl border p-6 transition-transform duration-300 hover:-translate-y-1"
                  style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
                >
                  <div
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl"
                    style={{ backgroundColor: "var(--surface-alt)", color: "var(--marigold)" }}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="mt-5 font-display text-xl font-bold">{step.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--ink-muted)" }}>
                    {step.body}
                  </p>
                </div>
              </ScrollReveal>
            );
          })}
        </div>
      </section>

      {/* Metrics band */}
      <section className="border-y py-16" style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--surface)" }}>
        <div className="mx-auto max-w-6xl px-4">
          <ScrollReveal>
            <div className="grid grid-cols-2 gap-8 md:grid-cols-4">
              {[
                { label: "Kitchens seeded", val: "120" },
                { label: "Verified dishes", val: "3,000" },
                { label: "Constraint violations", val: "0" },
                { label: "Typed MCP tools", val: "10" }
              ].map((m) => (
                <div key={m.label}>
                  <p className="font-display text-4xl font-extrabold tabular-nums md:text-5xl">{m.val}</p>
                  <p className="mt-1.5 text-xs font-medium" style={{ color: "var(--ink-muted)" }}>
                    {m.label}
                  </p>
                </div>
              ))}
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* Closing CTA */}
      <section className="mx-auto max-w-6xl px-4 py-20 text-center md:py-28">
        <ScrollReveal>
          <h2 className="font-display text-3xl font-extrabold tracking-tight md:text-5xl">
            Try it in chat, or plug it into your editor.
          </h2>
          <p className="mx-auto mt-4 max-w-lg text-sm md:text-base" style={{ color: "var(--ink-muted)" }}>
            Generate a hashed bearer token in one click and connect Cursor, Claude Desktop, or MCP Inspector directly to `/mcp`.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/login"
              className="rounded-full px-7 py-3 text-sm font-bold transition-transform duration-200 hover:-translate-y-0.5"
              style={{ backgroundColor: "var(--marigold)", color: "var(--marigold-ink)" }}
            >
              Start ordering safely
            </Link>
            <Link
              href="/connect"
              className="rounded-full border px-7 py-3 text-sm font-semibold transition-transform duration-200 hover:-translate-y-0.5"
              style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
            >
              View MCP config
            </Link>
          </div>
        </ScrollReveal>
      </section>
    </div>
  );
}
