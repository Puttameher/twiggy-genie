"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch, ApiError, getStoredToken } from "@/lib/api";
import type { Diet, UserProfile } from "@/lib/types";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];
const DIETS: Array<{ value: Diet; label: string; desc: string }> = [
  { value: "jain", label: "Jain", desc: "Jain-friendly veg only" },
  { value: "veg", label: "Vegetarian", desc: "No meat, fish, or egg" },
  { value: "eggetarian", label: "Eggetarian", desc: "Veg + egg dishes" },
  { value: "nonveg", label: "Non-veg", desc: "All dishes allowed" }
];
const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];

export default function OnboardingPage() {
  const router = useRouter();
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("12 MG Road, Bengaluru");
  const [diet, setDiet] = useState<Diet>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [useBudgetCap, setUseBudgetCap] = useState(false);
  const [budget, setBudget] = useState(500);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!getStoredToken()) {
      router.replace("/login");
      return;
    }
    apiFetch<UserProfile>("/api/profile")
      .then((p) => {
        setCity(p.city);
        setAddress(p.address);
        setDiet(p.diet);
        setAllergens(p.allergens);
        setUseBudgetCap(p.defaultBudget > 0);
        setBudget(p.defaultBudget > 0 ? p.defaultBudget : 500);
      })
      .catch(() => undefined);
  }, [router]);

  function toggleAllergen(item: string) {
    setAllergens((prev) =>
      prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item]
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({
          city,
          address,
          diet,
          allergens,
          defaultBudget: useBudgetCap ? Number(budget) : 0
        })
      });
      router.push("/chat");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save profile.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <div className="glass-card rounded-2xl p-7">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em]" style={{ color: "var(--chutney)" }}>
          Step 2 of 2
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold">Configure your Safety Profile</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--ink-muted)" }}>
          These rules are enforced on the server for every Genie turn and every MCP tool call.
        </p>

        <form onSubmit={handleSave} className="mt-6 space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="city" className="mb-1 block text-xs font-semibold">
                City
              </label>
              <select
                id="city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-lg border px-3 py-2 text-sm"
                style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="budget" className="text-xs font-semibold">
                  Spending limit (optional)
                </label>
                <button
                  type="button"
                  onClick={() => setUseBudgetCap((v) => !v)}
                  className="text-[11px] font-semibold"
                  style={{ color: useBudgetCap ? "var(--chutney)" : "var(--ink-muted)" }}
                >
                  {useBudgetCap ? "Cap ON" : "No limit"}
                </button>
              </div>
              {useBudgetCap ? (
                <input
                  id="budget"
                  type="number"
                  min={50}
                  max={100000}
                  value={budget}
                  onChange={(e) => setBudget(Number(e.target.value))}
                  className="w-full rounded-lg border px-3 py-2 text-sm tabular-nums"
                  style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
                />
              ) : (
                <div
                  className="rounded-lg border px-3 py-2 text-xs"
                  style={{ borderColor: "var(--border)", color: "var(--ink-muted)", backgroundColor: "var(--canvas)" }}
                >
                  Unlimited (or ask for a cap in chat)
                </div>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="address" className="mb-1 block text-xs font-semibold">
              Delivery address
            </label>
            <input
              id="address"
              required
              minLength={3}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
            />
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold">Diet preference</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {DIETS.map((d) => {
                const active = diet === d.value;
                return (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => setDiet(d.value)}
                    className="rounded-lg border p-3 text-left transition-colors"
                    style={{
                      borderColor: active ? "var(--chutney)" : "var(--border)",
                      backgroundColor: active
                        ? "color-mix(in srgb, var(--chutney) 10%, transparent)"
                        : "var(--canvas)"
                    }}
                  >
                    <p className="text-sm font-semibold">{d.label}</p>
                    <p className="text-xs" style={{ color: "var(--ink-muted)" }}>{d.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold">Allergens to strictly block</p>
            <div className="flex flex-wrap gap-2">
              {ALLERGENS.map((a) => {
                const active = allergens.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => toggleAllergen(a)}
                    className="rounded-full border px-3 py-1.5 text-xs font-semibold capitalize transition-colors"
                    style={{
                      borderColor: active ? "var(--chilli)" : "var(--border)",
                      backgroundColor: active
                        ? "color-mix(in srgb, var(--chilli) 12%, transparent)"
                        : "var(--canvas)",
                      color: active ? "var(--chilli)" : "var(--ink)"
                    }}
                  >
                    {a.replace("_", " ")}
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <p className="text-xs font-medium" style={{ color: "var(--chilli)" }}>
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl px-4 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90"
            style={{ backgroundColor: "var(--ink)", color: "var(--canvas)" }}
          >
            {busy ? "Saving…" : "Save & open Genie"}
          </button>
        </form>
      </div>
    </div>
  );
}
