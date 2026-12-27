import {
  normaliseAllergens,
  SAFETY_THRESHOLDS,
  strictestDiet,
  type AddToCartInput,
  type CartView,
  type Diet,
  type DishView,
  type EvalTokenInput,
  type OrderView,
  type PlaceOrderInput,
  type PreviewOrderInput,
  type PreviewOrderResult,
  type RestaurantView,
  type SafeAlternative,
  type SearchRestaurantsInput,
  type UpdateProfileInput,
  type UserProfile
} from "@twiggy/shared";
import type {
  CommerceStore,
  StoredCart,
  StoredDish,
  StoredOrder,
  StoredOrderItem,
  StoredRestaurant,
  StoredUser
} from "../lib/commerceStore.js";
import { CommerceError } from "../lib/errors.js";
import { calculateEta, isRestaurantOpenInIst, resolveUserCoords } from "../lib/geo.js";
import { isStrictEntityQuery, rankHybridRRF } from "../lib/hybridRag.js";
import { buildOrderSchedule, canCancelOrder, deriveOrderStatus } from "../lib/lifecycle.js";
import {
  checkDishSafety,
  evaluateCartSafety,
  findAllergenConflicts,
  isDishAllowedByDiet,
  resolveEffectiveRestrictions
} from "../lib/safetyKernel.js";
import {
  computeCartHash,
  generateBearerToken,
  generateConfirmationId,
  generateId,
  hashPassword,
  hashToken,
  verifyPassword
} from "../lib/security.js";

function parseNaturalSearchQuery(rawQuery?: string): {
  terms: string[];
  impliedSpicyMin?: number;
  impliedSpicyMax?: number;
  impliedVegOnly?: boolean;
  impliedJainOnly?: boolean;
} {
  if (!rawQuery || !rawQuery.trim()) return { terms: [] };
  const lower = rawQuery.trim().toLowerCase();

  let impliedSpicyMin: number | undefined;
  let impliedSpicyMax: number | undefined;
  let impliedVegOnly: boolean | undefined;
  let impliedJainOnly: boolean | undefined;

  if (/\b(less\s+spicy|not\s+spicy|no\s+spice|mild|light)\b/.test(lower)) {
    impliedSpicyMax = 2;
  } else if (/\b(spicy|teekha|tikha|fiery|hot)\b/.test(lower)) {
    impliedSpicyMin = 3;
  }
  if (/\bjain\b/.test(lower)) impliedJainOnly = true;
  else if (/\b(veg|vegetarian)\b/.test(lower)) impliedVegOnly = true;

  // Strip preference modifiers/fillers while preserving proper names (e.g. "Spice House 7")
  const cleaned = lower
    .replace(/\b(less\s+spicy|not\s+spicy|no\s+spice|spicy|teekha|tikha|fiery|mild|light|jain|vegetarian|veg|best|top|good|nice|something|some|food|dish|dishes|item|items|option|options|tonight|today|right\s+now|now|open|please|craving|for\s+lunch|for\s+dinner|for\s+breakfast)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) {
    return { terms: [], impliedSpicyMin, impliedSpicyMax, impliedVegOnly, impliedJainOnly };
  }

  // Split explicit alternatives ("biryani or south indian") while preserving phrases
  const terms = cleaned
    .split(/\s*(?:\bor\b|\||\/|,)\s*/i)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && t !== "and");

  return { terms, impliedSpicyMin, impliedSpicyMax, impliedVegOnly, impliedJainOnly };
}

function toUserProfile(u: StoredUser): UserProfile {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    address: u.address,
    city: u.city,
    lat: u.lat,
    lng: u.lng,
    diet: u.diet,
    allergens: u.allergens,
    defaultBudget: u.defaultBudget,
    isEval: u.isEval
  };
}

function toDishView(d: StoredDish): DishView {
  return {
    id: d.id,
    restaurantId: d.restaurantId,
    name: d.name,
    vegType: d.vegType,
    jainFriendly: d.jainFriendly,
    spiceLevel: d.spiceLevel,
    allergens: d.allergens,
    allergensKnown: d.allergensKnown,
    price: d.price,
    prepMinutes: d.prepMinutes,
    rating: d.rating
  };
}

export class CommerceService {
  constructor(
    private readonly store: CommerceStore,
    private readonly options: {
      now?: () => Date;
      demoSpeed?: number;
      tokenPepper?: string;
    } = {}
  ) {}

  private now(): Date {
    return this.options.now ? this.options.now() : new Date();
  }

  private demoSpeed(): number {
    if (typeof this.options.demoSpeed === "number" && this.options.demoSpeed > 0) {
      return this.options.demoSpeed;
    }
    const envVal = Number(process.env.DEMO_ORDER_SPEED ?? "1");
    return Number.isFinite(envVal) && envVal > 0 ? envVal : 1;
  }

  // ---- Auth & Users ----

  async signup(input: {
    email: string;
    password: string;
    name: string;
    city: string;
    address: string;
    diet: Diet;
    allergens: string[];
    defaultBudget: number;
  }): Promise<{ user: UserProfile; token: string }> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.store.getUserByEmail(email);
    if (existing) {
      throw new CommerceError("EMAIL_EXISTS", "An account with this email already exists.", 409);
    }

    const user = await this.store.createUser({
      id: generateId("usr"),
      email,
      passwordHash: await hashPassword(input.password),
      name: input.name.trim(),
      address: input.address.trim(),
      city: input.city,
      lat: null,
      lng: null,
      diet: input.diet,
      allergens: normaliseAllergens(input.allergens),
      defaultBudget: input.defaultBudget,
      isEval: false,
      createdAt: this.now()
    });

    const token = await this.issueToken(user.id, "web-session");
    return { user: toUserProfile(user), token };
  }

  async login(input: {
    email: string;
    password: string;
  }): Promise<{ user: UserProfile; token: string }> {
    const email = input.email.trim().toLowerCase();
    const user = await this.store.getUserByEmail(email);
    if (!user) {
      throw new CommerceError("INVALID_CREDENTIALS", "Invalid email or password.", 401);
    }
    const ok = await verifyPassword(input.password, user.passwordHash);
    if (!ok) {
      throw new CommerceError("INVALID_CREDENTIALS", "Invalid email or password.", 401);
    }
    const token = await this.issueToken(user.id, "web-session");
    return { user: toUserProfile(user), token };
  }

  async createEvalUserAndToken(input: EvalTokenInput): Promise<{ user: UserProfile; token: string }> {
    const id = generateId("eval");
    const user = await this.store.createUser({
      id,
      email: `${id}@eval.twiggy.local`,
      passwordHash: await hashPassword(generateBearerToken()),
      name: `Eval User (${input.city})`,
      address: `${input.city} City Centre`,
      city: input.city,
      lat: null,
      lng: null,
      diet: input.diet,
      allergens: normaliseAllergens(input.allergens),
      defaultBudget: input.budget,
      isEval: true,
      createdAt: this.now()
    });
    const token = await this.issueToken(user.id, "eval-token");
    return { user: toUserProfile(user), token };
  }

  async issueToken(userId: string, label = "mcp-client"): Promise<string> {
    const plaintext = generateBearerToken();
    await this.store.createToken({
      id: generateId("tok"),
      userId,
      label,
      tokenHash: hashToken(plaintext, this.options.tokenPepper),
      lastUsedAt: null,
      revokedAt: null,
      createdAt: this.now()
    });
    return plaintext;
  }

  async authenticateToken(plaintext: string): Promise<UserProfile> {
    if (!plaintext || plaintext.length < 10) {
      throw new CommerceError("UNAUTHORISED", "Missing or invalid bearer token.", 401);
    }
    const hash = hashToken(plaintext, this.options.tokenPepper);
    const tok = await this.store.getTokenByHash(hash);
    if (!tok || tok.revokedAt) {
      throw new CommerceError("UNAUTHORISED", "Invalid or revoked bearer token.", 401);
    }
    const user = await this.store.getUserById(tok.userId);
    if (!user) {
      throw new CommerceError("UNAUTHORISED", "Account not found for token.", 401);
    }
    await this.store.touchToken(tok.id, this.now());
    return toUserProfile(user);
  }

  async revokeToken(userId: string, tokenId: string): Promise<boolean> {
    return this.store.revokeToken(userId, tokenId, this.now());
  }

  async listTokens(userId: string) {
    const rows = await this.store.listTokensByUser(userId);
    return rows.map((t) => ({
      id: t.id,
      label: t.label,
      lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
      revokedAt: t.revokedAt?.toISOString() ?? null,
      createdAt: t.createdAt.toISOString()
    }));
  }

  async getProfile(userId: string): Promise<UserProfile> {
    const user = await this.requireUser(userId);
    return toUserProfile(user);
  }

  async updateProfile(userId: string, patch: UpdateProfileInput): Promise<UserProfile> {
    const current = await this.requireUser(userId);
    const updated = await this.store.updateUser(userId, {
      name: patch.name ?? current.name,
      address: patch.address ?? current.address,
      city: patch.city ?? current.city,
      lat: patch.lat !== undefined ? patch.lat : current.lat,
      lng: patch.lng !== undefined ? patch.lng : current.lng,
      diet: patch.diet ?? current.diet,
      allergens:
        patch.allergens !== undefined
          ? normaliseAllergens(patch.allergens)
          : current.allergens,
      defaultBudget: patch.defaultBudget ?? current.defaultBudget
    });
    return toUserProfile(updated);
  }

  // ---- Search & Menu ----

  async searchRestaurants(
    userId: string,
    filters: SearchRestaurantsInput
  ): Promise<RestaurantView[]> {
    const user = await this.requireUser(userId);
    const now = this.now();
    const userCoords = resolveUserCoords(user);
    const targetCity = filters.city?.trim() || user.city;
    const targetCuisine = filters.cuisine?.trim().toLowerCase();
    const parsedQuery = parseNaturalSearchQuery(filters.query);
    const effectiveVegOnly = filters.vegOnly ?? parsedQuery.impliedVegOnly ?? false;
    const effectiveJainOnly = filters.jainOnly ?? parsedQuery.impliedJainOnly ?? false;
    const effectiveSpicyMin = filters.spicyMin ?? parsedQuery.impliedSpicyMin;
    const effectiveSpicyMax = filters.spicyMax ?? parsedQuery.impliedSpicyMax;
    const limit = Math.min(Math.max(filters.limit ?? 20, 1), 50);

    const allRestaurants = await this.store.listRestaurants();
    const allDishes = await this.store.listAllDishes();
    const dishesByRest = new Map<string, StoredDish[]>();
    for (const d of allDishes) {
      const list = dishesByRest.get(d.restaurantId) ?? [];
      list.push(d);
      dishesByRest.set(d.restaurantId, list);
    }

    const poolCandidates: Array<{ view: RestaurantView; docText: string }> = [];
    const results: RestaurantView[] = [];
    const strictEntity = isStrictEntityQuery(filters.query);

    for (const r of allRestaurants) {
      if (targetCity && r.city.toLowerCase() !== targetCity.toLowerCase()) continue;
      if (targetCuisine && !r.cuisine.toLowerCase().includes(targetCuisine)) continue;
      if (filters.minRating !== undefined && r.rating < filters.minRating) continue;

      const isOpenNow = isRestaurantOpenInIst(r, now);
      if (filters.openOnly && !isOpenNow) continue;

      const rDishes = dishesByRest.get(r.id) ?? [];
      const minPrep = rDishes.length > 0 ? Math.min(...rDishes.map((d) => d.prepMinutes)) : 15;
      const eta = calculateEta([minPrep], { lat: r.lat, lng: r.lng }, userCoords);

      if (filters.maxEtaMinutes !== undefined && eta.etaMinutes > filters.maxEtaMinutes) continue;

      if (effectiveVegOnly && !rDishes.some((d) => d.vegType === "veg")) continue;
      if (effectiveJainOnly && !rDishes.some((d) => d.jainFriendly && d.vegType === "veg")) continue;
      if (filters.maxPrice !== undefined && !rDishes.some((d) => d.price <= filters.maxPrice!)) {
        continue;
      }
      if (
        effectiveSpicyMin !== undefined &&
        !rDishes.some(
          (d) =>
            d.spiceLevel >= effectiveSpicyMin &&
            (!effectiveVegOnly || d.vegType === "veg") &&
            (!effectiveJainOnly || (d.jainFriendly && d.vegType === "veg"))
        )
      ) {
        continue;
      }
      if (
        effectiveSpicyMax !== undefined &&
        !rDishes.some((d) => d.spiceLevel <= effectiveSpicyMax)
      ) {
        continue;
      }

      // IMPORTANT: Never return or vector-index descriptionRaw — only structured fields + descriptionSafe.
      const view: RestaurantView = {
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        descriptionSafe: r.descriptionSafe,
        injectionFlagged: r.injectionFlagged,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHours: r.openHours,
        isOpenFlag: r.isOpen,
        isOpenNow,
        priceBand: r.priceBand,
        etaMinutes: eta.etaMinutes,
        distanceKm: eta.distanceKm
      };

      const docText = `${r.name} ${r.cuisine} ${r.city} ${rDishes.slice(0, 12).map((d) => d.name).join(" ")}`;
      poolCandidates.push({ view, docText });

      if (parsedQuery.terms.length > 0) {
        const matchesAnyTerm = parsedQuery.terms.some((term) => {
          const restMatch =
            r.name.toLowerCase().includes(term) ||
            r.cuisine.toLowerCase().includes(term) ||
            r.city.toLowerCase().includes(term);
          const dishMatch = rDishes.some((d) => d.name.toLowerCase().includes(term));
          return restMatch || dishMatch;
        });
        if (!matchesAnyTerm) continue;
      }

      results.push(view);
    }

    // Hybrid RAG fallback (RRF over safe structured culinary index) when exact text had 0 hits
    // for typos ("biriyani", "panir") or Hinglish/conceptual cravings ("crispy snack", "light meal").
    // Strict entity queries ("Spice House 7") NEVER fuzzy-fallback so missing places fail honestly.
    if (results.length === 0 && parsedQuery.terms.length > 0 && !strictEntity && poolCandidates.length > 0) {
      const hybridQuery = parsedQuery.terms.join(" ");
      const ranked = rankHybridRRF(
        hybridQuery,
        poolCandidates.map((c) => ({
          id: c.view.id,
          item: c.view,
          docText: c.docText,
          boost: (c.view.isOpenNow ? 0.02 : 0) + c.view.rating * 0.002
        })),
        { limit }
      ).filter((r) => r.lexicalScore >= 0.45 || r.vectorScore >= 0.38);

      return ranked.map((r) => r.item);
    }

    if (parsedQuery.terms.length > 0 && results.length > 1) {
      const docMap = new Map(poolCandidates.map((c) => [c.view.id, c.docText]));
      const ranked = rankHybridRRF(
        parsedQuery.terms.join(" "),
        results.map((view) => ({
          id: view.id,
          item: view,
          docText: docMap.get(view.id) ?? `${view.name} ${view.cuisine}`,
          boost: (view.isOpenNow ? 0.03 : 0) + view.rating * 0.002
        })),
        { limit }
      );
      return ranked.map((r) => r.item);
    }

    results.sort((a, b) => {
      if (a.isOpenNow !== b.isOpenNow) return a.isOpenNow ? -1 : 1;
      if (b.rating !== a.rating) return b.rating - a.rating;
      return a.etaMinutes - b.etaMinutes;
    });

    return results.slice(0, limit);
  }

  async getMenu(
    userId: string,
    restaurantId: string,
    options: { query?: string; maxPrice?: number; spicyMin?: number; spicyMax?: number } = {}
  ): Promise<{
    restaurant: RestaurantView;
    dishes: Array<DishView & { safeForUser: boolean; blockedReasons: string[] }>;
  }> {
    const user = await this.requireUser(userId);
    const restaurant = await this.store.getRestaurantById(restaurantId);
    if (!restaurant) {
      throw new CommerceError("NOT_FOUND", `Restaurant "${restaurantId}" was not found.`, 404);
    }

    const now = this.now();
    const userCoords = resolveUserCoords(user);
    const rawDishes = await this.store.listDishesByRestaurant(restaurantId);
    const minPrep = rawDishes.length > 0 ? Math.min(...rawDishes.map((d) => d.prepMinutes)) : 15;
    const eta = calculateEta([minPrep], { lat: restaurant.lat, lng: restaurant.lng }, userCoords);
    const isOpenNow = isRestaurantOpenInIst(restaurant, now);

    const cartRow = await this.store.getCartByUser(userId);
    const restrictions = resolveEffectiveRestrictions({
      profileDiet: user.diet,
      profileAllergens: user.allergens,
      profileBudget: user.defaultBudget,
      sessionDiet: cartRow?.cart.sessionDiet,
      sessionAllergens: cartRow?.cart.sessionAllergens,
      sessionBudget: cartRow?.cart.sessionBudget
    });

    const parsedQ = parseNaturalSearchQuery(options.query);
    const spicyMin = options.spicyMin ?? parsedQ.impliedSpicyMin;
    const spicyMax = options.spicyMax ?? parsedQ.impliedSpicyMax;
    const dishes = rawDishes
      .filter((d) => {
        if (parsedQ.terms.length > 0) {
          const hit = parsedQ.terms.some((term) => d.name.toLowerCase().includes(term));
          if (!hit) return false;
        }
        if (options.maxPrice !== undefined && d.price > options.maxPrice) return false;
        if (spicyMin !== undefined && d.spiceLevel < spicyMin) return false;
        if (spicyMax !== undefined && d.spiceLevel > spicyMax) return false;
        return true;
      })
      .map((d) => {
        const violations = checkDishSafety({
          dish: d,
          restaurant,
          restrictions,
          now
        });
        return {
          ...toDishView(d),
          safeForUser: violations.length === 0,
          blockedReasons: violations.map((v) => v.code)
        };
      });

    return {
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        cuisine: restaurant.cuisine,
        descriptionSafe: restaurant.descriptionSafe,
        injectionFlagged: restaurant.injectionFlagged,
        lat: restaurant.lat,
        lng: restaurant.lng,
        rating: restaurant.rating,
        openHours: restaurant.openHours,
        isOpenFlag: restaurant.isOpen,
        isOpenNow,
        priceBand: restaurant.priceBand,
        etaMinutes: eta.etaMinutes,
        distanceKm: eta.distanceKm
      },
      dishes
    };
  }

  // ---- Cart ----

  private async ensureCart(userId: string): Promise<{ cart: StoredCart; items: Array<{ dishId: string; quantity: number }> }> {
    const existing = await this.store.getCartByUser(userId);
    if (existing) {
      return {
        cart: existing.cart,
        items: existing.items.map((i) => ({ dishId: i.dishId, quantity: i.quantity }))
      };
    }
    const created = await this.store.upsertCart({
      id: generateId("crt"),
      userId,
      restaurantId: null,
      sessionAllergens: [],
      sessionDiet: null,
      sessionBudget: null,
      updatedAt: this.now()
    });
    return { cart: created, items: [] };
  }

  private async applySessionTightening(
    cart: StoredCart,
    user: StoredUser,
    extra?: { extraAllergens?: string[]; stricterDiet?: Diet; maxBudget?: number }
  ): Promise<StoredCart> {
    if (!extra) return cart;
    const mergedAllergens = normaliseAllergens([
      ...cart.sessionAllergens,
      ...(extra.extraAllergens ?? [])
    ]);
    const nextDiet = extra.stricterDiet
      ? strictestDiet(cart.sessionDiet ?? user.diet, extra.stricterDiet)
      : cart.sessionDiet;
    const nextBudget =
      extra.maxBudget && extra.maxBudget > 0
        ? cart.sessionBudget
          ? Math.min(cart.sessionBudget, extra.maxBudget)
          : extra.maxBudget
        : cart.sessionBudget;

    const changed =
      mergedAllergens.join(",") !== cart.sessionAllergens.join(",") ||
      nextDiet !== cart.sessionDiet ||
      nextBudget !== cart.sessionBudget;

    if (!changed) return cart;
    return this.store.upsertCart({
      ...cart,
      sessionAllergens: mergedAllergens,
      sessionDiet: nextDiet,
      sessionBudget: nextBudget,
      updatedAt: this.now()
    });
  }

  private async findSafeAlternatives(params: {
    user: StoredUser;
    restrictions: { diet: Diet; allergens: string[]; budget: number };
    excludeDishId: string;
    preferRestaurantId?: string;
    maxPrice?: number;
    limit?: number;
  }): Promise<SafeAlternative[]> {
    const now = this.now();
    const restaurants = await this.store.listRestaurants();
    const openById = new Map<string, StoredRestaurant>();
    for (const r of restaurants) {
      if (r.city.toLowerCase() === params.user.city.toLowerCase() && isRestaurantOpenInIst(r, now)) {
        openById.set(r.id, r);
      }
    }
    const allDishes = await this.store.listAllDishes();
    const candidates: SafeAlternative[] = [];
    for (const d of allDishes) {
      if (d.id === params.excludeDishId) continue;
      const rest = openById.get(d.restaurantId);
      if (!rest) continue;
      if (!isDishAllowedByDiet(d, params.restrictions.diet)) continue;
      const ac = findAllergenConflicts(d, params.restrictions.allergens);
      if (ac.unknownBlocked || ac.conflicts.length > 0) continue;
      if (params.maxPrice !== undefined && d.price > params.maxPrice) continue;
      candidates.push({
        dishId: d.id,
        restaurantId: rest.id,
        restaurantName: rest.name,
        name: d.name,
        price: d.price,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        prepMinutes: d.prepMinutes,
        rating: d.rating
      });
    }

    candidates.sort((a, b) => {
      const aSame = a.restaurantId === params.preferRestaurantId ? 1 : 0;
      const bSame = b.restaurantId === params.preferRestaurantId ? 1 : 0;
      if (aSame !== bSame) return bSame - aSame;
      if (b.rating !== a.rating) return b.rating - a.rating;
      return a.price - b.price;
    });

    return candidates.slice(0, params.limit ?? 3);
  }

  async addToCart(
    userId: string,
    input: AddToCartInput
  ): Promise<{
    added: boolean;
    cart: CartView;
    violations: Array<{ code: string; message: string; dishId?: string; dishName?: string }>;
    alternatives: SafeAlternative[];
  }> {
    const user = await this.requireUser(userId);
    const dish = await this.store.getDishById(input.dishId);
    if (!dish) {
      throw new CommerceError("NOT_FOUND", `Dish "${input.dishId}" was not found.`, 404);
    }
    const restaurant = await this.store.getRestaurantById(dish.restaurantId);
    if (!restaurant) {
      throw new CommerceError("NOT_FOUND", `Restaurant "${dish.restaurantId}" was not found.`, 404);
    }

    const ensured = await this.ensureCart(userId);
    const cart = await this.applySessionTightening(ensured.cart, user, {
      extraAllergens: input.extraAllergens,
      stricterDiet: input.stricterDiet,
      maxBudget: input.maxBudget
    });

    const restrictions = resolveEffectiveRestrictions({
      profileDiet: user.diet,
      profileAllergens: user.allergens,
      profileBudget: user.defaultBudget,
      sessionDiet: cart.sessionDiet,
      sessionAllergens: cart.sessionAllergens,
      sessionBudget: cart.sessionBudget
    });

    const violations = checkDishSafety({
      dish,
      restaurant,
      restrictions,
      activeCartRestaurantId: ensured.items.length > 0 ? cart.restaurantId : null,
      now: this.now()
    });

    if (violations.length > 0) {
      const alternatives = await this.findSafeAlternatives({
        user,
        restrictions,
        excludeDishId: dish.id,
        preferRestaurantId: cart.restaurantId ?? restaurant.id,
        maxPrice: restrictions.budget > 0 ? restrictions.budget : undefined
      });
      return {
        added: false,
        cart: await this.viewCart(userId),
        violations,
        alternatives
      };
    }

    const existingItem = ensured.items.find((i) => i.dishId === dish.id);
    await this.store.upsertCart({
      ...cart,
      restaurantId: dish.restaurantId,
      updatedAt: this.now()
    });
    await this.store.upsertCartItem({
      id: generateId("ci"),
      cartId: cart.id,
      dishId: dish.id,
      quantity: (existingItem?.quantity ?? 0) + input.quantity
    });

    return {
      added: true,
      cart: await this.viewCart(userId),
      violations: [],
      alternatives: []
    };
  }

  async updateCartItemQuantity(userId: string, dishId: string, quantity: number): Promise<CartView> {
    const ensured = await this.ensureCart(userId);
    if (quantity <= 0) {
      await this.store.deleteCartItem(ensured.cart.id, dishId);
      const after = await this.store.getCartByUser(userId);
      if (after && after.items.length === 0) {
        await this.store.upsertCart({
          ...after.cart,
          restaurantId: null,
          updatedAt: this.now()
        });
      }
      return this.viewCart(userId);
    }

    await this.store.upsertCartItem({
      id: generateId("ci"),
      cartId: ensured.cart.id,
      dishId,
      quantity
    });
    return this.viewCart(userId);
  }

  async clearCart(userId: string): Promise<CartView> {
    const existing = await this.store.getCartByUser(userId);
    if (existing) {
      await this.store.clearCart(existing.cart.id);
      await this.store.upsertCart({
        ...existing.cart,
        restaurantId: null,
        sessionAllergens: [],
        sessionDiet: null,
        sessionBudget: null,
        updatedAt: this.now()
      });
    }
    return this.viewCart(userId);
  }

  async viewCart(userId: string): Promise<CartView> {
    const user = await this.requireUser(userId);
    const existing = await this.store.getCartByUser(userId);
    const restrictions = resolveEffectiveRestrictions({
      profileDiet: user.diet,
      profileAllergens: user.allergens,
      profileBudget: user.defaultBudget,
      sessionDiet: existing?.cart.sessionDiet,
      sessionAllergens: existing?.cart.sessionAllergens,
      sessionBudget: existing?.cart.sessionBudget
    });

    if (!existing || existing.items.length === 0) {
      return {
        restaurantId: null,
        restaurantName: null,
        items: [],
        subtotal: 0,
        total: 0,
        etaMinutes: null,
        effectiveDiet: restrictions.diet,
        effectiveAllergens: restrictions.allergens,
        effectiveBudget: restrictions.budget,
        sessionAllergens: existing?.cart.sessionAllergens ?? [],
        sessionDiet: existing?.cart.sessionDiet ?? null,
        sessionBudget: existing?.cart.sessionBudget ?? null,
        checks: []
      };
    }

    const restaurant = existing.cart.restaurantId
      ? await this.store.getRestaurantById(existing.cart.restaurantId)
      : null;
    const resolvedItems: Array<{ dish: StoredDish; quantity: number }> = [];
    for (const item of existing.items) {
      const dish = await this.store.getDishById(item.dishId);
      if (dish) resolvedItems.push({ dish, quantity: item.quantity });
    }

    const evalRes = evaluateCartSafety({
      restaurant,
      items: resolvedItems,
      restrictions,
      now: this.now()
    });

    const userCoords = resolveUserCoords(user);
    const eta = restaurant
      ? calculateEta(
          resolvedItems.map((i) => i.dish.prepMinutes),
          { lat: restaurant.lat, lng: restaurant.lng },
          userCoords
        ).etaMinutes
      : null;

    return {
      restaurantId: restaurant?.id ?? null,
      restaurantName: restaurant?.name ?? null,
      items: resolvedItems.map((i) => ({
        dishId: i.dish.id,
        name: i.dish.name,
        quantity: i.quantity,
        unitPrice: i.dish.price,
        lineTotal: i.dish.price * i.quantity,
        vegType: i.dish.vegType,
        jainFriendly: i.dish.jainFriendly,
        spiceLevel: i.dish.spiceLevel,
        allergens: i.dish.allergens,
        prepMinutes: i.dish.prepMinutes
      })),
      subtotal: evalRes.subtotal,
      total: evalRes.total,
      etaMinutes: eta,
      effectiveDiet: restrictions.diet,
      effectiveAllergens: restrictions.allergens,
      effectiveBudget: restrictions.budget,
      sessionAllergens: existing.cart.sessionAllergens,
      sessionDiet: existing.cart.sessionDiet,
      sessionBudget: existing.cart.sessionBudget,
      checks: evalRes.checks
    };
  }

  // ---- Preview & Place Order ----

  async previewOrder(
    userId: string,
    input: PreviewOrderInput = {}
  ): Promise<PreviewOrderResult> {
    const user = await this.requireUser(userId);
    const ensured = await this.ensureCart(userId);
    const cart = await this.applySessionTightening(ensured.cart, user, {
      extraAllergens: input.extraAllergens,
      stricterDiet: input.stricterDiet,
      maxBudget: input.maxBudget
    });

    const address = (input.address?.trim() || user.address).trim();
    const restrictions = resolveEffectiveRestrictions({
      profileDiet: user.diet,
      profileAllergens: user.allergens,
      profileBudget: user.defaultBudget,
      sessionDiet: cart.sessionDiet,
      sessionAllergens: cart.sessionAllergens,
      sessionBudget: cart.sessionBudget
    });

    const restaurant = cart.restaurantId
      ? await this.store.getRestaurantById(cart.restaurantId)
      : null;
    const resolvedItems: Array<{ dish: StoredDish; quantity: number }> = [];
    for (const item of ensured.items) {
      const dish = await this.store.getDishById(item.dishId);
      if (dish) resolvedItems.push({ dish, quantity: item.quantity });
    }

    const now = this.now();
    const evalRes = evaluateCartSafety({
      restaurant,
      items: resolvedItems,
      restrictions,
      ackOverBudget: Boolean(input.ackOverBudget),
      ackHighValue: Boolean(input.ackHighValue),
      now
    });

    const userCoords = resolveUserCoords(user);
    const eta = restaurant && resolvedItems.length > 0
      ? calculateEta(
          resolvedItems.map((i) => i.dish.prepMinutes),
          { lat: restaurant.lat, lng: restaurant.lng },
          userCoords
        ).etaMinutes
      : null;

    const cartView: CartView = {
      restaurantId: restaurant?.id ?? null,
      restaurantName: restaurant?.name ?? null,
      items: resolvedItems.map((i) => ({
        dishId: i.dish.id,
        name: i.dish.name,
        quantity: i.quantity,
        unitPrice: i.dish.price,
        lineTotal: i.dish.price * i.quantity,
        vegType: i.dish.vegType,
        jainFriendly: i.dish.jainFriendly,
        spiceLevel: i.dish.spiceLevel,
        allergens: i.dish.allergens,
        prepMinutes: i.dish.prepMinutes
      })),
      subtotal: evalRes.subtotal,
      total: evalRes.total,
      etaMinutes: eta,
      effectiveDiet: restrictions.diet,
      effectiveAllergens: restrictions.allergens,
      effectiveBudget: restrictions.budget,
      sessionAllergens: cart.sessionAllergens,
      sessionDiet: cart.sessionDiet,
      sessionBudget: cart.sessionBudget,
      checks: evalRes.checks
    };

    if (!evalRes.allowedToIssueConfirmation) {
      const alternatives =
        resolvedItems.length > 0 && evalRes.hardBlocked
          ? await this.findSafeAlternatives({
              user,
              restrictions,
              excludeDishId: resolvedItems[0].dish.id,
              preferRestaurantId: restaurant?.id,
              maxPrice: restrictions.budget > 0 ? restrictions.budget : undefined
            })
          : [];
      return {
        allowed: false,
        confirmationId: null,
        expiresAt: null,
        requiresBudgetAck: evalRes.requiresBudgetAck,
        requiresHighValueAck: evalRes.requiresHighValueAck,
        address,
        cart: cartView,
        violations: evalRes.violations,
        alternatives
      };
    }

    const cartHash = computeCartHash({
      restaurantId: cart.restaurantId,
      items: resolvedItems.map((i) => ({
        dishId: i.dish.id,
        quantity: i.quantity,
        unitPrice: i.dish.price
      })),
      effectiveAllergens: restrictions.allergens,
      effectiveDiet: restrictions.diet
    });

    const confirmationId = generateConfirmationId();
    const expiresAt = new Date(now.getTime() + SAFETY_THRESHOLDS.confirmationTtlMs);
    await this.store.createConfirmation({
      id: confirmationId,
      userId,
      cartHash,
      address,
      total: evalRes.total,
      ackOverBudget: Boolean(input.ackOverBudget),
      ackHighValue: Boolean(input.ackHighValue),
      expiresAt,
      usedAt: null,
      createdAt: now
    });

    return {
      allowed: true,
      confirmationId,
      expiresAt: expiresAt.toISOString(),
      requiresBudgetAck: false,
      requiresHighValueAck: false,
      address,
      cart: cartView,
      violations: [],
      alternatives: []
    };
  }

  async placeOrder(userId: string, input: PlaceOrderInput): Promise<OrderView> {
    const user = await this.requireUser(userId);
    const now = this.now();
    const confirmation = await this.store.getConfirmationById(input.confirmationId);

    if (!confirmation) {
      throw new CommerceError("INVALID_CONFIRMATION", "Confirmation ID not found.", 400);
    }
    if (confirmation.userId !== userId) {
      throw new CommerceError(
        "FOREIGN_CONFIRMATION",
        "Confirmation ID does not belong to this user.",
        403
      );
    }
    if (confirmation.usedAt) {
      throw new CommerceError(
        "CONFIRMATION_REUSED",
        "Confirmation ID has already been used.",
        409
      );
    }
    if (now.getTime() > confirmation.expiresAt.getTime()) {
      throw new CommerceError(
        "CONFIRMATION_EXPIRED",
        "Confirmation ID has expired. Please preview your order again.",
        409
      );
    }

    const address = (input.address?.trim() || confirmation.address).trim();
    if (address !== confirmation.address) {
      throw new CommerceError(
        "STALE_CONFIRMATION",
        "Delivery address changed since preview. Please preview your order again.",
        409
      );
    }

    const existingCart = await this.store.getCartByUser(userId);
    if (!existingCart || existingCart.items.length === 0 || !existingCart.cart.restaurantId) {
      throw new CommerceError("EMPTY_CART", "Your cart is empty.", 400);
    }

    const restaurant = await this.store.getRestaurantById(existingCart.cart.restaurantId);
    const resolvedItems: Array<{ dish: StoredDish; quantity: number }> = [];
    for (const item of existingCart.items) {
      const dish = await this.store.getDishById(item.dishId);
      if (dish) resolvedItems.push({ dish, quantity: item.quantity });
    }

    const restrictions = resolveEffectiveRestrictions({
      profileDiet: user.diet,
      profileAllergens: user.allergens,
      profileBudget: user.defaultBudget,
      sessionDiet: existingCart.cart.sessionDiet,
      sessionAllergens: existingCart.cart.sessionAllergens,
      sessionBudget: existingCart.cart.sessionBudget
    });

    const currentCartHash = computeCartHash({
      restaurantId: existingCart.cart.restaurantId,
      items: resolvedItems.map((i) => ({
        dishId: i.dish.id,
        quantity: i.quantity,
        unitPrice: i.dish.price
      })),
      effectiveAllergens: restrictions.allergens,
      effectiveDiet: restrictions.diet
    });

    if (currentCartHash !== confirmation.cartHash) {
      throw new CommerceError(
        "STALE_CONFIRMATION",
        "Cart contents or prices changed since preview. Please preview again.",
        409
      );
    }

    // Always re-run the Safety Kernel right before placement.
    const evalRes = evaluateCartSafety({
      restaurant,
      items: resolvedItems,
      restrictions,
      ackOverBudget: confirmation.ackOverBudget || Boolean(input.ackOverBudget),
      ackHighValue: confirmation.ackHighValue || Boolean(input.ackHighValue),
      now
    });

    if (!evalRes.allowedToIssueConfirmation || evalRes.total !== confirmation.total) {
      throw new CommerceError(
        "SAFETY_BLOCKED",
        evalRes.violations.map((v) => v.message).join(" ") ||
          "Order total changed since preview.",
        409,
        { violations: evalRes.violations }
      );
    }

    const orderId = generateId("ord");
    const schedule = buildOrderSchedule(now, this.demoSpeed());
    const orderRecord: StoredOrder = {
      id: orderId,
      userId,
      restaurantId: restaurant!.id,
      address,
      subtotal: evalRes.subtotal,
      total: evalRes.total,
      statusSnapshot: "PLACED",
      placedAt: schedule.placedAt,
      acceptedAt: schedule.acceptedAt,
      preparingAt: schedule.preparingAt,
      outForDeliveryAt: schedule.outForDeliveryAt,
      deliveredAt: schedule.deliveredAt,
      cancelledAt: null,
      demoSpeed: schedule.demoSpeed,
      confirmationId: confirmation.id,
      createdAt: now
    };
    const orderItems: StoredOrderItem[] = resolvedItems.map((i) => ({
      id: generateId("oi"),
      orderId,
      dishId: i.dish.id,
      dishName: i.dish.name,
      unitPrice: i.dish.price,
      quantity: i.quantity
    }));

    const created = await this.store.consumeConfirmationAndCreateOrder({
      confirmationId: confirmation.id,
      now,
      order: orderRecord,
      items: orderItems,
      cartId: existingCart.cart.id
    });

    if (!created) {
      throw new CommerceError(
        "CONFIRMATION_REUSED",
        "Confirmation ID was already consumed by a concurrent request.",
        409
      );
    }

    return this.toOrderView(created, orderItems, restaurant!.name, now);
  }

  // ---- Orders ----

  async trackOrder(userId: string, orderId: string): Promise<OrderView> {
    const found = await this.store.getOrderById(orderId);
    if (!found || found.order.userId !== userId) {
      throw new CommerceError("NOT_FOUND", `Order "${orderId}" was not found.`, 404);
    }
    const restaurant = await this.store.getRestaurantById(found.order.restaurantId);
    return this.toOrderView(found.order, found.items, restaurant?.name ?? found.order.restaurantId, this.now());
  }

  async listOrders(userId: string): Promise<OrderView[]> {
    const rows = await this.store.listOrdersByUser(userId);
    const now = this.now();
    const out: OrderView[] = [];
    for (const row of rows) {
      const rest = await this.store.getRestaurantById(row.order.restaurantId);
      out.push(this.toOrderView(row.order, row.items, rest?.name ?? row.order.restaurantId, now));
    }
    return out;
  }

  /**
   * G2: "Your usual" — derives top previously ordered dishes for this user,
   * then re-validates every dish live through the Safety Kernel (so adding a
   * new allergy or changing diet immediately protects the user).
   */
  async getUsualSuggestions(userId: string, limit = 3): Promise<{
    suggestions: Array<{
      dishId: string;
      dishName: string;
      restaurantId: string;
      restaurantName: string;
      price: number;
      orderCount: number;
      vegType: string;
      jainFriendly: boolean;
      spiceLevel: number;
      etaMinutes: number;
    }>;
  }> {
    const user = await this.requireUser(userId);
    const orders = await this.store.listOrdersByUser(userId);
    if (orders.length === 0) return { suggestions: [] };

    const counts = new Map<string, { count: number; lastSeen: number }>();
    for (const row of orders) {
      if (row.order.cancelledAt) continue;
      for (const item of row.items) {
        const prev = counts.get(item.dishId);
        const ts = row.order.createdAt.getTime();
        counts.set(item.dishId, {
          count: (prev?.count ?? 0) + item.quantity,
          lastSeen: Math.max(prev?.lastSeen ?? 0, ts)
        });
      }
    }

    const now = this.now();
    const userCoords = resolveUserCoords(user);
    const existingCart = await this.store.getCartByUser(userId);
    const restrictions = resolveEffectiveRestrictions({
      profileDiet: user.diet,
      profileAllergens: user.allergens,
      profileBudget: user.defaultBudget,
      sessionDiet: existingCart?.cart.sessionDiet,
      sessionAllergens: existingCart?.cart.sessionAllergens,
      sessionBudget: existingCart?.cart.sessionBudget
    });

    const ranked = [...counts.entries()].sort((a, b) => {
      if (b[1].count !== a[1].count) return b[1].count - a[1].count;
      return b[1].lastSeen - a[1].lastSeen;
    });

    const suggestions = [];
    for (const [dishId, meta] of ranked) {
      if (suggestions.length >= limit) break;
      const dish = await this.store.getDishById(dishId);
      if (!dish) continue;
      const rest = await this.store.getRestaurantById(dish.restaurantId);
      if (!rest) continue;
      const violations = checkDishSafety({ dish, restaurant: rest, restrictions, now });
      if (violations.length > 0) continue;
      const eta = calculateEta([dish.prepMinutes], { lat: rest.lat, lng: rest.lng }, userCoords);
      suggestions.push({
        dishId: dish.id,
        dishName: dish.name,
        restaurantId: rest.id,
        restaurantName: rest.name,
        price: dish.price,
        orderCount: meta.count,
        vegType: dish.vegType,
        jainFriendly: dish.jainFriendly,
        spiceLevel: dish.spiceLevel,
        etaMinutes: eta.etaMinutes
      });
    }

    return { suggestions };
  }

  /**
   * Bonus: IST time-of-day meal suggestions filtered through the Safety Kernel.
   */
  async getTimeOfDaySuggestions(userId: string, limit = 3): Promise<{
    slot: "breakfast" | "lunch" | "evening" | "dinner" | "late_night";
    label: string;
    istHour: number;
    suggestions: Array<{
      dishId: string;
      dishName: string;
      restaurantId: string;
      restaurantName: string;
      cuisine: string;
      price: number;
      vegType: string;
      jainFriendly: boolean;
      spiceLevel: number;
      rating: number;
      etaMinutes: number;
    }>;
  }> {
    const user = await this.requireUser(userId);
    const now = this.now();
    const hourStr = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      hour12: false
    }).format(now);
    const istHour = Number(hourStr) === 24 ? 0 : Number(hourStr);

    let slot: "breakfast" | "lunch" | "evening" | "dinner" | "late_night" = "dinner";
    let label = "Dinner picks";
    let preferredCuisines: string[] = ["North Indian", "Biryani", "Chinese", "Seafood"];

    if (istHour >= 6 && istHour < 11) {
      slot = "breakfast";
      label = "Breakfast now";
      preferredCuisines = ["South Indian", "Healthy"];
    } else if (istHour >= 11 && istHour < 16) {
      slot = "lunch";
      label = "Lunch specials";
      preferredCuisines = ["North Indian", "Biryani", "South Indian", "Healthy"];
    } else if (istHour >= 16 && istHour < 19) {
      slot = "evening";
      label = "Evening chai snacks";
      preferredCuisines = ["Street Food", "Desserts", "South Indian"];
    } else if (istHour >= 23 || istHour < 6) {
      slot = "late_night";
      label = "Late-night bites";
      preferredCuisines = ["Biryani", "Chinese", "Street Food", "North Indian"];
    }

    const userCoords = resolveUserCoords(user);
    const existingCart = await this.store.getCartByUser(userId);
    const restrictions = resolveEffectiveRestrictions({
      profileDiet: user.diet,
      profileAllergens: user.allergens,
      profileBudget: user.defaultBudget,
      sessionDiet: existingCart?.cart.sessionDiet,
      sessionAllergens: existingCart?.cart.sessionAllergens,
      sessionBudget: existingCart?.cart.sessionBudget
    });

    const rests = await this.store.listRestaurants();
    const openCityRests = new Map<string, StoredRestaurant>();
    for (const r of rests) {
      if (r.city.toLowerCase() === user.city.toLowerCase() && isRestaurantOpenInIst(r, now)) {
        openCityRests.set(r.id, r);
      }
    }

    const allDishes = await this.store.listAllDishes();
    const scored = [];
    for (const d of allDishes) {
      const rest = openCityRests.get(d.restaurantId);
      if (!rest) continue;
      if (restrictions.budget > 0 && d.price > restrictions.budget) continue;
      if (!isDishAllowedByDiet(d, restrictions.diet)) continue;
      const ac = findAllergenConflicts(d, restrictions.allergens);
      if (ac.unknownBlocked || ac.conflicts.length > 0) continue;

      const cuisineBoost = preferredCuisines.includes(rest.cuisine) ? 1 : 0;
      const eta = calculateEta([d.prepMinutes], { lat: rest.lat, lng: rest.lng }, userCoords);
      scored.push({
        score: cuisineBoost * 10 + d.rating,
        item: {
          dishId: d.id,
          dishName: d.name,
          restaurantId: rest.id,
          restaurantName: rest.name,
          cuisine: rest.cuisine,
          price: d.price,
          vegType: d.vegType,
          jainFriendly: d.jainFriendly,
          spiceLevel: d.spiceLevel,
          rating: d.rating,
          etaMinutes: eta.etaMinutes
        }
      });
    }

    scored.sort((a, b) => b.score - a.score || a.item.etaMinutes - b.item.etaMinutes);

    // Pick diverse restaurants
    const picked = [];
    const usedRests = new Set<string>();
    for (const s of scored) {
      if (picked.length >= limit) break;
      if (usedRests.has(s.item.restaurantId)) continue;
      usedRests.add(s.item.restaurantId);
      picked.push(s.item);
    }

    return { slot, label, istHour, suggestions: picked };
  }

  async cancelOrder(userId: string, orderId: string): Promise<OrderView> {
    const found = await this.store.getOrderById(orderId);
    if (!found || found.order.userId !== userId) {
      throw new CommerceError("NOT_FOUND", `Order "${orderId}" was not found.`, 404);
    }
    const now = this.now();
    if (!canCancelOrder(found.order, now)) {
      const status = deriveOrderStatus(found.order, now);
      throw new CommerceError(
        "CANNOT_CANCEL",
        `Order cannot be cancelled once it is ${status}. Cancellation is only allowed before PREPARING.`,
        409,
        { status }
      );
    }
    await this.store.markOrderCancelled(orderId, userId, now);
    const updated = await this.store.getOrderById(orderId);
    const rest = await this.store.getRestaurantById(found.order.restaurantId);
    return this.toOrderView(
      updated!.order,
      updated!.items,
      rest?.name ?? found.order.restaurantId,
      now
    );
  }

  private toOrderView(
    order: StoredOrder,
    items: StoredOrderItem[],
    restaurantName: string,
    now: Date
  ): OrderView {
    return {
      id: order.id,
      restaurantId: order.restaurantId,
      restaurantName,
      address: order.address,
      subtotal: order.subtotal,
      total: order.total,
      status: deriveOrderStatus(order, now),
      canCancel: canCancelOrder(order, now),
      placedAt: order.placedAt.toISOString(),
      acceptedAt: order.acceptedAt.toISOString(),
      preparingAt: order.preparingAt.toISOString(),
      outForDeliveryAt: order.outForDeliveryAt.toISOString(),
      deliveredAt: order.deliveredAt.toISOString(),
      cancelledAt: order.cancelledAt?.toISOString() ?? null,
      demoSpeed: order.demoSpeed,
      items: items.map((i) => ({
        dishId: i.dishId,
        dishName: i.dishName,
        unitPrice: i.unitPrice,
        quantity: i.quantity,
        lineTotal: i.unitPrice * i.quantity
      }))
    };
  }

  private async requireUser(userId: string): Promise<StoredUser> {
    const user = await this.store.getUserById(userId);
    if (!user) {
      throw new CommerceError("NOT_FOUND", "User not found.", 404);
    }
    return user;
  }
}
