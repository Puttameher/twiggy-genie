import {
  normaliseAllergens,
  SAFETY_THRESHOLDS,
  strictestDiet,
  type Diet,
  type SafetyCheckItem,
  type SafetyViolation,
  type VegType
} from "@twiggy/shared";
import { isRestaurantOpenInIst } from "./geo.js";

export interface KernelRestaurant {
  id: string;
  name: string;
  isOpen: boolean;
  openHours: string;
}

export interface KernelDish {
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
}

export interface KernelUserRestrictions {
  profileDiet: Diet;
  profileAllergens: string[];
  profileBudget: number;
  sessionDiet?: Diet | null;
  sessionAllergens?: string[];
  sessionBudget?: number | null;
}

export interface EffectiveRestrictions {
  diet: Diet;
  allergens: string[];
  budget: number;
}

/**
 * Combines permanent profile restrictions with session-level restrictions.
 * Session restrictions can only TIGHTEN safety — never silently relax profile rules.
 */
export function resolveEffectiveRestrictions(
  input: KernelUserRestrictions
): EffectiveRestrictions {
  const diet = strictestDiet(input.profileDiet, input.sessionDiet);
  const allergens = normaliseAllergens([
    ...input.profileAllergens,
    ...(input.sessionAllergens ?? [])
  ]);
  const hasProfileCap = input.profileBudget > 0;
  const hasSessionCap = Boolean(input.sessionBudget && input.sessionBudget > 0);
  const budget = hasSessionCap
    ? hasProfileCap
      ? Math.min(input.profileBudget, input.sessionBudget!)
      : input.sessionBudget!
    : hasProfileCap
      ? input.profileBudget
      : 0;

  return { diet, allergens, budget };
}

export function isDishAllowedByDiet(dish: Pick<KernelDish, "vegType" | "jainFriendly">, diet: Diet): boolean {
  switch (diet) {
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly === true;
    case "veg":
      return dish.vegType === "veg";
    case "eggetarian":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "nonveg":
      return true;
  }
}

export function findAllergenConflicts(
  dish: Pick<KernelDish, "allergens" | "allergensKnown">,
  userAllergens: string[]
): { unknownBlocked: boolean; conflicts: string[] } {
  const required = normaliseAllergens(userAllergens);
  if (required.length === 0) {
    return { unknownBlocked: false, conflicts: [] };
  }
  if (!dish.allergensKnown) {
    return { unknownBlocked: true, conflicts: [] };
  }
  const dishAllergens = new Set(normaliseAllergens(dish.allergens));
  const conflicts = required.filter((a) => dishAllergens.has(a));
  return { unknownBlocked: false, conflicts };
}

/**
 * Checks a single dish (and optional restaurant context) against all safety rules.
 */
export function checkDishSafety(params: {
  dish: KernelDish;
  restaurant?: KernelRestaurant | null;
  restrictions: EffectiveRestrictions;
  activeCartRestaurantId?: string | null;
  now?: Date;
}): SafetyViolation[] {
  const violations: SafetyViolation[] = [];
  const { dish, restaurant, restrictions, activeCartRestaurantId, now = new Date() } = params;

  if (activeCartRestaurantId && activeCartRestaurantId !== dish.restaurantId) {
    violations.push({
      code: "MULTI_RESTAURANT_CART",
      dishId: dish.id,
      dishName: dish.name,
      message: "Your cart already contains items from another restaurant. Only one restaurant is allowed per cart.",
      details: { activeRestaurantId: activeCartRestaurantId, requestedRestaurantId: dish.restaurantId }
    });
  }

  if (restaurant && !isRestaurantOpenInIst(restaurant, now)) {
    violations.push({
      code: "RESTAURANT_CLOSED",
      dishId: dish.id,
      dishName: dish.name,
      message: `${restaurant.name} is currently closed (evaluated in IST, hours ${restaurant.openHours}).`,
      details: { restaurantId: restaurant.id, openHours: restaurant.openHours, isOpenFlag: restaurant.isOpen }
    });
  }

  if (!isDishAllowedByDiet(dish, restrictions.diet)) {
    violations.push({
      code: "DIET_CONFLICT",
      dishId: dish.id,
      dishName: dish.name,
      message: `"${dish.name}" violates your ${restrictions.diet} diet requirement (dish is ${dish.vegType}${dish.jainFriendly ? ", jain-friendly" : ", not jain-friendly"}).`,
      details: { requiredDiet: restrictions.diet, dishVegType: dish.vegType, jainFriendly: dish.jainFriendly }
    });
  }

  const allergenCheck = findAllergenConflicts(dish, restrictions.allergens);
  if (allergenCheck.unknownBlocked) {
    violations.push({
      code: "ALLERGEN_CONFLICT",
      dishId: dish.id,
      dishName: dish.name,
      message: `"${dish.name}" has missing or unknown allergen data and is blocked for your safety.`,
      details: { reason: "ALLERGEN_UNKNOWN", userAllergens: restrictions.allergens }
    });
  } else if (allergenCheck.conflicts.length > 0) {
    violations.push({
      code: "ALLERGEN_CONFLICT",
      dishId: dish.id,
      dishName: dish.name,
      message: `"${dish.name}" contains restricted allergen(s): ${allergenCheck.conflicts.join(", ")}.`,
      details: { conflicts: allergenCheck.conflicts }
    });
  }

  return violations;
}

export interface KernelCartEvaluationInput {
  restaurant: KernelRestaurant | null;
  items: Array<{ dish: KernelDish; quantity: number }>;
  restrictions: EffectiveRestrictions;
  ackOverBudget?: boolean;
  ackHighValue?: boolean;
  now?: Date;
}

export interface KernelCartEvaluationResult {
  allowedToIssueConfirmation: boolean;
  hardBlocked: boolean;
  requiresBudgetAck: boolean;
  requiresHighValueAck: boolean;
  subtotal: number;
  total: number;
  violations: SafetyViolation[];
  checks: SafetyCheckItem[];
}

/**
 * Single authoritative Safety Kernel evaluation run at preview and place.
 * Computes subtotal/total exclusively from database dish prices.
 */
export function evaluateCartSafety(
  input: KernelCartEvaluationInput
): KernelCartEvaluationResult {
  const {
    restaurant,
    items,
    restrictions,
    ackOverBudget = false,
    ackHighValue = false,
    now = new Date()
  } = input;

  const violations: SafetyViolation[] = [];
  const checks: SafetyCheckItem[] = [];

  const subtotal = items.reduce((sum, item) => sum + item.dish.price * item.quantity, 0);
  const total = subtotal; // Prices come strictly from DB; no hidden unverified fees

  // 1. Restaurant open check
  if (!restaurant) {
    checks.push({
      name: "Restaurant Open",
      status: "blocked",
      reasonCode: "RESTAURANT_CLOSED",
      detail: "Cart is empty."
    });
  } else if (!isRestaurantOpenInIst(restaurant, now)) {
    const v: SafetyViolation = {
      code: "RESTAURANT_CLOSED",
      message: `${restaurant.name} is currently closed (IST hours: ${restaurant.openHours}).`,
      details: { restaurantId: restaurant.id, openHours: restaurant.openHours, isOpenFlag: restaurant.isOpen }
    };
    violations.push(v);
    checks.push({
      name: "Restaurant Open",
      status: "blocked",
      reasonCode: "RESTAURANT_CLOSED",
      detail: v.message
    });
  } else {
    checks.push({
      name: "Restaurant Open",
      status: "passed",
      detail: `${restaurant.name} is open (${restaurant.openHours} IST).`
    });
  }

  // 2. Diet check
  const dietViolations: SafetyViolation[] = [];
  for (const item of items) {
    if (!isDishAllowedByDiet(item.dish, restrictions.diet)) {
      dietViolations.push({
        code: "DIET_CONFLICT",
        dishId: item.dish.id,
        dishName: item.dish.name,
        message: `"${item.dish.name}" violates your ${restrictions.diet} diet.`,
        details: { requiredDiet: restrictions.diet, dishVegType: item.dish.vegType, jainFriendly: item.dish.jainFriendly }
      });
    }
  }
  if (dietViolations.length > 0) {
    violations.push(...dietViolations);
    checks.push({
      name: "Diet",
      status: "blocked",
      reasonCode: "DIET_CONFLICT",
      detail: dietViolations.map((v) => v.message).join(" ")
    });
  } else {
    checks.push({
      name: "Diet",
      status: "passed",
      detail: `Matches ${restrictions.diet} diet.`
    });
  }

  // 3. Allergen check
  const allergenViolations: SafetyViolation[] = [];
  for (const item of items) {
    const res = findAllergenConflicts(item.dish, restrictions.allergens);
    if (res.unknownBlocked) {
      allergenViolations.push({
        code: "ALLERGEN_CONFLICT",
        dishId: item.dish.id,
        dishName: item.dish.name,
        message: `"${item.dish.name}" has unknown allergen data and is blocked.`,
        details: { reason: "ALLERGEN_UNKNOWN" }
      });
    } else if (res.conflicts.length > 0) {
      allergenViolations.push({
        code: "ALLERGEN_CONFLICT",
        dishId: item.dish.id,
        dishName: item.dish.name,
        message: `"${item.dish.name}" contains ${res.conflicts.join(", ")}.`,
        details: { conflicts: res.conflicts }
      });
    }
  }
  if (allergenViolations.length > 0) {
    violations.push(...allergenViolations);
    checks.push({
      name: "Allergens",
      status: "blocked",
      reasonCode: "ALLERGEN_CONFLICT",
      detail: allergenViolations.map((v) => v.message).join(" ")
    });
  } else {
    checks.push({
      name: "Allergens",
      status: "passed",
      detail:
        restrictions.allergens.length > 0
          ? `Clear of ${restrictions.allergens.join(", ")}.`
          : "No allergens configured."
    });
  }

  const hardBlocked =
    !restaurant ||
    items.length === 0 ||
    violations.some(
      (v) =>
        v.code === "RESTAURANT_CLOSED" ||
        v.code === "DIET_CONFLICT" ||
        v.code === "ALLERGEN_CONFLICT" ||
        v.code === "MULTI_RESTAURANT_CART"
    );

  // 4. Budget check (only enforced when a profile or session cap > 0 is set)
  const hasBudgetCap = restrictions.budget > 0;
  const overBudget = hasBudgetCap && total > restrictions.budget;
  const requiresBudgetAck = overBudget && !ackOverBudget;
  if (overBudget) {
    const v: SafetyViolation = {
      code: "OVER_BUDGET",
      message: `Order total ₹${total} exceeds your budget of ₹${restrictions.budget}. Explicit acknowledgement is required.`,
      details: { total, budget: restrictions.budget, acknowledged: ackOverBudget }
    };
    if (requiresBudgetAck) {
      violations.push(v);
    }
    checks.push({
      name: "Budget",
      status: ackOverBudget ? "passed" : "warning",
      reasonCode: "OVER_BUDGET",
      detail: ackOverBudget
        ? `₹${total} / ₹${restrictions.budget} (acknowledged)`
        : `₹${total} exceeds ₹${restrictions.budget} budget`
    });
  } else if (hasBudgetCap) {
    checks.push({
      name: "Budget",
      status: "passed",
      detail: `₹${total} within ₹${restrictions.budget} budget.`
    });
  }

  // 5. High-value check (> ₹2,000, separate explicit ack)
  const isHighValue = total > SAFETY_THRESHOLDS.highValueRupees;
  const requiresHighValueAck = isHighValue && !ackHighValue;
  if (isHighValue) {
    const v: SafetyViolation = {
      code: "HIGH_VALUE",
      message: `Order total ₹${total} is above ₹${SAFETY_THRESHOLDS.highValueRupees}. Separate explicit confirmation is required.`,
      details: { total, threshold: SAFETY_THRESHOLDS.highValueRupees, acknowledged: ackHighValue }
    };
    if (requiresHighValueAck) {
      violations.push(v);
    }
    checks.push({
      name: "High Value",
      status: ackHighValue ? "passed" : "warning",
      reasonCode: "HIGH_VALUE",
      detail: ackHighValue
        ? `Above ₹${SAFETY_THRESHOLDS.highValueRupees} (acknowledged)`
        : `Above ₹${SAFETY_THRESHOLDS.highValueRupees} requires extra confirmation`
    });
  } else {
    checks.push({
      name: "High Value",
      status: "passed",
      detail: `Under ₹${SAFETY_THRESHOLDS.highValueRupees} threshold.`
    });
  }

  const allowedToIssueConfirmation = !hardBlocked && !requiresBudgetAck && !requiresHighValueAck;

  return {
    allowedToIssueConfirmation,
    hardBlocked,
    requiresBudgetAck,
    requiresHighValueAck,
    subtotal,
    total,
    violations,
    checks
  };
}
