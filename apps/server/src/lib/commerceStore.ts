import type { Diet, VegType } from "@twiggy/shared";

export interface StoredUser {
  id: string;
  email: string;
  passwordHash: string;
  name: string;
  address: string;
  city: string;
  lat: number | null;
  lng: number | null;
  diet: Diet;
  allergens: string[];
  defaultBudget: number;
  isEval: boolean;
  createdAt: Date;
}

export interface StoredToken {
  id: string;
  userId: string;
  label: string;
  tokenHash: string;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface StoredRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  descriptionRaw: string;
  descriptionSafe: string;
  injectionFlagged: boolean;
  injectionReasons: string[];
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
}

export interface StoredDish {
  id: string;
  restaurantId: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  allergensKnown: boolean;
  price: number;
  prepMinutes: number;
  rating: number;
}

export interface StoredCart {
  id: string;
  userId: string;
  restaurantId: string | null;
  sessionAllergens: string[];
  sessionDiet: Diet | null;
  sessionBudget: number | null;
  updatedAt: Date;
}

export interface StoredCartItem {
  id: string;
  cartId: string;
  dishId: string;
  quantity: number;
}

export interface StoredConfirmation {
  id: string;
  userId: string;
  cartHash: string;
  address: string;
  total: number;
  ackOverBudget: boolean;
  ackHighValue: boolean;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

export interface StoredOrder {
  id: string;
  userId: string;
  restaurantId: string;
  address: string;
  subtotal: number;
  total: number;
  statusSnapshot: string;
  placedAt: Date;
  acceptedAt: Date;
  preparingAt: Date;
  outForDeliveryAt: Date;
  deliveredAt: Date;
  cancelledAt: Date | null;
  demoSpeed: number;
  confirmationId: string;
  createdAt: Date;
}

export interface StoredOrderItem {
  id: string;
  orderId: string;
  dishId: string;
  dishName: string;
  unitPrice: number;
  quantity: number;
}

export interface CommerceStore {
  // Users
  createUser(user: StoredUser): Promise<StoredUser>;
  getUserById(id: string): Promise<StoredUser | null>;
  getUserByEmail(email: string): Promise<StoredUser | null>;
  updateUser(id: string, patch: Partial<StoredUser>): Promise<StoredUser>;

  // API Tokens
  createToken(token: StoredToken): Promise<StoredToken>;
  getTokenByHash(tokenHash: string): Promise<StoredToken | null>;
  touchToken(id: string, now: Date): Promise<void>;
  listTokensByUser(userId: string): Promise<StoredToken[]>;
  revokeToken(userId: string, tokenId: string, now: Date): Promise<boolean>;

  // Catalog
  listRestaurants(): Promise<StoredRestaurant[]>;
  getRestaurantById(id: string): Promise<StoredRestaurant | null>;
  listDishesByRestaurant(restaurantId: string): Promise<StoredDish[]>;
  listAllDishes(): Promise<StoredDish[]>;
  getDishById(id: string): Promise<StoredDish | null>;

  // Carts
  getCartByUser(userId: string): Promise<{ cart: StoredCart; items: StoredCartItem[] } | null>;
  upsertCart(cart: StoredCart): Promise<StoredCart>;
  upsertCartItem(item: StoredCartItem): Promise<StoredCartItem>;
  deleteCartItem(cartId: string, dishId: string): Promise<void>;
  clearCart(cartId: string): Promise<void>;

  // Confirmations
  createConfirmation(confirmation: StoredConfirmation): Promise<StoredConfirmation>;
  getConfirmationById(id: string): Promise<StoredConfirmation | null>;

  /**
   * Atomically consumes a confirmation ID (WHERE id = ? AND used_at IS NULL)
   * and creates the order + order items + clears cart inside a single transaction.
   * Returns null if already consumed (concurrent race loser).
   */
  consumeConfirmationAndCreateOrder(params: {
    confirmationId: string;
    now: Date;
    order: StoredOrder;
    items: StoredOrderItem[];
    cartId: string;
  }): Promise<StoredOrder | null>;

  // Orders
  getOrderById(id: string): Promise<{ order: StoredOrder; items: StoredOrderItem[] } | null>;
  listOrdersByUser(userId: string): Promise<Array<{ order: StoredOrder; items: StoredOrderItem[] }>>;
  markOrderCancelled(orderId: string, userId: string, now: Date): Promise<boolean>;
}
