"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight, Check, Clock, Plus, Search, ShieldCheck, Star } from "lucide-react";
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
  const [addedId, setAddedId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  function fetchRestaurants(overrideQuery?: string) {
    const q = overrideQuery !== undefined ? overrideQuery : query;
    const params = new URLSearchParams({ city });
    if (q.trim()) params.set("query", q.trim());
    if (vegOnly) params.set("vegOnly", "true");
    if (jainOnly) params.set("jainOnly", "true");
    if (openOnly) params.set("openOnly", "true");

    setLoading(true);
    apiFetch<{ restaurants: RestaurantView[] }>(`/api/restaurants?${params.toString()}`)
      .then((res) => {
        setRestaurants(res.restaurants);
        if (res.restaurants.length > 0 && !res.restaurants.some((r) => r.id === selected?.id)) {
          void loadMenu(res.restaurants[0]);
        } else if (res.restaurants.length === 0) {
          setSelected(null);
          setDishes([]);
        }
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
      })
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    if (!getStoredToken()) {
      router.replace("/login");
      return;
    }
    fetchRestaurants();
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
      setToast({ kind: "err", text: err instanceof ApiError ? err.message : "Could not load menu." });
    }
  }

  async function handleAddDish(dish: DishView) {
    setToast(null);
    try {
      await apiFetch("/api/cart/items", {
        method: "POST",
        body: JSON.stringify({ dishId: dish.id, quantity: 1 })
      });
      setAddedId(dish.id);
      setToast({ kind: "ok", text: `Added ${dish.name} (₹${dish.price}) to your Safety Receipt.` });
      window.setTimeout(() => setAddedId(null), 1300);
      window.setTimeout(() => setToast(null), 3200);
    } catch (err) {
      setToast({ kind: "err", text: err instanceof ApiError ? err.message : "Blocked by Safety Kernel." });
      window.setTimeout(() => setToast(null), 4000);
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-7">
      {/* Header */}
      <div className="anim-reveal mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="inline-flex items-center gap-2 text-xs font-medium" style={{ color: "var(--ink-muted)" }}>
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: "var(--chutney)" }} />
            {restaurants.length} kitchens in {city}
          </p>
          <h1 className="mt-1.5 font-display text-3xl font-extrabold tracking-tight md:text-4xl">
            Browse menus
          </h1>
        </div>

        <Link
          href="/chat"
          className="group inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold transition-transform duration-200 hover:-translate-y-0.5"
          style={{ backgroundColor: "var(--ink)", color: "var(--canvas)" }}
        >
          Safety Receipt
          <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
        </Link>
      </div>

      {/* Glass filter toolbar */}
      <div className="glass-card mb-6 flex flex-wrap items-center gap-2.5 rounded-2xl p-2.5">
        <select
          aria-label="Select city"
          value={city}
          onChange={(e) => setCity(e.target.value)}
          className="rounded-xl border px-3 py-2 text-xs font-semibold outline-none"
          style={{ borderColor: "var(--border)", backgroundColor: "rgba(255,255,255,0.04)", color: "var(--ink)" }}
        >
          {CITIES.map((c) => (
            <option key={c} value={c} className="bg-[#151518] text-white">
              {c}
            </option>
          ))}
        </select>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchRestaurants(query);
          }}
          className="relative flex-1 min-w-[200px]"
        >
          <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5" style={{ color: "var(--ink-muted)" }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search dish, cuisine, or kitchen…"
            className="w-full rounded-xl border py-2 pr-3 pl-9 text-xs outline-none transition-colors focus:border-white/30"
            style={{ borderColor: "var(--border)", backgroundColor: "rgba(255,255,255,0.03)" }}
          />
        </form>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { label: "Open now", val: openOnly, set: setOpenOnly },
            { label: "Veg only", val: vegOnly, set: setVegOnly },
            { label: "Jain only", val: jainOnly, set: setJainOnly }
          ].map((f) => (
            <button
              key={f.label}
              type="button"
              onClick={() => f.set(!f.val)}
              className="rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all duration-200"
              style={{
                borderColor: f.val ? "var(--chutney)" : "var(--border)",
                backgroundColor: f.val ? "color-mix(in srgb, var(--chutney) 14%, transparent)" : "transparent",
                color: f.val ? "var(--chutney)" : "var(--ink-muted)"
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main split glass layout */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Kitchen rail */}
        <div className="max-h-[calc(100vh-15rem)] space-y-2 overflow-y-auto pr-1 lg:col-span-4">
          {loading ? (
            <div className="space-y-2.5">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="glass-card h-20 animate-pulse rounded-2xl opacity-50" />
              ))}
            </div>
          ) : restaurants.length === 0 ? (
            <div className="glass-card space-y-3 rounded-2xl p-6 text-center text-xs" style={{ color: "var(--ink-muted)" }}>
              <p className="font-semibold text-white/90">
                No {openOnly ? "open " : ""}kitchens in {city} right now (IST).
              </p>
              <p>Late-night 18:00–02:00 IST kitchens are open in Mumbai, Hyderabad, and Chennai.</p>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                {["Mumbai", "Hyderabad", "Chennai"].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCity(c)}
                    className="rounded-full border px-3 py-1 font-semibold transition-colors hover:border-[var(--marigold)]"
                    style={{ borderColor: "var(--border)", color: "var(--marigold)" }}
                  >
                    {c}
                  </button>
                ))}
                {openOnly && (
                  <button
                    type="button"
                    onClick={() => setOpenOnly(false)}
                    className="rounded-full border px-3 py-1 font-semibold"
                    style={{ borderColor: "var(--border)", color: "var(--ink)" }}
                  >
                    Show closed menus
                  </button>
                )}
              </div>
            </div>
          ) : (
            restaurants.map((r) => {
              const active = selected?.id === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => void loadMenu(r)}
                  className="glass-card group w-full rounded-2xl p-4 text-left transition-all duration-200 hover:-translate-y-0.5"
                  style={{
                    borderColor: active ? "rgba(255,179,0,0.45)" : undefined,
                    background: active
                      ? "linear-gradient(125deg, rgba(255,179,0,0.12) 0%, rgba(22,22,26,0.75) 100%)"
                      : undefined
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-display text-sm font-bold">{r.name}</p>
                      <p className="mt-0.5 text-[11px]" style={{ color: "var(--ink-muted)" }}>
                        {r.cuisine} · {r.openHours} IST
                      </p>
                    </div>
                    <span
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums"
                      style={{ borderColor: "var(--border)", backgroundColor: "rgba(255,255,255,0.04)" }}
                    >
                      <Star className="h-3 w-3" style={{ color: "var(--marigold)" }} fill="var(--marigold)" />
                      {r.rating}
                    </span>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-[11px] tabular-nums">
                    <div className="flex items-center gap-3" style={{ color: "var(--ink-muted)" }}>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" /> {r.etaMinutes}m
                      </span>
                      <span style={{ color: r.isOpenNow ? "var(--chutney)" : "var(--chilli)" }}>
                        {r.isOpenNow ? "Open" : "Closed"}
                      </span>
                    </div>
                    {r.injectionFlagged && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                        style={{
                          backgroundColor: "color-mix(in srgb, var(--marigold) 14%, transparent)",
                          color: "var(--marigold)"
                        }}
                      >
                        <ShieldCheck className="h-3 w-3" /> Sanitised
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right: Frosted menu showcase */}
        <div className="lg:col-span-8">
          {selected ? (
            <div className="glass-card overflow-hidden rounded-2xl">
              <div
                className="flex flex-wrap items-center justify-between gap-4 border-b px-6 py-5"
                style={{
                  borderColor: "var(--border)",
                  background: "linear-gradient(120deg, rgba(255,255,255,0.03) 0%, rgba(255,179,0,0.06) 100%)"
                }}
              >
                <div>
                  <h2 className="font-display text-2xl font-extrabold tracking-tight">{selected.name}</h2>
                  <p className="mt-1 text-xs" style={{ color: "var(--ink-muted)" }}>
                    {selected.descriptionSafe} · {selected.etaMinutes} min ETA · {selected.distanceKm} km away
                  </p>
                </div>
                <span
                  className="rounded-full border px-3 py-1 text-[11px] font-semibold"
                  style={{
                    borderColor: selected.isOpenNow ? "color-mix(in srgb, var(--chutney) 40%, transparent)" : "var(--border)",
                    color: selected.isOpenNow ? "var(--chutney)" : "var(--chilli)"
                  }}
                >
                  {selected.isOpenNow ? "Accepting orders" : "Closed (IST)"}
                </span>
              </div>

              <div className="grid gap-3 p-5 sm:grid-cols-2">
                {dishes.map((d) => {
                  const safe = d.safeForUser !== false;
                  const isAdded = addedId === d.id;
                  return (
                    <div
                      key={d.id}
                      className="flex flex-col justify-between rounded-xl border p-4 transition-all duration-200 hover:border-white/25"
                      style={{
                        borderColor: safe ? "var(--border)" : "color-mix(in srgb, var(--chilli) 28%, transparent)",
                        backgroundColor: safe ? "rgba(255,255,255,0.025)" : "color-mix(in srgb, var(--chilli) 5%, transparent)"
                      }}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <VegMark type={d.vegType} jain={d.jainFriendly} />
                          <SpiceMeter level={d.spiceLevel} />
                        </div>
                        <p className="mt-2.5 text-sm font-bold leading-snug">{d.name}</p>
                        <p className="mt-1 text-[11px] tabular-nums" style={{ color: "var(--ink-muted)" }}>
                          {d.prepMinutes}m prep · Rating {d.rating}
                        </p>
                        {d.allergens.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {d.allergens.map((a) => (
                              <span
                                key={a}
                                className="rounded px-1.5 py-0.5 text-[10px] font-medium capitalize"
                                style={{ backgroundColor: "rgba(255,255,255,0.06)", color: "var(--ink-muted)" }}
                              >
                                {a.replace("_", " ")}
                              </span>
                            ))}
                          </div>
                        )}
                        {!safe && d.blockedReasons && d.blockedReasons.length > 0 && (
                          <p className="mt-2 text-[11px] font-semibold" style={{ color: "var(--chilli)" }}>
                            Blocked: {d.blockedReasons.join(", ")}
                          </p>
                        )}
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t pt-3" style={{ borderColor: "var(--border-subtle)" }}>
                        <span className="font-display text-lg font-extrabold tabular-nums">₹{d.price}</span>
                        <button
                          type="button"
                          onClick={() => void handleAddDish(d)}
                          className="inline-flex items-center gap-1 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 hover:scale-105 active:scale-95"
                          style={{
                            borderColor: isAdded
                              ? "var(--chutney)"
                              : safe
                                ? "rgba(255,255,255,0.22)"
                                : "var(--border)",
                            backgroundColor: isAdded
                              ? "var(--chutney)"
                              : safe
                                ? "rgba(255,255,255,0.06)"
                                : "transparent",
                            color: isAdded ? "#0B1510" : safe ? "var(--ink)" : "var(--ink-muted)"
                          }}
                        >
                          {isAdded ? <><Check className="h-3.5 w-3.5" /> Added</> : <><Plus className="h-3.5 w-3.5" /> Add</>}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="glass-card rounded-2xl p-12 text-center text-sm" style={{ color: "var(--ink-muted)" }}>
              Select a kitchen on the left to explore its menu.
            </div>
          )}
        </div>
      </div>

      {/* Floating glass toast */}
      {toast && (
        <div
          role="status"
          className="anim-msg fixed right-5 bottom-5 z-50 rounded-full border px-4 py-2.5 text-xs font-semibold shadow-2xl glass-panel"
          style={{
            borderColor: toast.kind === "ok" ? "var(--chutney)" : "var(--chilli)",
            color: toast.kind === "ok" ? "var(--chutney)" : "var(--chilli)"
          }}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
