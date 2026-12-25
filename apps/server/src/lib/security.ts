import bcrypt from "bcryptjs";
import crypto from "node:crypto";

const BCRYPT_ROUNDS = 10;

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(9).toString("base64url")}`;
}

export function generateBearerToken(): string {
  return `twg_${crypto.randomBytes(32).toString("base64url")}`;
}

export function generateConfirmationId(): string {
  return `cfm_${crypto.randomBytes(24).toString("base64url")}`;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function hashToken(token: string, pepper = process.env.TOKEN_PEPPER ?? "twiggy-dev-pepper"): string {
  return crypto
    .createHmac("sha256", pepper)
    .update(token, "utf8")
    .digest("hex");
}

export function safeCompareHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Deterministic hash of the exact cart contents, restaurant, and sorted items.
 * Used to bind confirmation IDs to the exact previewed cart so stale IDs fail.
 */
export function computeCartHash(input: {
  restaurantId: string | null;
  items: Array<{ dishId: string; quantity: number; unitPrice: number }>;
  effectiveAllergens: string[];
  effectiveDiet: string;
}): string {
  const canonical = {
    restaurantId: input.restaurantId,
    items: [...input.items]
      .sort((a, b) => a.dishId.localeCompare(b.dishId))
      .map((i) => ({ dishId: i.dishId, quantity: i.quantity, unitPrice: i.unitPrice })),
    effectiveAllergens: [...input.effectiveAllergens].sort(),
    effectiveDiet: input.effectiveDiet
  };
  return crypto.createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
