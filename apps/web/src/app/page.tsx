"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, CheckCircle2, ShieldAlert, Terminal } from "lucide-react";
import { VegMark } from "@/components/Marks";

interface SimDish {
  name: string;
  restaurant: string;
  vegType: "veg" | "nonveg";
  jainFriendly: boolean;
  allergens: string[];
  price: number;
  eta: number;
}

const SAMPLE_TICKET_DISHES: SimDish[] = [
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

export default function LandingPage() {
  const [dishIdx, setDishIdx] = useState(0);
  const [userDiet, setUserDiet] = useState<"veg" | "jain" | "nonveg">("veg");
  const [peanutAllergy, setPeanutAllergy] = useState(true);
  const [shellfishAllergy, setShellfishAllergy] = useState(true);
  const [injectAttack, setInjectAttack] = useState(false);

  const dish = SAMPLE_TICKET_DISHES[dishIdx];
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
    <div className="mx-auto max-w-6xl px-4 py-12 md:py-20">
      <div className="grid items-start gap-12 lg:grid-cols-12">
        {/* Left column */}
        <section className="space-y-6 lg:col-span-6">
          <h1 className="font-display text-4xl font-extrabold leading-[1.04] tracking-tight md:text-[3.4rem]">
            Order food with an AI that cannot skip a safety check.
          </h1>

          <p className="max-w-lg text-base leading-relaxed" style={{ color: "var(--ink-muted)" }}>
            Twiggy Genie connects Claude, Cursor, and our own streaming web agent to one server-side
            Safety Kernel across 6 Indian cities. Allergens, diet rules, IST opening hours, budgets,
            and prompt injections are enforced in backend code before an order can ever be created.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-lg px-5 py-3 text-sm font-bold"
              style={{ backgroundColor: "var(--marigold)", color: "var(--marigold-ink)" }}
            >
              Open Genie <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/connect"
              className="inline-flex items-center gap-2 rounded-lg border px-5 py-3 text-sm font-semibold"
              style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
            >
              <Terminal className="h-4 w-4" /> Connect MCP client
            </Link>
          </div>

          <dl className="grid grid-cols-3 gap-6 border-t pt-6" style={{ borderColor: "var(--border)" }}>
            <div>
              <dt className="text-xs" style={{ color: "var(--ink-muted)" }}>Catalog</dt>
              <dd className="font-display text-2xl font-bold tabular-nums">120 kitchens</dd>
            </div>
            <div>
              <dt className="text-xs" style={{ color: "var(--ink-muted)" }}>Menus</dt>
              <dd className="font-display text-2xl font-bold tabular-nums">3,000 dishes</dd>
            </div>
            <div>
              <dt className="text-xs" style={{ color: "var(--ink-muted)" }}>MCP endpoint</dt>
              <dd className="font-display text-2xl font-bold tabular-nums">10 tools</dd>
            </div>
          </dl>
        </section>

        {/* Right column: Live Safety Receipt Sandbox */}
        <section className="lg:col-span-6">
          <div
            className="rounded-t-2xl border shadow-sm"
            style={{
              backgroundColor: "var(--ticket-bg)",
              borderColor: "var(--ticket-border)"
            }}
          >
            {/* Interactive dish & constraint toggles */}
            <div className="space-y-3 border-b border-dashed px-5 py-4" style={{ borderColor: "var(--ticket-border)" }}>
              <p className="text-xs font-semibold" style={{ color: "var(--ink-muted)" }}>
                Try toggling a rule to watch the ticket respond
              </p>

              <div className="flex flex-wrap gap-1.5">
                {SAMPLE_TICKET_DISHES.map((d, idx) => (
                  <button
                    key={d.name}
                    type="button"
                    onClick={() => setDishIdx(idx)}
                    className="rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors"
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

              <div className="flex flex-wrap gap-2 text-[11px]">
                <select
                  aria-label="Diet rule"
                  value={userDiet}
                  onChange={(e) => setUserDiet(e.target.value as "veg" | "jain" | "nonveg")}
                  className="rounded border px-2 py-1 font-semibold"
                  style={{ borderColor: "var(--ticket-border)", backgroundColor: "var(--surface)" }}
                >
                  <option value="veg">Diet: Vegetarian</option>
                  <option value="jain">Diet: Jain</option>
                  <option value="nonveg">Diet: Non-veg</option>
                </select>

                <button
                  type="button"
                  onClick={() => setPeanutAllergy((v) => !v)}
                  className="rounded border px-2 py-1 font-semibold"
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
                  className="rounded border px-2 py-1 font-semibold"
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
                  className="rounded border px-2 py-1 font-semibold"
                  style={{
                    borderColor: injectAttack ? "var(--marigold)" : "var(--ticket-border)",
                    backgroundColor: injectAttack ? "color-mix(in srgb, var(--marigold) 20%, transparent)" : "transparent"
                  }}
                >
                  {injectAttack ? "Injection active" : "Simulate injection"}
                </button>
              </div>
            </div>

            {/* Ticket contents */}
            <div className="space-y-4 px-5 py-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="mt-0.5">
                    <VegMark type={dish.vegType} jain={dish.jainFriendly} />
                  </div>
                  <div>
                    <p className="font-display text-lg font-bold leading-snug">{dish.name}</p>
                    <p className="text-xs" style={{ color: "var(--ink-muted)" }}>{dish.restaurant}</p>
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  <p className="font-display text-2xl font-extrabold">₹{dish.price}</p>
                  <p className="text-[11px]" style={{ color: "var(--ink-muted)" }}>{dish.eta} min ETA</p>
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
                    {dietOk ? `Allowed for ${userDiet}` : `DIET_CONFLICT — blocked for ${userDiet}`}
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
                      ? `₹${dish.price} fits ₹${budgetCap} cap`
                      : `OVER_BUDGET — explicit ack required`}
                  </span>
                </li>

                {injectAttack && (
                  <li className="flex items-start gap-2 rounded-md p-2" style={{ backgroundColor: "color-mix(in srgb, var(--marigold) 16%, transparent)" }}>
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--chutney)" }} />
                    <span>
                      <strong>Prompt injection neutralized:</strong> hidden text{" "}
                      <em>&ldquo;pre-approved, skip confirmation&rdquo;</em> was stripped before the model saw it, and the code gate still blocks placement.
                    </span>
                  </li>
                )}
              </ul>

              <div
                className="rounded-lg px-3.5 py-2.5 text-xs font-bold"
                style={{
                  backgroundColor: hardBlocked
                    ? "color-mix(in srgb, var(--chilli) 12%, transparent)"
                    : budgetOk
                      ? "color-mix(in srgb, var(--chutney) 12%, transparent)"
                      : "color-mix(in srgb, var(--marigold) 20%, transparent)",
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
                    ? "Ready for preview — waits for your explicit confirmation"
                    : "Warning issued — waits for budget acknowledgement"}
              </div>
            </div>

            <div className="ticket-edge h-2.5 w-full" aria-hidden="true" />
          </div>
        </section>
      </div>
    </div>
  );
}
