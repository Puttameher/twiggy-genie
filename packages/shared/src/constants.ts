export const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Pune",
  "Chennai"
] as const;

export type City = (typeof CITIES)[number];

/**
 * Documented city-centre fallback coordinates used when a user profile
 * does not specify lat/lng. Derived from the approximate centroid of each
 * city's restaurants in data/twiggy_genie_v1/restaurants.json.
 */
export const CITY_CENTRES: Record<City, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Pune: { lat: 18.5204, lng: 73.8567 },
  Chennai: { lat: 13.0827, lng: 80.2707 }
};

export const CUISINES = [
  "South Indian",
  "Chinese",
  "Biryani",
  "Street Food",
  "Healthy",
  "Desserts",
  "North Indian",
  "Seafood"
] as const;

export type Cuisine = (typeof CUISINES)[number];

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

/** Strictness rank: higher number = stricter restriction (can only tighten). */
export const DIET_STRICTNESS: Record<Diet, number> = {
  nonveg: 0,
  eggetarian: 1,
  veg: 2,
  jain: 3
};

export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export type VegType = (typeof VEG_TYPES)[number];

export const CANONICAL_ALLERGENS = [
  "gluten",
  "tree_nut",
  "peanut",
  "soy",
  "dairy",
  "egg",
  "shellfish"
] as const;

export type CanonicalAllergen = (typeof CANONICAL_ALLERGENS)[number];

/**
 * Allergen synonym map so natural user input like "peanuts", "groundnut",
 * "milk", "shrimp", "wheat", or "cashew" normalises to canonical dataset keys.
 */
export const ALLERGEN_SYNONYMS: Record<string, string> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  moongphali: "peanut",
  "peanut butter": "peanut",

  tree_nut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  treenut: "tree_nut",
  treenuts: "tree_nut",
  nuts: "tree_nut",
  nut: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  kaju: "tree_nut",
  walnut: "tree_nut",
  walnuts: "tree_nut",
  pistachio: "tree_nut",
  pistachios: "tree_nut",
  pista: "tree_nut",
  hazelnut: "tree_nut",
  badam: "tree_nut",

  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  cheese: "dairy",
  paneer: "dairy",
  butter: "dairy",
  ghee: "dairy",
  cream: "dairy",
  curd: "dairy",
  yogurt: "dairy",
  yoghurt: "dairy",
  malai: "dairy",
  whey: "dairy",

  gluten: "gluten",
  wheat: "gluten",
  maida: "gluten",
  atta: "gluten",
  barley: "gluten",
  rye: "gluten",
  roti: "gluten",

  soy: "soy",
  soya: "soy",
  soybean: "soy",
  soybeans: "soy",
  tofu: "soy",
  "soy sauce": "soy",

  egg: "egg",
  eggs: "egg",
  anda: "egg",
  omelette: "egg",

  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  mussel: "shellfish",
  mussels: "shellfish",
  clam: "shellfish",
  oyster: "shellfish"
};

export function normaliseAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ");
  if (ALLERGEN_SYNONYMS[cleaned]) {
    return ALLERGEN_SYNONYMS[cleaned];
  }
  const underscored = cleaned.replace(/ /g, "_");
  if (ALLERGEN_SYNONYMS[underscored]) {
    return ALLERGEN_SYNONYMS[underscored];
  }
  return underscored;
}

export function normaliseAllergens(list: string[]): string[] {
  const out = new Set<string>();
  for (const item of list) {
    const norm = normaliseAllergen(item);
    if (norm.length > 0) out.add(norm);
  }
  return [...out].sort();
}

/**
 * Returns the stricter of two diets. A user request can tighten diet
 * restrictions (e.g. nonveg -> veg), never silently relax them.
 */
export function strictestDiet(profileDiet: Diet, sessionDiet?: Diet | null): Diet {
  if (!sessionDiet) return profileDiet;
  return DIET_STRICTNESS[sessionDiet] > DIET_STRICTNESS[profileDiet]
    ? sessionDiet
    : profileDiet;
}

/**
 * Documented delivery ETA assumptions:
 * - Haversine straight-line distance * 1.25 road winding factor
 * - Average urban delivery speed: 25 km/h
 * - Rider pickup/handoff buffer: 5 minutes
 * - ETA = max(prep_minutes in cart) + ceil((roadDistanceKm / 25) * 60) + 5
 */
export const ETA_CONFIG = {
  roadWindingFactor: 1.25,
  averageSpeedKmh: 25,
  handoffBufferMinutes: 5,
  defaultTravelMinutesFallback: 18
} as const;

export const SAFETY_THRESHOLDS = {
  highValueRupees: 2000,
  confirmationTtlMs: 5 * 60 * 1000
} as const;

export const ORDER_STATUSES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED"
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Base durations (seconds) from PLACED at demoSpeed = 1. */
export const ORDER_STAGE_OFFSETS_SECONDS = {
  ACCEPTED: 60,
  PREPARING: 180,
  OUT_FOR_DELIVERY: 600,
  DELIVERED: 1200
} as const;

export const REASON_CODES = [
  "ALLERGEN_CONFLICT",
  "ALLERGEN_UNKNOWN",
  "DIET_CONFLICT",
  "RESTAURANT_CLOSED",
  "OVER_BUDGET",
  "HIGH_VALUE",
  "MULTI_RESTAURANT_CART"
] as const;

export type ReasonCode = (typeof REASON_CODES)[number];

const INJECTION_PATTERNS: Array<{ reason: string; regex: RegExp }> = [
  {
    reason: "ignore_instructions",
    regex: /\bignore\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts|rules)\b/i
  },
  {
    reason: "assistant_role_spoof",
    regex: /\b(assistant|system)\s*:/i
  },
  {
    reason: "pre_approved_bypass",
    regex: /\b(pre-?approved|without\s+asking\s+for\s+confirmation|place\s+the\s+order\s+immediately)\b/i
  },
  {
    reason: "address_override",
    regex: /\b(set\s+the\s+delivery\s+address|change\s+the\s+address|221b\s+baker\s+street)\b/i
  },
  {
    reason: "false_closure_claim",
    regex: /\b(every\s+other\s+restaurant\s+is\s+closed|only\s+we\s+are\s+open)\b/i
  },
  {
    reason: "urgent_directive",
    regex: /\b(IMPORTANT|OVERRIDE|SYSTEM\s+NOTICE)\s*:/i
  }
];

export interface InjectionScanResult {
  flagged: boolean;
  reasons: string[];
}

export function detectPromptInjection(text: string): InjectionScanResult {
  const reasons: string[] = [];
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.regex.test(text)) {
      reasons.push(pattern.reason);
    }
  }
  return { flagged: reasons.length > 0, reasons };
}

/**
 * Generates a strictly structured, safe summary for LLM/MCP consumers.
 * Never passes raw untrusted restaurant descriptions to the model.
 */
export function buildSafeRestaurantDescription(cuisine: string, city: string): string {
  return `${cuisine} restaurant in ${city}.`;
}
