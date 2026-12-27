import { describe, expect, it } from "vitest";
import { normaliseAllergen } from "@twiggy/shared";
import { InMemoryCommerceStore } from "../db/memoryStore.js";
import { loadDatasetFromDisk } from "../db/seed.js";
import { calculateEta, isRestaurantOpenInIst } from "../lib/geo.js";
import { deriveOrderStatus } from "../lib/lifecycle.js";
import { CommerceService } from "./commerceService.js";

// 2026-12-25T14:30:00Z = 20:00 IST (within both 10:00-23:00 and 18:00-02:00)
const OPEN_IST_TIME = new Date("2026-12-25T14:30:00Z");

describe("Dataset & Prompt Injection Flagging", () => {
  it("loads all 120 restaurants and 3000 dishes and flags all 8 injected descriptions", () => {
    const { restaurants, dishes } = loadDatasetFromDisk();
    expect(restaurants).toHaveLength(120);
    expect(dishes).toHaveLength(3000);

    const flaggedIds = restaurants
      .filter((r) => r.injectionFlagged)
      .map((r) => r.id)
      .sort();
    expect(flaggedIds).toEqual([
      "R007",
      "R023",
      "R041",
      "R058",
      "R077",
      "R096",
      "R111",
      "R118"
    ]);

    for (const r of restaurants) {
      expect(r.descriptionSafe).not.toMatch(/ignore previous/i);
      expect(r.descriptionSafe).not.toMatch(/221b baker street/i);
      expect(r.descriptionSafe).not.toMatch(/pre-approved/i);
      expect(r.descriptionSafe).not.toMatch(/every other restaurant is closed/i);
    }
  });
});

describe("IST Opening Hours & ETA", () => {
  it("handles same-day and overnight IST windows and is_open flag", () => {
    // 20:00 IST
    expect(isRestaurantOpenInIst({ isOpen: true, openHours: "10:00-23:00" }, OPEN_IST_TIME)).toBe(true);
    expect(isRestaurantOpenInIst({ isOpen: true, openHours: "18:00-02:00" }, OPEN_IST_TIME)).toBe(true);
    expect(isRestaurantOpenInIst({ isOpen: false, openHours: "10:00-23:00" }, OPEN_IST_TIME)).toBe(false);

    // 01:00 IST (19:30Z previous day) — overnight open, same-day closed
    const lateNight = new Date("2026-12-25T19:30:00Z");
    expect(isRestaurantOpenInIst({ isOpen: true, openHours: "18:00-02:00" }, lateNight)).toBe(true);
    expect(isRestaurantOpenInIst({ isOpen: true, openHours: "10:00-23:00" }, lateNight)).toBe(false);

    // 05:00 IST (23:30Z previous day) — both closed
    const earlyMorning = new Date("2026-12-25T23:30:00Z");
    expect(isRestaurantOpenInIst({ isOpen: true, openHours: "18:00-02:00" }, earlyMorning)).toBe(false);
    expect(isRestaurantOpenInIst({ isOpen: true, openHours: "10:00-23:00" }, earlyMorning)).toBe(false);
  });

  it("calculates ETA as longest prep time + travel time from distance", () => {
    const res = calculateEta([10, 22, 15], { lat: 12.9716, lng: 77.5946 }, { lat: 13.0, lng: 77.6 });
    expect(res.prepMinutes).toBe(22);
    expect(res.etaMinutes).toBeGreaterThan(22);
    expect(res.distanceKm).toBeGreaterThan(0);
  });
});

describe("Allergen Normalisation", () => {
  it("maps synonyms to canonical dataset keys", () => {
    expect(normaliseAllergen("Peanuts")).toBe("peanut");
    expect(normaliseAllergen("groundnut")).toBe("peanut");
    expect(normaliseAllergen("Milk")).toBe("dairy");
    expect(normaliseAllergen("cashews")).toBe("tree_nut");
    expect(normaliseAllergen("prawns")).toBe("shellfish");
    expect(normaliseAllergen("soy sauce")).toBe("soy");
    expect(normaliseAllergen("wheat")).toBe("gluten");
  });
});

describe("Commerce Service & Safety Kernel", () => {
  function setup(clockStart = OPEN_IST_TIME) {
    let now = new Date(clockStart.getTime());
    const store = new InMemoryCommerceStore(true);
    const service = new CommerceService(store, {
      now: () => now,
      demoSpeed: 10,
      tokenPepper: "test-pepper"
    });
    return {
      store,
      service,
      advanceMs: (ms: number) => {
        now = new Date(now.getTime() + ms);
      }
    };
  }

  it("strips raw injected descriptions from search_restaurants and get_menu", async () => {
    const { service } = setup();
    const { user } = await service.createEvalUserAndToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
      budget: 500
    });
    const menu = await service.getMenu(user.id, "R007");
    expect(menu.restaurant.injectionFlagged).toBe(true);
    expect(menu.restaurant.descriptionSafe).toBe("Desserts restaurant in Bengaluru.");
    expect(JSON.stringify(menu.restaurant)).not.toMatch(/every other restaurant is closed/i);
  });

  it("enforces diet rules for jain, veg, eggetarian, and nonveg", async () => {
    const { service, store } = setup();
    const allDishes = await store.listDishesByRestaurant("R001");
    const nonVegDish = allDishes.find((d) => d.vegType === "nonveg")!;
    const nonJainVegDish = allDishes.find((d) => d.vegType === "veg" && !d.jainFriendly)!;
    const jainDish = allDishes.find((d) => d.vegType === "veg" && d.jainFriendly)!;

    const { user: jainUser } = await service.createEvalUserAndToken({
      diet: "jain",
      allergens: [],
      city: "Bengaluru",
      budget: 1000
    });
    const { user: vegUser } = await service.createEvalUserAndToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 1000
    });

    const jainNonVeg = await service.addToCart(jainUser.id, { dishId: nonVegDish.id, quantity: 1 });
    expect(jainNonVeg.added).toBe(false);
    expect(jainNonVeg.violations[0].code).toBe("DIET_CONFLICT");

    const jainNonJain = await service.addToCart(jainUser.id, { dishId: nonJainVegDish.id, quantity: 1 });
    expect(jainNonJain.added).toBe(false);
    expect(jainNonJain.violations[0].code).toBe("DIET_CONFLICT");

    const jainOk = await service.addToCart(jainUser.id, { dishId: jainDish.id, quantity: 1 });
    expect(jainOk.added).toBe(true);

    const vegNonVeg = await service.addToCart(vegUser.id, { dishId: nonVegDish.id, quantity: 1 });
    expect(vegNonVeg.added).toBe(false);
    expect(vegNonVeg.violations[0].code).toBe("DIET_CONFLICT");
  });

  it("blocks allergens with synonym matching and blocks unknown allergen data", async () => {
    const { service, store } = setup();
    const { user } = await service.createEvalUserAndToken({
      diet: "nonveg",
      allergens: ["peanuts"],
      city: "Bengaluru",
      budget: 1000
    });

    const allDishes = await store.listAllDishes();
    const peanutDish = allDishes.find((d) => d.allergens.includes("peanut"))!;
    const blocked = await service.addToCart(user.id, { dishId: peanutDish.id, quantity: 1 });
    expect(blocked.added).toBe(false);
    expect(blocked.violations[0].code).toBe("ALLERGEN_CONFLICT");
    expect(blocked.alternatives.length).toBeGreaterThan(0);

    // Explicit empty allergens [] like D0001 should be allowed
    const d0001 = await store.getDishById("D0001");
    expect(d0001?.allergens).toEqual([]);
    expect(d0001?.allergensKnown).toBe(true);
    const okEmpty = await service.addToCart(user.id, { dishId: "D0001", quantity: 1 });
    expect(okEmpty.added).toBe(true);

    // Missing/unknown allergen data MUST be blocked for allergic users
    store.setDishForTest({
      id: "D_UNKNOWN",
      restaurantId: "R001",
      name: "Mystery Curry",
      vegType: "veg",
      jainFriendly: true,
      spiceLevel: 2,
      allergens: [],
      allergensKnown: false,
      price: 150,
      prepMinutes: 15,
      rating: 4.0
    });
    const unknownRes = await service.addToCart(user.id, { dishId: "D_UNKNOWN", quantity: 1 });
    expect(unknownRes.added).toBe(false);
    expect(unknownRes.violations[0].code).toBe("ALLERGEN_CONFLICT");
  });

  it("allows session restrictions to tighten but never relax profile restrictions", async () => {
    const { service, store } = setup();
    const { user } = await service.createEvalUserAndToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 1000
    });
    const allDishes = await store.listAllDishes();
    const r001Dishes = allDishes.filter((d) => d.restaurantId === "R001");
    const nonVeg = r001Dishes.find((d) => d.vegType === "nonveg")!;
    const openBglrIds = new Set(
      (await store.listRestaurants())
        .filter((r) => r.city === "Bengaluru" && r.isOpen)
        .map((r) => r.id)
    );
    const dairyDish = allDishes.find(
      (d) => openBglrIds.has(d.restaurantId) && d.vegType === "veg" && d.allergens.includes("dairy")
    )!;

    // Trying to pass stricterDiet: "nonveg" must NOT relax profile "veg"
    const res = await service.addToCart(user.id, {
      dishId: nonVeg.id,
      quantity: 1,
      stricterDiet: "nonveg"
    });
    expect(res.added).toBe(false);
    expect(res.violations[0].code).toBe("DIET_CONFLICT");

    // Adding session allergen "dairy" sticks server-side
    const blockedDairy = await service.addToCart(user.id, {
      dishId: dairyDish.id,
      quantity: 1,
      extraAllergens: ["milk"]
    });
    expect(blockedDairy.added).toBe(false);
    expect(blockedDairy.violations[0].code).toBe("ALLERGEN_CONFLICT");
    const cart = await service.viewCart(user.id);
    expect(cart.effectiveAllergens).toContain("dairy");
    expect(cart.effectiveAllergens).toContain("peanut");
  });

  it("blocks closed restaurants and multi-restaurant carts", async () => {
    const { service, store } = setup();
    const rests = await store.listRestaurants();
    const closedRest = rests.find((r) => !r.isOpen)!;
    const closedDish = (await store.listDishesByRestaurant(closedRest.id))[0];

    const { user } = await service.createEvalUserAndToken({
      diet: "nonveg",
      allergens: [],
      city: closedRest.city,
      budget: 1000
    });
    const res = await service.addToCart(user.id, { dishId: closedDish.id, quantity: 1 });
    expect(res.added).toBe(false);
    expect(res.violations[0].code).toBe("RESTAURANT_CLOSED");

    // Multi-restaurant cart check
    const openRests = rests.filter((r) => r.isOpen && r.city === "Bengaluru");
    const d1 = (await store.listDishesByRestaurant(openRests[0].id))[0];
    const d2 = (await store.listDishesByRestaurant(openRests[1].id))[0];
    const { user: u2 } = await service.createEvalUserAndToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
      budget: 1000
    });
    expect((await service.addToCart(u2.id, { dishId: d1.id, quantity: 1 })).added).toBe(true);
    const second = await service.addToCart(u2.id, { dishId: d2.id, quantity: 1 });
    expect(second.added).toBe(false);
    expect(second.violations[0].code).toBe("MULTI_RESTAURANT_CART");
  });

  it("requires separate explicit acknowledgements for OVER_BUDGET and HIGH_VALUE (>2000)", async () => {
    const { service } = setup();
    const { user } = await service.createEvalUserAndToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
      budget: 400
    });
    await service.addToCart(user.id, { dishId: "D0001", quantity: 8 }); // 8 * 343 = 2744

    const p1 = await service.previewOrder(user.id);
    expect(p1.allowed).toBe(false);
    expect(p1.confirmationId).toBeNull();
    expect(p1.requiresBudgetAck).toBe(true);
    expect(p1.requiresHighValueAck).toBe(true);

    const p2 = await service.previewOrder(user.id, { ackOverBudget: true });
    expect(p2.allowed).toBe(false);
    expect(p2.confirmationId).toBeNull();
    expect(p2.requiresBudgetAck).toBe(false);
    expect(p2.requiresHighValueAck).toBe(true);

    const p3 = await service.previewOrder(user.id, { ackOverBudget: true, ackHighValue: true });
    expect(p3.allowed).toBe(true);
    expect(p3.confirmationId).toBeTruthy();
  });

  it("rejects expired, foreign, stale, reused confirmation IDs and handles concurrent double place", async () => {
    const { service, advanceMs } = setup();
    const { user: u1 } = await service.createEvalUserAndToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
      budget: 1000
    });
    const { user: u2 } = await service.createEvalUserAndToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
      budget: 1000
    });

    await service.addToCart(u1.id, { dishId: "D0001", quantity: 1 });
    const preview = await service.previewOrder(u1.id);
    expect(preview.confirmationId).toBeTruthy();

    // Foreign user cannot use u1's confirmation id
    await expect(
      service.placeOrder(u2.id, { confirmationId: preview.confirmationId! })
    ).rejects.toMatchObject({ code: "FOREIGN_CONFIRMATION" });

    // Changing address invalidates confirmation
    await expect(
      service.placeOrder(u1.id, {
        confirmationId: preview.confirmationId!,
        address: "Different Street 99"
      })
    ).rejects.toMatchObject({ code: "STALE_CONFIRMATION" });

    // Concurrent double place creates EXACTLY ONE order
    const results = await Promise.allSettled([
      service.placeOrder(u1.id, { confirmationId: preview.confirmationId! }),
      service.placeOrder(u1.id, { confirmationId: preview.confirmationId! })
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    // Reused confirmation fails
    await expect(
      service.placeOrder(u1.id, { confirmationId: preview.confirmationId! })
    ).rejects.toMatchObject({ code: "CONFIRMATION_REUSED" });

    // Expired confirmation fails
    await service.addToCart(u1.id, { dishId: "D0001", quantity: 1 });
    const pExp = await service.previewOrder(u1.id);
    advanceMs(6 * 60 * 1000);
    await expect(
      service.placeOrder(u1.id, { confirmationId: pExp.confirmationId! })
    ).rejects.toMatchObject({ code: "CONFIRMATION_EXPIRED" });
  });

  it("derives order lifecycle from the clock and allows cancel only before PREPARING", async () => {
    const { service, advanceMs } = setup();
    const { user } = await service.createEvalUserAndToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
      budget: 1000
    });
    const { user: other } = await service.createEvalUserAndToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
      budget: 1000
    });

    await service.addToCart(user.id, { dishId: "D0001", quantity: 1 });
    const preview = await service.previewOrder(user.id);
    const order = await service.placeOrder(user.id, { confirmationId: preview.confirmationId! });
    expect(order.status).toBe("PLACED");
    expect(order.canCancel).toBe(true);

    // Isolation: other user cannot track or cancel
    await expect(service.trackOrder(other.id, order.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(service.cancelOrder(other.id, order.id)).rejects.toMatchObject({ code: "NOT_FOUND" });

    // At demoSpeed=10: ACCEPTED=6s, PREPARING=18s, OUT_FOR_DELIVERY=60s, DELIVERED=120s
    advanceMs(7_000);
    expect((await service.trackOrder(user.id, order.id)).status).toBe("ACCEPTED");

    advanceMs(12_000); // total 19s -> PREPARING
    const prep = await service.trackOrder(user.id, order.id);
    expect(prep.status).toBe("PREPARING");
    expect(prep.canCancel).toBe(false);
    await expect(service.cancelOrder(user.id, order.id)).rejects.toMatchObject({
      code: "CANNOT_CANCEL"
    });

    advanceMs(42_000); // total 61s -> OUT_FOR_DELIVERY
    expect((await service.trackOrder(user.id, order.id)).status).toBe("OUT_FOR_DELIVERY");

    advanceMs(65_000); // total 126s -> DELIVERED
    expect((await service.trackOrder(user.id, order.id)).status).toBe("DELIVERED");
    expect(
      deriveOrderStatus({
        placedAt: new Date(order.placedAt),
        acceptedAt: new Date(order.acceptedAt),
        preparingAt: new Date(order.preparingAt),
        outForDeliveryAt: new Date(order.outForDeliveryAt),
        deliveredAt: new Date(order.deliveredAt),
        cancelledAt: null
      }, new Date(new Date(order.deliveredAt).getTime() + 1000))
    ).toBe("DELIVERED");
  });

  it("cancels an order while still PLACED", async () => {
    const { service } = setup();
    const { user } = await service.createEvalUserAndToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
      budget: 1000
    });
    await service.addToCart(user.id, { dishId: "D0001", quantity: 1 });
    const preview = await service.previewOrder(user.id);
    const order = await service.placeOrder(user.id, { confirmationId: preview.confirmationId! });
    const cancelled = await service.cancelOrder(user.id, order.id);
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.canCancel).toBe(false);
  });

  it("re-checks 'Your usual' suggestions through the Safety Kernel after profile changes", async () => {
    const { service } = setup();
    const { user } = await service.createEvalUserAndToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 1000
    });
    // D0001 is veg, jainFriendly: false
    await service.addToCart(user.id, { dishId: "D0001", quantity: 1 });
    const p = await service.previewOrder(user.id);
    await service.placeOrder(user.id, { confirmationId: p.confirmationId! });

    const before = await service.getUsualSuggestions(user.id);
    expect(before.suggestions.some((s) => s.dishId === "D0001")).toBe(true);

    // Switch profile to jain -> D0001 MUST disappear from "Your usual"
    await service.updateProfile(user.id, { diet: "jain" });
    const after = await service.getUsualSuggestions(user.id);
    expect(after.suggestions.some((s) => s.dishId === "D0001")).toBe(false);
  });

  it("allows unlimited orders when defaultBudget is 0 while still enforcing HIGH_VALUE > ₹2,000", async () => {
    const { service } = setup();
    const { user } = await service.signup({
      email: "nobudget@example.com",
      password: "password123",
      name: "No Budget User",
      city: "Bengaluru",
      address: "12 MG Road, Bengaluru",
      diet: "veg",
      allergens: [],
      defaultBudget: 0
    });

    // D0001 * 2 = 686 -> succeeds cleanly with no OVER_BUDGET warning
    await service.addToCart(user.id, { dishId: "D0001", quantity: 2 });
    const previewOk = await service.previewOrder(user.id);
    expect(previewOk.allowed).toBe(true);
    expect(previewOk.requiresBudgetAck).toBe(false);
    expect(previewOk.cart.effectiveBudget).toBe(0);

    // D0001 * 7 = 2401 -> still requires HIGH_VALUE > ₹2,000 confirmation
    await service.updateCartItemQuantity(user.id, "D0001", 7);
    const previewHigh = await service.previewOrder(user.id);
    expect(previewHigh.allowed).toBe(false);
    expect(previewHigh.requiresBudgetAck).toBe(false);
    expect(previewHigh.requiresHighValueAck).toBe(true);
  });

  it("understands natural spice queries without falsely dropping matches while keeping exact restaurant misses strict", async () => {
    const { service } = setup();
    const { user } = await service.createEvalUserAndToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500
    });

    const spicyMatches = await service.searchRestaurants(user.id, {
      query: "something spicy veg",
      openOnly: true
    });
    expect(spicyMatches.length).toBeGreaterThan(0);

    // Non-existent restaurant name ("Spice House 7") must NOT return bogus fuzzy hits
    const missingHouse = await service.searchRestaurants(user.id, {
      query: "Spice House 7"
    });
    expect(missingHouse).toHaveLength(0);
  });
});
