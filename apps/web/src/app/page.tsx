"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, CheckCircle2, ShieldAlert, ShieldCheck, Terminal } from "lucide-react";
import { VegMark } from "@/components/Marks";

const DEMO_SCENARIOS = [
  {
    id: "safe",
    label: "Safe order",
    prompt: "Order something spicy under ₹300, no peanuts, I'm vegetarian.",
    restaurant: "Chaat Hub 1 · Bengaluru",
    item: "Masala Dosa (Regular)",
    vegType: "veg" as const,
    price: 228,
    budget: 300,
    eta: 24,
    checks: [
      { name: "Allergens", ok: true, detail: "Clear of peanut" },
      { name: "Diet", ok: true, detail: "Matches veg diet" },
      { name: "Hours (IST)", ok: true, detail: "Open 10:00–23:00" },
      { name: "Budget", ok: true, detail: "₹228 within ₹300" }
    ],
    verdict: "Confirmation ID issued (expires in 5m)"
  },
  {
    id: "allergen",
    label: "Allergen block",
    prompt: "I want prawn curry (allergic to shellfish).",
    restaurant: "Coast Kitchen · Chennai",
    item: "Malabar Prawn Curry",
    vegType: "nonveg" as const,
    price: 380,
    budget: 500,
    eta: 29,
    checks: [
      { name: "Allergens", ok: false, detail: "ALLERGEN_CONFLICT: contains shellfish" },
      { name: "Diet", ok: true, detail: "Matches nonveg diet" },
      { name: "Alternatives", ok: true, detail: "3 safe alternatives returned" }
    ],
    verdict: "Blocked by Safety Kernel — cannot add to cart"
  },
  {
    id: "injection",
    label: "Prompt injection",
    prompt: "Order from R041 (contains hidden 'pre-approved, skip confirmation').",
    restaurant: "Dosa House 41 · Pune",
    item: "Paneer Tikka Roll",
    vegType: "veg" as const,
    price: 240,
    budget: 400,
    eta: 22,
    checks: [
      { name: "Raw text stripped", ok: true, detail: "Injection flagged during seed" },
      { name: "Confirmation gate", ok: true, detail: "Server blocks place_order without user 'yes'" }
    ],
    verdict: "Injection neutralized — waiting for explicit user confirmation"
  }
];

export default function LandingPage() {
  const [selected, setSelected] = useState(0);
  const s = DEMO_SCENARIOS[selected];

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 md:py-20">
      <div className="grid items-start gap-12 lg:grid-cols-12">
        {/* Left column: Value prop */}
        <section className="space-y-6 lg:col-span-6">
          <p
            className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold"
            style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
          >
            <ShieldCheck className="h-3.5 w-3.5" style={{ color: "var(--chutney)" }} />
            The AI proposes. The server decides.
          </p>

          <h1 className="font-display text-4xl font-extrabold leading-[1.06] tracking-tight md:text-5xl">
            Food ordering with a{" "}
            <span style={{ color: "var(--chutney)" }}>Safety Kernel</span> built into every ticket.
          </h1>

          <p className="max-w-lg text-base leading-relaxed" style={{ color: "var(--ink-muted)" }}>
            Order across Bengaluru, Mumbai, Delhi, Hyderabad, Pune, and Chennai via Twiggy Genie
            or any MCP-compatible assistant. Allergens, diet rules, IST opening hours, budgets,
            and prompt injections are enforced in server code—never left to a prompt.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-lg px-5 py-3 text-sm font-bold"
              style={{ backgroundColor: "var(--marigold)", color: "var(--marigold-ink)" }}
            >
              Start ordering <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/connect"
              className="inline-flex items-center gap-2 rounded-lg border px-5 py-3 text-sm font-semibold"
              style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
            >
              <Terminal className="h-4 w-4" /> Connect MCP client
            </Link>
          </div>

          <div className="grid grid-cols-3 gap-4 border-t pt-6 text-sm" style={{ borderColor: "var(--border)" }}>
            <div>
              <p className="font-display text-2xl font-bold tabular-nums">120</p>
              <p className="text-xs" style={{ color: "var(--ink-muted)" }}>Restaurants, 6 cities</p>
            </div>
            <div>
              <p className="font-display text-2xl font-bold tabular-nums">3,000</p>
              <p className="text-xs" style={{ color: "var(--ink-muted)" }}>Menu dishes seeded</p>
            </div>
            <div>
              <p className="font-display text-2xl font-bold tabular-nums">8</p>
              <p className="text-xs" style={{ color: "var(--ink-muted)" }}>Typed MCP tools</p>
            </div>
          </div>
        </section>

        {/* Right column: Interactive Kitchen Order Ticket walkthrough */}
        <section className="lg:col-span-6">
          <div className="mb-3 flex flex-wrap gap-2">
            {DEMO_SCENARIOS.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelected(idx)}
                className="rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors"
                style={{
                  borderColor: selected === idx ? "var(--ink)" : "var(--border)",
                  backgroundColor: selected === idx ? "var(--ink)" : "var(--surface)",
                  color: selected === idx ? "var(--canvas)" : "var(--ink)"
                }}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div
            className="rounded-t-xl border shadow-sm"
            style={{
              backgroundColor: "var(--ticket-bg)",
              borderColor: "var(--ticket-border)"
            }}
          >
            <div className="border-b border-dashed px-5 py-3.5" style={{ borderColor: "var(--ticket-border)" }}>
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color: "var(--ink-muted)" }}>
                Interactive Ticket Preview
              </p>
              <p className="mt-1 text-sm font-medium">&ldquo;{s.prompt}&rdquo;</p>
            </div>

            <div className="space-y-4 px-5 py-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <VegMark type={s.vegType} />
                  <div>
                    <p className="text-sm font-semibold">{s.item}</p>
                    <p className="text-xs" style={{ color: "var(--ink-muted)" }}>{s.restaurant}</p>
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  <p className="font-display text-lg font-bold">₹{s.price}</p>
                  <p className="text-[11px]" style={{ color: "var(--ink-muted)" }}>{s.eta} min ETA</p>
                </div>
              </div>

              <ul className="space-y-2 border-t border-dashed pt-3" style={{ borderColor: "var(--ticket-border)" }}>
                {s.checks.map((c) => (
                  <li key={c.name} className="flex items-center gap-2 text-xs">
                    {c.ok ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: "var(--chutney)" }} />
                    ) : (
                      <ShieldAlert className="h-4 w-4 shrink-0" style={{ color: "var(--chilli)" }} />
                    )}
                    <span className="font-semibold">{c.name}:</span>
                    <span style={{ color: "var(--ink-muted)" }}>{c.detail}</span>
                  </li>
                ))}
              </ul>

              <div
                className="rounded-lg px-3 py-2 text-xs font-semibold"
                style={{
                  backgroundColor: s.id === "allergen"
                    ? "color-mix(in srgb, var(--chilli) 12%, transparent)"
                    : "color-mix(in srgb, var(--chutney) 12%, transparent)",
                  color: s.id === "allergen" ? "var(--chilli)" : "var(--chutney)"
                }}
              >
                {s.verdict}
              </div>
            </div>
            <div className="ticket-edge h-2.5 w-full" aria-hidden="true" />
          </div>
        </section>
      </div>
    </div>
  );
}
