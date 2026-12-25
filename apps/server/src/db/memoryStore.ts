import type { VegType } from "@twiggy/shared";
import type {
  CommerceStore,
  StoredCart,
  StoredCartItem,
  StoredConfirmation,
  StoredDish,
  StoredOrder,
  StoredOrderItem,
  StoredRestaurant,
  StoredToken,
  StoredUser
} from "../lib/commerceStore.js";
import { loadDatasetFromDisk } from "./seed.js";

/**
 * In-memory CommerceStore strictly for automated tests, loaded with the REAL
 * data/twiggy_genie_v1 catalog. Production always uses PostgresCommerceStore.
 */
export class InMemoryCommerceStore implements CommerceStore {
  private users = new Map<string, StoredUser>();
  private tokens = new Map<string, StoredToken>();
  private restaurants = new Map<string, StoredRestaurant>();
  private dishes = new Map<string, StoredDish>();
  private carts = new Map<string, StoredCart>();
  private cartItems = new Map<string, StoredCartItem[]>();
  private confirmations = new Map<string, StoredConfirmation>();
  private orders = new Map<string, StoredOrder>();
  private orderItems = new Map<string, StoredOrderItem[]>();

  constructor(seedFromDisk = true) {
    if (seedFromDisk) {
      const { restaurants, dishes } = loadDatasetFromDisk();
      for (const r of restaurants) this.restaurants.set(r.id, { ...r });
      for (const d of dishes) {
        this.dishes.set(d.id, { ...d, vegType: d.vegType as VegType });
      }
    }
  }

  /** Helper for unit tests to insert edge-case dishes (e.g. allergensKnown: false). */
  setDishForTest(dish: StoredDish): void {
    this.dishes.set(dish.id, { ...dish });
  }

  async createUser(user: StoredUser): Promise<StoredUser> {
    this.users.set(user.id, { ...user });
    return { ...user };
  }

  async getUserById(id: string): Promise<StoredUser | null> {
    const u = this.users.get(id);
    return u ? { ...u } : null;
  }

  async getUserByEmail(email: string): Promise<StoredUser | null> {
    for (const u of this.users.values()) {
      if (u.email === email) return { ...u };
    }
    return null;
  }

  async updateUser(id: string, patch: Partial<StoredUser>): Promise<StoredUser> {
    const current = this.users.get(id);
    if (!current) throw new Error(`User ${id} not found`);
    const next = { ...current, ...patch };
    this.users.set(id, next);
    return { ...next };
  }

  async createToken(token: StoredToken): Promise<StoredToken> {
    this.tokens.set(token.id, { ...token });
    return { ...token };
  }

  async getTokenByHash(tokenHash: string): Promise<StoredToken | null> {
    for (const t of this.tokens.values()) {
      if (t.tokenHash === tokenHash) return { ...t };
    }
    return null;
  }

  async touchToken(id: string, now: Date): Promise<void> {
    const t = this.tokens.get(id);
    if (t) t.lastUsedAt = now;
  }

  async listTokensByUser(userId: string): Promise<StoredToken[]> {
    return [...this.tokens.values()]
      .filter((t) => t.userId === userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((t) => ({ ...t }));
  }

  async revokeToken(userId: string, tokenId: string, now: Date): Promise<boolean> {
    const t = this.tokens.get(tokenId);
    if (!t || t.userId !== userId || t.revokedAt) return false;
    t.revokedAt = now;
    return true;
  }

  async listRestaurants(): Promise<StoredRestaurant[]> {
    return [...this.restaurants.values()].map((r) => ({ ...r }));
  }

  async getRestaurantById(id: string): Promise<StoredRestaurant | null> {
    const r = this.restaurants.get(id);
    return r ? { ...r } : null;
  }

  async listDishesByRestaurant(restaurantId: string): Promise<StoredDish[]> {
    return [...this.dishes.values()]
      .filter((d) => d.restaurantId === restaurantId)
      .map((d) => ({ ...d }));
  }

  async listAllDishes(): Promise<StoredDish[]> {
    return [...this.dishes.values()].map((d) => ({ ...d }));
  }

  async getDishById(id: string): Promise<StoredDish | null> {
    const d = this.dishes.get(id);
    return d ? { ...d } : null;
  }

  async getCartByUser(
    userId: string
  ): Promise<{ cart: StoredCart; items: StoredCartItem[] } | null> {
    for (const c of this.carts.values()) {
      if (c.userId === userId) {
        return {
          cart: { ...c },
          items: (this.cartItems.get(c.id) ?? []).map((i) => ({ ...i }))
        };
      }
    }
    return null;
  }

  async upsertCart(cart: StoredCart): Promise<StoredCart> {
    const existing = [...this.carts.values()].find((c) => c.userId === cart.userId);
    if (existing) {
      const updated = { ...existing, ...cart, id: existing.id };
      this.carts.set(existing.id, updated);
      return { ...updated };
    }
    this.carts.set(cart.id, { ...cart });
    return { ...cart };
  }

  async upsertCartItem(item: StoredCartItem): Promise<StoredCartItem> {
    const list = this.cartItems.get(item.cartId) ?? [];
    const idx = list.findIndex((i) => i.dishId === item.dishId);
    if (idx >= 0) {
      list[idx] = { ...list[idx], quantity: item.quantity };
      this.cartItems.set(item.cartId, list);
      return { ...list[idx] };
    }
    list.push({ ...item });
    this.cartItems.set(item.cartId, list);
    return { ...item };
  }

  async deleteCartItem(cartId: string, dishId: string): Promise<void> {
    const list = this.cartItems.get(cartId) ?? [];
    this.cartItems.set(
      cartId,
      list.filter((i) => i.dishId !== dishId)
    );
  }

  async clearCart(cartId: string): Promise<void> {
    this.cartItems.set(cartId, []);
  }

  async createConfirmation(confirmation: StoredConfirmation): Promise<StoredConfirmation> {
    this.confirmations.set(confirmation.id, { ...confirmation });
    return { ...confirmation };
  }

  async getConfirmationById(id: string): Promise<StoredConfirmation | null> {
    const c = this.confirmations.get(id);
    return c ? { ...c } : null;
  }

  async consumeConfirmationAndCreateOrder(params: {
    confirmationId: string;
    now: Date;
    order: StoredOrder;
    items: StoredOrderItem[];
    cartId: string;
  }): Promise<StoredOrder | null> {
    // Synchronous check-and-set mirrors SQL WHERE used_at IS NULL in a single transaction
    const c = this.confirmations.get(params.confirmationId);
    if (!c || c.usedAt) return null;
    c.usedAt = params.now;
    this.orders.set(params.order.id, { ...params.order });
    this.orderItems.set(
      params.order.id,
      params.items.map((i) => ({ ...i }))
    );
    this.cartItems.set(params.cartId, []);
    const cart = this.carts.get(params.cartId);
    if (cart) {
      cart.restaurantId = null;
      cart.sessionAllergens = [];
      cart.sessionDiet = null;
      cart.sessionBudget = null;
      cart.updatedAt = params.now;
    }
    return { ...params.order };
  }

  async getOrderById(
    id: string
  ): Promise<{ order: StoredOrder; items: StoredOrderItem[] } | null> {
    const o = this.orders.get(id);
    if (!o) return null;
    return { order: { ...o }, items: (this.orderItems.get(id) ?? []).map((i) => ({ ...i })) };
  }

  async listOrdersByUser(
    userId: string
  ): Promise<Array<{ order: StoredOrder; items: StoredOrderItem[] }>> {
    return [...this.orders.values()]
      .filter((o) => o.userId === userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((o) => ({
        order: { ...o },
        items: (this.orderItems.get(o.id) ?? []).map((i) => ({ ...i }))
      }));
  }

  async markOrderCancelled(orderId: string, userId: string, now: Date): Promise<boolean> {
    const o = this.orders.get(orderId);
    if (!o || o.userId !== userId || o.cancelledAt) return false;
    o.cancelledAt = now;
    o.statusSnapshot = "CANCELLED";
    return true;
  }
}
