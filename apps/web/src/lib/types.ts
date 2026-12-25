export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";
export type VegType = "veg" | "egg" | "nonveg";

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  address: string;
  city: string;
  lat: number | null;
  lng: number | null;
  diet: Diet;
  allergens: string[];
  defaultBudget: number;
}

export interface RestaurantView {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  descriptionSafe: string;
  injectionFlagged: boolean;
  rating: number;
  openHours: string;
  isOpenFlag: boolean;
  isOpenNow: boolean;
  priceBand: number;
  etaMinutes: number;
  distanceKm: number;
}

export interface DishView {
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
  safeForUser?: boolean;
  blockedReasons?: string[];
}

export interface SafetyCheckItem {
  name: string;
  status: "passed" | "blocked" | "warning";
  reasonCode?: string;
  detail: string;
}

export interface CartItemView {
  dishId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  prepMinutes: number;
}

export interface CartView {
  restaurantId: string | null;
  restaurantName: string | null;
  items: CartItemView[];
  subtotal: number;
  total: number;
  etaMinutes: number | null;
  effectiveDiet: Diet;
  effectiveAllergens: string[];
  effectiveBudget: number;
  sessionAllergens: string[];
  sessionDiet: Diet | null;
  sessionBudget: number | null;
  checks: SafetyCheckItem[];
}

export interface OrderItemView {
  dishId: string;
  dishName: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface OrderView {
  id: string;
  restaurantId: string;
  restaurantName: string;
  address: string;
  subtotal: number;
  total: number;
  status: "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
  canCancel: boolean;
  placedAt: string;
  acceptedAt: string;
  preparingAt: string;
  outForDeliveryAt: string;
  deliveredAt: string;
  cancelledAt: string | null;
  demoSpeed: number;
  items: OrderItemView[];
}

export interface ToolTraceEntry {
  toolName: string;
  input: Record<string, unknown>;
  outputSummary: unknown;
  blockedByGate: boolean;
  durationMs: number;
}

export interface TurnGateState {
  pendingConfirmationId: string | null;
  sawOverBudgetWarning: boolean;
  sawHighValueWarning: boolean;
}

export interface ApiTokenMeta {
  id: string;
  label: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}
