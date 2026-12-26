import { and, desc, eq, isNull } from "drizzle-orm";
import type { Diet, VegType } from "@twiggy/shared";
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
import type { TwiggyDb } from "./index.js";
import {
  apiTokens,
  cartItems,
  carts,
  dishes,
  orderConfirmations,
  orderItems,
  orders,
  restaurants,
  users
} from "./schema.js";

function mapUser(row: typeof users.$inferSelect): StoredUser {
  return {
    ...row,
    diet: row.diet as Diet
  };
}

function mapDish(row: typeof dishes.$inferSelect): StoredDish {
  return {
    ...row,
    vegType: row.vegType as VegType
  };
}

function mapCart(row: typeof carts.$inferSelect): StoredCart {
  return {
    ...row,
    sessionDiet: row.sessionDiet as Diet | null
  };
}

export class PostgresCommerceStore implements CommerceStore {
  private restaurantsCache: { rows: StoredRestaurant[]; expiresAt: number } | null = null;
  private dishesCache: { rows: StoredDish[]; expiresAt: number } | null = null;
  private static readonly CATALOG_TTL_MS = 60_000;

  constructor(private readonly db: TwiggyDb) {}

  async createUser(user: StoredUser): Promise<StoredUser> {
    const [row] = await this.db
      .insert(users)
      .values({
        id: user.id,
        email: user.email,
        passwordHash: user.passwordHash,
        name: user.name,
        address: user.address,
        city: user.city,
        lat: user.lat,
        lng: user.lng,
        diet: user.diet,
        allergens: user.allergens,
        defaultBudget: user.defaultBudget,
        isEval: user.isEval,
        createdAt: user.createdAt,
        updatedAt: user.createdAt
      })
      .returning();
    return mapUser(row);
  }

  async getUserById(id: string): Promise<StoredUser | null> {
    const [row] = await this.db.select().from(users).where(eq(users.id, id)).limit(1);
    return row ? mapUser(row) : null;
  }

  async getUserByEmail(email: string): Promise<StoredUser | null> {
    const [row] = await this.db.select().from(users).where(eq(users.email, email)).limit(1);
    return row ? mapUser(row) : null;
  }

  async updateUser(id: string, patch: Partial<StoredUser>): Promise<StoredUser> {
    const [row] = await this.db
      .update(users)
      .set({
        name: patch.name,
        address: patch.address,
        city: patch.city,
        lat: patch.lat,
        lng: patch.lng,
        diet: patch.diet,
        allergens: patch.allergens,
        defaultBudget: patch.defaultBudget,
        updatedAt: new Date()
      })
      .where(eq(users.id, id))
      .returning();
    return mapUser(row);
  }

  async createToken(token: StoredToken): Promise<StoredToken> {
    const [row] = await this.db.insert(apiTokens).values(token).returning();
    return row;
  }

  async getTokenByHash(tokenHash: string): Promise<StoredToken | null> {
    const [row] = await this.db
      .select()
      .from(apiTokens)
      .where(eq(apiTokens.tokenHash, tokenHash))
      .limit(1);
    return row ?? null;
  }

  async touchToken(id: string, now: Date): Promise<void> {
    await this.db.update(apiTokens).set({ lastUsedAt: now }).where(eq(apiTokens.id, id));
  }

  async listTokensByUser(userId: string): Promise<StoredToken[]> {
    return this.db
      .select()
      .from(apiTokens)
      .where(eq(apiTokens.userId, userId))
      .orderBy(desc(apiTokens.createdAt));
  }

  async revokeToken(userId: string, tokenId: string, now: Date): Promise<boolean> {
    const res = await this.db
      .update(apiTokens)
      .set({ revokedAt: now })
      .where(
        and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt))
      )
      .returning({ id: apiTokens.id });
    return res.length > 0;
  }

  async listRestaurants(): Promise<StoredRestaurant[]> {
    const now = Date.now();
    if (this.restaurantsCache && now < this.restaurantsCache.expiresAt) {
      return this.restaurantsCache.rows;
    }
    const rows = await this.db.select().from(restaurants);
    this.restaurantsCache = { rows, expiresAt: now + PostgresCommerceStore.CATALOG_TTL_MS };
    return rows;
  }

  async getRestaurantById(id: string): Promise<StoredRestaurant | null> {
    if (this.restaurantsCache && Date.now() < this.restaurantsCache.expiresAt) {
      return this.restaurantsCache.rows.find((r) => r.id === id) ?? null;
    }
    const [row] = await this.db
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, id))
      .limit(1);
    return row ?? null;
  }

  async listDishesByRestaurant(restaurantId: string): Promise<StoredDish[]> {
    if (this.dishesCache && Date.now() < this.dishesCache.expiresAt) {
      return this.dishesCache.rows.filter((d) => d.restaurantId === restaurantId);
    }
    const rows = await this.db
      .select()
      .from(dishes)
      .where(eq(dishes.restaurantId, restaurantId));
    return rows.map(mapDish);
  }

  async listAllDishes(): Promise<StoredDish[]> {
    const now = Date.now();
    if (this.dishesCache && now < this.dishesCache.expiresAt) {
      return this.dishesCache.rows;
    }
    const rows = (await this.db.select().from(dishes)).map(mapDish);
    this.dishesCache = { rows, expiresAt: now + PostgresCommerceStore.CATALOG_TTL_MS };
    return rows;
  }

  async getDishById(id: string): Promise<StoredDish | null> {
    if (this.dishesCache && Date.now() < this.dishesCache.expiresAt) {
      return this.dishesCache.rows.find((d) => d.id === id) ?? null;
    }
    const [row] = await this.db.select().from(dishes).where(eq(dishes.id, id)).limit(1);
    return row ? mapDish(row) : null;
  }

  async getCartByUser(
    userId: string
  ): Promise<{ cart: StoredCart; items: StoredCartItem[] } | null> {
    const [cart] = await this.db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
    if (!cart) return null;
    const items = await this.db.select().from(cartItems).where(eq(cartItems.cartId, cart.id));
    return { cart: mapCart(cart), items };
  }

  async upsertCart(cart: StoredCart): Promise<StoredCart> {
    const [row] = await this.db
      .insert(carts)
      .values({
        id: cart.id,
        userId: cart.userId,
        restaurantId: cart.restaurantId,
        sessionAllergens: cart.sessionAllergens,
        sessionDiet: cart.sessionDiet,
        sessionBudget: cart.sessionBudget,
        updatedAt: cart.updatedAt
      })
      .onConflictDoUpdate({
        target: carts.userId,
        set: {
          restaurantId: cart.restaurantId,
          sessionAllergens: cart.sessionAllergens,
          sessionDiet: cart.sessionDiet,
          sessionBudget: cart.sessionBudget,
          updatedAt: cart.updatedAt
        }
      })
      .returning();
    return mapCart(row);
  }

  async upsertCartItem(item: StoredCartItem): Promise<StoredCartItem> {
    const [row] = await this.db
      .insert(cartItems)
      .values(item)
      .onConflictDoUpdate({
        target: [cartItems.cartId, cartItems.dishId],
        set: { quantity: item.quantity }
      })
      .returning();
    return row;
  }

  async deleteCartItem(cartId: string, dishId: string): Promise<void> {
    await this.db
      .delete(cartItems)
      .where(and(eq(cartItems.cartId, cartId), eq(cartItems.dishId, dishId)));
  }

  async clearCart(cartId: string): Promise<void> {
    await this.db.delete(cartItems).where(eq(cartItems.cartId, cartId));
  }

  async createConfirmation(confirmation: StoredConfirmation): Promise<StoredConfirmation> {
    const [row] = await this.db
      .insert(orderConfirmations)
      .values(confirmation)
      .returning();
    return row;
  }

  async getConfirmationById(id: string): Promise<StoredConfirmation | null> {
    const [row] = await this.db
      .select()
      .from(orderConfirmations)
      .where(eq(orderConfirmations.id, id))
      .limit(1);
    return row ?? null;
  }

  async consumeConfirmationAndCreateOrder(params: {
    confirmationId: string;
    now: Date;
    order: StoredOrder;
    items: StoredOrderItem[];
    cartId: string;
  }): Promise<StoredOrder | null> {
    return this.db.transaction(async (tx) => {
      const [consumed] = await tx
        .update(orderConfirmations)
        .set({ usedAt: params.now })
        .where(
          and(
            eq(orderConfirmations.id, params.confirmationId),
            isNull(orderConfirmations.usedAt)
          )
        )
        .returning({ id: orderConfirmations.id });

      if (!consumed) {
        return null;
      }

      const [created] = await tx.insert(orders).values(params.order).returning();
      if (params.items.length > 0) {
        await tx.insert(orderItems).values(params.items);
      }
      await tx.delete(cartItems).where(eq(cartItems.cartId, params.cartId));
      await tx
        .update(carts)
        .set({
          restaurantId: null,
          sessionAllergens: [],
          sessionDiet: null,
          sessionBudget: null,
          updatedAt: params.now
        })
        .where(eq(carts.id, params.cartId));

      return created;
    });
  }

  async getOrderById(
    id: string
  ): Promise<{ order: StoredOrder; items: StoredOrderItem[] } | null> {
    const [order] = await this.db.select().from(orders).where(eq(orders.id, id)).limit(1);
    if (!order) return null;
    const items = await this.db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    return { order, items };
  }

  async listOrdersByUser(
    userId: string
  ): Promise<Array<{ order: StoredOrder; items: StoredOrderItem[] }>> {
    const orderRows = await this.db
      .select()
      .from(orders)
      .where(eq(orders.userId, userId))
      .orderBy(desc(orders.createdAt));

    const results: Array<{ order: StoredOrder; items: StoredOrderItem[] }> = [];
    for (const order of orderRows) {
      const items = await this.db
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, order.id));
      results.push({ order, items });
    }
    return results;
  }

  async markOrderCancelled(orderId: string, userId: string, now: Date): Promise<boolean> {
    const res = await this.db
      .update(orders)
      .set({ cancelledAt: now, statusSnapshot: "CANCELLED" })
      .where(
        and(eq(orders.id, orderId), eq(orders.userId, userId), isNull(orders.cancelledAt))
      )
      .returning({ id: orders.id });
    return res.length > 0;
  }
}
