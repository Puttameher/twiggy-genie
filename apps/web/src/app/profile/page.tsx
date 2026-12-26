"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch, ApiError, getStoredToken } from "@/lib/api";
import type { Diet, UserProfile } from "@/lib/types";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];
const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];

export default function ProfilePage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState<Diet>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState(500);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!getStoredToken()) {
      router.replace("/login");
      return;
    }
    apiFetch<UserProfile>("/api/profile")
      .then((p) => {
        setName(p.name);
        setCity(p.city);
        setAddress(p.address);
        setDiet(p.diet);
        setAllergens(p.allergens);
        setBudget(p.defaultBudget);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
      });
  }, [router]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaved(false);
    setError(null);
    try {
      await apiFetch("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({ name, city, address, diet, allergens, defaultBudget: Number(budget) })
      });
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save profile.");
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="font-display text-3xl font-bold">Safety Profile</h1>
      <p className="mt-1 text-sm" style={{ color: "var(--ink-muted)" }}>
        Changes take effect immediately across chat, browse, and MCP tool calls.
      </p>

      <form
        onSubmit={handleSave}
        className="mt-6 space-y-5 rounded-xl border p-6"
        style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="p-name" className="mb-1 block text-xs font-semibold">Name</label>
            <input
              id="p-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
            />
          </div>
          <div>
            <label htmlFor="p-city" className="mb-1 block text-xs font-semibold">City</label>
            <select
              id="p-city"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
            >
              {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="p-address" className="mb-1 block text-xs font-semibold">Delivery address</label>
          <input
            id="p-address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full rounded-lg border px-3 py-2 text-sm"
            style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="p-diet" className="mb-1 block text-xs font-semibold">Diet</label>
            <select
              id="p-diet"
              value={diet}
              onChange={(e) => setDiet(e.target.value as Diet)}
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
            >
              <option value="jain">Jain</option>
              <option value="veg">Vegetarian</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-veg</option>
            </select>
          </div>
          <div>
            <label htmlFor="p-budget" className="mb-1 block text-xs font-semibold">Default budget (₹)</label>
            <input
              id="p-budget"
              type="number"
              min={50}
              max={100000}
              value={budget}
              onChange={(e) => setBudget(Number(e.target.value))}
              className="w-full rounded-lg border px-3 py-2 text-sm tabular-nums"
              style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
            />
          </div>
        </div>

        <div>
          <p className="mb-2 text-xs font-semibold">Allergens</p>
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
                  className="rounded-full border px-3 py-1.5 text-xs font-semibold capitalize"
                  style={{
                    borderColor: active ? "var(--chilli)" : "var(--border)",
                    backgroundColor: active ? "color-mix(in srgb, var(--chilli) 12%, transparent)" : "var(--canvas)",
                    color: active ? "var(--chilli)" : "var(--ink)"
                  }}
                >
                  {a.replace("_", " ")}
                </button>
              );
            })}
          </div>
        </div>

        {saved && <p className="text-xs font-semibold" style={{ color: "var(--chutney)" }}>Profile saved.</p>}
        {error && <p className="text-xs font-semibold" style={{ color: "var(--chilli)" }}>{error}</p>}

        <button
          type="submit"
          className="rounded-xl px-5 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90"
          style={{ backgroundColor: "var(--ink)", color: "var(--canvas)" }}
        >
          Save changes
        </button>
      </form>
    </div>
  );
}
