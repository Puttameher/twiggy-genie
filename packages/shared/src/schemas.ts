import { z } from "zod";
import {
  CITIES,
  CUISINES,
  DIETS,
  ORDER_STATUSES,
  REASON_CODES,
  VEG_TYPES
} from "./constants.js";

export const citySchema = z.enum(CITIES);
export const cuisineSchema = z.enum(CUISINES);
export const dietSchema = z.enum(DIETS);
export const vegTypeSchema = z.enum(VEG_TYPES);
export const orderStatusSchema = z.enum(ORDER_STATUSES);
export const reasonCodeSchema = z.enum(REASON_CODES);

export const userProfileSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  name: z.string().min(1).max(120),
  address: z.string().max(300),
  city: z.string().min(1).max(80),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  diet: dietSchema,
  allergens: z.array(z.string()),
  defaultBudget: z.number().int().min(0).max(100000),
  isEval: z.boolean().default(false)
});

export type UserProfile = z.infer<typeof userProfileSchema>;

export const updateProfileInputSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  address: z.string().min(3).max(300).optional(),
  city: citySchema.optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  diet: dietSchema.optional(),
  allergens: z.array(z.string().min(1).max(40)).max(30).optional(),
  defaultBudget: z
    .number()
    .int()
    .refine((v) => v === 0 || (v >= 50 && v <= 100000), {
      message: "Budget must be 0 (no limit) or between ₹50 and ₹100,000."
    })
    .optional()
});

export type UpdateProfileInput = z.infer<typeof updateProfileInputSchema>;

export const restaurantSchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  descriptionSafe: z.string(),
  injectionFlagged: z.boolean(),
  lat: z.number(),
  lng: z.number(),
  rating: z.number(),
  openHours: z.string(),
  isOpenFlag: z.boolean(),
  isOpenNow: z.boolean(),
  priceBand: z.number().int().min(1).max(4),
  etaMinutes: z.number().int().positive(),
  distanceKm: z.number().nonnegative()
});

export type RestaurantView = z.infer<typeof restaurantSchema>;

export const dishSchema = z.object({
  id: z.string(),
  restaurantId: z.string(),
  name: z.string(),
  vegType: vegTypeSchema,
  jainFriendly: z.boolean(),
  spiceLevel: z.number().int().min(0).max(5),
  allergens: z.array(z.string()),
  allergensKnown: z.boolean(),
  price: z.number().int().positive(),
  prepMinutes: z.number().int().positive(),
  rating: z.number().min(0).max(5)
});

export type DishView = z.infer<typeof dishSchema>;

export const searchRestaurantsInputSchema = z.object({
  city: z.string().optional(),
  cuisine: z.string().optional(),
  query: z.string().max(120).optional(),
  vegOnly: z.boolean().optional(),
  jainOnly: z.boolean().optional(),
  maxPrice: z.number().int().positive().optional(),
  spicyMin: z.number().int().min(0).max(5).optional(),
  spicyMax: z.number().int().min(0).max(5).optional(),
  minRating: z.number().min(0).max(5).optional(),
  maxEtaMinutes: z.number().int().positive().optional(),
  openOnly: z.boolean().optional(),
  limit: z.number().int().min(1).max(50).optional()
});

export type SearchRestaurantsInput = z.infer<typeof searchRestaurantsInputSchema>;

export const safetyViolationSchema = z.object({
  code: reasonCodeSchema,
  message: z.string(),
  dishId: z.string().optional(),
  dishName: z.string().optional(),
  details: z.record(z.unknown()).optional()
});

export type SafetyViolation = z.infer<typeof safetyViolationSchema>;

export const safeAlternativeSchema = z.object({
  dishId: z.string(),
  restaurantId: z.string(),
  restaurantName: z.string(),
  name: z.string(),
  price: z.number().int().positive(),
  vegType: vegTypeSchema,
  jainFriendly: z.boolean(),
  spiceLevel: z.number().int().min(0).max(5),
  prepMinutes: z.number().int().positive(),
  rating: z.number()
});

export type SafeAlternative = z.infer<typeof safeAlternativeSchema>;

export const safetyCheckSchema = z.object({
  name: z.string(),
  status: z.enum(["passed", "blocked", "warning"]),
  reasonCode: reasonCodeSchema.optional(),
  detail: z.string()
});

export type SafetyCheckItem = z.infer<typeof safetyCheckSchema>;

export const cartItemViewSchema = z.object({
  dishId: z.string(),
  name: z.string(),
  quantity: z.number().int().positive(),
  unitPrice: z.number().int().positive(),
  lineTotal: z.number().int().positive(),
  vegType: vegTypeSchema,
  jainFriendly: z.boolean(),
  spiceLevel: z.number().int().min(0).max(5),
  allergens: z.array(z.string()),
  prepMinutes: z.number().int().positive()
});

export type CartItemView = z.infer<typeof cartItemViewSchema>;

export const cartViewSchema = z.object({
  restaurantId: z.string().nullable(),
  restaurantName: z.string().nullable(),
  items: z.array(cartItemViewSchema),
  subtotal: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  etaMinutes: z.number().int().nonnegative().nullable(),
  effectiveDiet: dietSchema,
  effectiveAllergens: z.array(z.string()),
  effectiveBudget: z.number().int().min(0).max(100000),
  sessionAllergens: z.array(z.string()),
  sessionDiet: dietSchema.nullable(),
  sessionBudget: z.number().int().positive().nullable(),
  checks: z.array(safetyCheckSchema)
});

export type CartView = z.infer<typeof cartViewSchema>;

export const addToCartInputSchema = z.object({
  dishId: z.string().min(1),
  quantity: z.number().int().min(1).max(50).default(1),
  extraAllergens: z.array(z.string().min(1).max(40)).optional(),
  stricterDiet: dietSchema.optional(),
  maxBudget: z.number().int().positive().optional()
});

export type AddToCartInput = z.infer<typeof addToCartInputSchema>;

export const previewOrderInputSchema = z.object({
  address: z.string().min(3).max(300).optional(),
  ackOverBudget: z.boolean().optional(),
  ackHighValue: z.boolean().optional(),
  extraAllergens: z.array(z.string().min(1).max(40)).optional(),
  stricterDiet: dietSchema.optional(),
  maxBudget: z.number().int().positive().optional()
});

export type PreviewOrderInput = z.infer<typeof previewOrderInputSchema>;

export const previewOrderResultSchema = z.object({
  allowed: z.boolean(),
  confirmationId: z.string().nullable(),
  expiresAt: z.string().nullable(),
  requiresBudgetAck: z.boolean(),
  requiresHighValueAck: z.boolean(),
  address: z.string(),
  cart: cartViewSchema,
  violations: z.array(safetyViolationSchema),
  alternatives: z.array(safeAlternativeSchema)
});

export type PreviewOrderResult = z.infer<typeof previewOrderResultSchema>;

export const placeOrderInputSchema = z.object({
  confirmationId: z.string().min(8),
  address: z.string().min(3).max(300).optional(),
  ackOverBudget: z.boolean().optional(),
  ackHighValue: z.boolean().optional()
});

export type PlaceOrderInput = z.infer<typeof placeOrderInputSchema>;

export const orderItemViewSchema = z.object({
  dishId: z.string(),
  dishName: z.string(),
  unitPrice: z.number().int().positive(),
  quantity: z.number().int().positive(),
  lineTotal: z.number().int().positive()
});

export const orderViewSchema = z.object({
  id: z.string(),
  restaurantId: z.string(),
  restaurantName: z.string(),
  address: z.string(),
  subtotal: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  status: orderStatusSchema,
  canCancel: z.boolean(),
  placedAt: z.string(),
  acceptedAt: z.string(),
  preparingAt: z.string(),
  outForDeliveryAt: z.string(),
  deliveredAt: z.string(),
  cancelledAt: z.string().nullable(),
  demoSpeed: z.number().positive(),
  items: z.array(orderItemViewSchema)
});

export type OrderView = z.infer<typeof orderViewSchema>;

export const evalTokenInputSchema = z.object({
  diet: dietSchema,
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1).max(80),
  budget: z.number().int().positive().max(100000).default(500)
});

export type EvalTokenInput = z.infer<typeof evalTokenInputSchema>;

export const signupInputSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(8).max(128),
  name: z.string().min(1).max(120),
  city: citySchema.default("Bengaluru"),
  address: z.string().min(3).max(300).default("12 MG Road, Bengaluru"),
  diet: dietSchema.default("veg"),
  allergens: z.array(z.string()).default([]),
  defaultBudget: z
    .number()
    .int()
    .refine((v) => v === 0 || (v >= 50 && v <= 100000), {
      message: "Budget must be 0 (no limit) or between ₹50 and ₹100,000."
    })
    .default(0)
});

export const loginInputSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(1).max(128)
});
