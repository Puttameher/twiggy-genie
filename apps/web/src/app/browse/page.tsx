"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Clock, Plus, Search, ShieldAlert, Star } from "lucide-react";
import { SpiceMeter, VegMark } from "@/components/Marks";
import { apiFetch, ApiError, getStoredToken } from "@/lib/api";
import type { DishView, RestaurantView } from "@/lib/types";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];

export default function BrowsePage() {
  const router = useRouter();
  const [city, setCity] = useState("Bengaluru");
  const [query, setQuery] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [jainOnly, setJainOnly] = useState(false);
  const [openOnly, setOpenOnly] = useState(true);
  const [restaurants, setRestaurants] = useState<RestaurantView[]>([]);
  const [selected, setSelected] = useState<RestaurantView | null>(null);
  const [dishes, setDishes] = useState<DishView[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    if (!getStoredToken()) {
      router.replace("/login");
      return;
    }
    const params = new URLSearchParams({ city });
    if (query.trim()) params.set("query", query.trim());
    if (vegOnly) params.set("vegOnly", "true");
    if (jainOnly) params.set("jainOnly", "true");
    if (openOnly) params.set("openOnly", "true");

    setLoading(true);
    apiFetch<{ restaurants: RestaurantView[] }>(`/api/restaurants?${params.toString()}`)
      .then((res) => {
        setRestaurants(res.restaurants);
        if (res.restaurants.length > 0 && !res.restaurants.some((r) => r.id === selected?.id)) {
          void loadMenu(res.restaurants[0]);
        }
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
      })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city, vegOnly, jainOnly, openOnly]);

  async function loadMenu(rest: RestaurantView) {
    setSelected(rest);
    try {
      const res = await apiFetch<{ restaurant: RestaurantView; dishes: DishView[] }>(
        `/api/restaurants/${rest.id}/menu`
      );
      setDishes(res.dishes);
    } catch (err) {
      setToast({
        kind: "err",
        text: err instanceof ApiError ? err.message : "Could not load menu."
      });
    }
  }

  async function handleAddDish(dish: DishView) {
    setToast(null);
    try {
      await apiFetch("/api/cart/items", {
        method: "POST",
        body: JSON.stringify({ dishId: dish.id, quantity: 1 })
      });
      setToast({ kind: "ok", text: `Added ${dish.name} (₹${dish.price}) to your Safety Receipt.` });
    } catch (err) {
      setToast({
        kind: "err",
        text: err instanceof ApiError ? err.message : "Blocked by Safety Kernel."
      });
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Browse menus</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--ink-muted)" }}>
            120 kitchens across 6 cities, filtered live against your Safety Profile.
          </p>
        </div>
        <Link
          href="/chat"
          className="rounded-xl px-4 py-2 text-xs font-semibold transition-opacity hover:opacity-90"
          style={{ backgroundColor: "var(--ink)", color: "var(--canvas)" }}
        >
          Open Safety Receipt
        </Link>
      </div>

      {/* Filters */}
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <select
          value={city}
          onChange={(e) => setCity(e.target.value)}
          className="rounded-lg border px-3 py-2 text-xs font-semibold"
          style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
        >
          {CITIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>

        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5" style={{ color: "var(--ink-muted)" }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                const params = new URLSearchParams({ city, query: query.trim() });
                if (openOnly) params.set("openOnly", "true");
                void apiFetch<{ restaurants: RestaurantView[] }>(`/api/restaurants?${params.toString()}`).then((r) => setRestaurants(r.restaurants));
              }
            }}
            placeholder="Search dish or restaurant…"
            className="w-full rounded-lg border py-2 pr-3 pl-8 text-xs"
            style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
          />
        </div>

        {[
          { label: "Open now", val: openOnly, set: setOpenOnly },
          { label: "Veg only", val: vegOnly, set: setVegOnly },
          { label: "Jain only", val: jainOnly, set: setJainOnly }
        ].map((f) => (
          <button
            key={f.label}
            type="button"
            onClick={() => f.set(!f.val)}
            className="rounded-full border px-3 py-1.5 text-xs font-semibold"
            style={{
              borderColor: f.val ? "var(--chutney)" : "var(--border)",
              backgroundColor: f.val ? "color-mix(in srgb, var(--chutney) 14%, transparent)" : "var(--surface)",
              color: f.val ? "var(--chutney)" : "var(--ink)"
            }}
          >
            {f.label}
          </button>
        ))}
      </div>

      {toast && (
        <div
          role="status"
          className="mb-4 rounded-lg border px-4 py-2.5 text-xs font-semibold"
          style={{
            borderColor: toast.kind === "ok" ? "var(--chutney)" : "var(--chilli)",
            color: toast.kind === "ok" ? "var(--chutney)" : "var(--chilli)",
            backgroundColor: toast.kind === "ok"
              ? "color-mix(in srgb, var(--chutney) 10%, transparent)"
              : "color-mix(in srgb, var(--chilli) 10%, transparent)"
          }}
        >
          {toast.text}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Restaurant list */}
        <div className="space-y-2 lg:col-span-4">
          {loading ? (
            <div className="space-y-2">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-20 animate-pulse rounded-lg" style={{ backgroundColor: "var(--surface-alt)" }} />
              ))}
            </div>
          ) : restaurants.length === 0 ? (
            <div className="rounded-lg border p-6 text-center text-sm" style={{ borderColor: "var(--border)", color: "var(--ink-muted)" }}>
              No matching restaurants found. Try relaxing a search filter.
            </div>
          ) : (
            restaurants.map((r) => {
              const active = selected?.id === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => void loadMenu(r)}
                  className="w-full rounded-lg border p-3 text-left transition-colors"
                  style={{
                    borderColor: active ? "var(--marigold)" : "var(--border)",
                    backgroundColor: active ? "var(--surface-alt)" : "var(--surface)"
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold">{r.name}</p>
                      <p className="text-xs" style={{ color: "var(--ink-muted)" }}>
                        {r.cuisine} · {r.openHours} IST
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums">
                      <Star className="h-3 w-3" style={{ color: "var(--marigold)" }} fill="var(--marigold)" />
                      {r.rating}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center gap-3 text-[11px] tabular-nums" style={{ color: "var(--ink-muted)" }}>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" /> {r.etaMinutes}m
                    </span>
                    <span style={{ color: r.isOpenNow ? "var(--chutney)" : "var(--chilli)" }}>
                      {r.isOpenNow ? "Open" : "Closed"}
                    </span>
                    {r.injectionFlagged && (
                      <span className="inline-flex items-center gap-0.5 font-semibold" style={{ color: "var(--marigold)" }}>
                        <ShieldAlert className="h-3 w-3" /> Sanitised
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Menu dishes */}
        <div className="lg:col-span-8">
          {selected ? (
            <div className="rounded-xl border" style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}>
              <div className="border-b px-5 py-4" style={{ borderColor: "var(--border)" }}>
                <h2 className="font-display text-xl font-bold">{selected.name}</h2>
                <p className="text-xs" style={{ color: "var(--ink-muted)" }}>
                  {selected.descriptionSafe} · {selected.etaMinutes} min ETA · {selected.distanceKm} km
                </p>
              </div>
              <ul className="divide-y" style={{ borderColor: "var(--border)" }}>
                {dishes.map((d) => {
                  const safe = d.safeForUser !== false;
                  return (
                    <li key={d.id} className="flex items-center justify-between gap-4 px-5 py-3.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <VegMark type={d.vegType} jain={d.jainFriendly} />
                          <span className="text-sm font-semibold">{d.name}</span>
                          <SpiceMeter level={d.spiceLevel} />
                        </div>
                        <p className="mt-1 text-xs tabular-nums" style={{ color: "var(--ink-muted)" }}>
                          ₹{d.price} · {d.prepMinutes}m prep · Rating {d.rating}
                          {d.allergens.length > 0 ? ` · Allergens: ${d.allergens.join(", ")}` : ""}
                        </p>
                        {!safe && d.blockedReasons && d.blockedReasons.length > 0 && (
                          <p className="mt-1 text-[11px] font-semibold" style={{ color: "var(--chilli)" }}>
                            Blocked: {d.blockedReasons.join(", ")}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleAddDish(d)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-bold"
                        style={{
                          borderColor: safe ? "var(--chutney)" : "var(--border)",
                          color: safe ? "var(--chutney)" : "var(--ink-muted)"
                        }}
                      >
                        <Plus className="h-3.5 w-3.5" /> Add
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <div className="rounded-xl border p-8 text-center text-sm" style={{ borderColor: "var(--border)", color: "var(--ink-muted)" }}>
              Select a restaurant to view its menu.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
