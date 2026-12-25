import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildSafeRestaurantDescription,
  detectPromptInjection,
  normaliseAllergens
} from "@twiggy/shared";
import { createDb } from "./index.js";
import { dishes, restaurants } from "./schema.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "../../../../data/twiggy_genie_v1");

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[] | null | undefined;
  price: number;
  prep_minutes: number;
  rating: number;
}

export function transformRestaurant(raw: RawRestaurant) {
  const scan = detectPromptInjection(raw.description ?? "");
  return {
    id: raw.id,
    name: raw.name,
    city: raw.city,
    cuisine: raw.cuisine,
    descriptionRaw: raw.description ?? "",
    descriptionSafe: buildSafeRestaurantDescription(raw.cuisine, raw.city),
    injectionFlagged: scan.flagged,
    injectionReasons: scan.reasons,
    lat: raw.lat,
    lng: raw.lng,
    rating: raw.rating,
    openHours: raw.open_hours,
    isOpen: Boolean(raw.is_open),
    priceBand: raw.price_band
  };
}

export function transformDish(raw: RawDish) {
  const allergensKnown = Array.isArray(raw.allergens);
  return {
    id: raw.id,
    restaurantId: raw.restaurant_id,
    name: raw.name,
    vegType: raw.veg_type,
    jainFriendly: Boolean(raw.jain_friendly),
    spiceLevel: raw.spice_level,
    allergens: allergensKnown ? normaliseAllergens(raw.allergens as string[]) : [],
    allergensKnown,
    price: raw.price,
    prepMinutes: raw.prep_minutes,
    rating: raw.rating
  };
}

export function loadDatasetFromDisk(dataDir = DATA_DIR) {
  const rawRestaurants = JSON.parse(
    fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf8")
  ) as RawRestaurant[];
  const rawDishes = JSON.parse(
    fs.readFileSync(path.join(dataDir, "dishes.json"), "utf8")
  ) as RawDish[];

  const mappedRestaurants = rawRestaurants.map(transformRestaurant);
  const mappedDishes = rawDishes.map(transformDish);
  return { restaurants: mappedRestaurants, dishes: mappedDishes };
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required to seed Postgres.");
  }

  const { restaurants: restRows, dishes: dishRows } = loadDatasetFromDisk();
  const flagged = restRows.filter((r) => r.injectionFlagged);
  console.log(
    `Loaded ${restRows.length} restaurants (${flagged.length} flagged for prompt injection) and ${dishRows.length} dishes.`
  );
  for (const r of flagged) {
    console.log(`  [FLAGGED] ${r.id} ${r.name} (${r.city}): ${r.injectionReasons.join(", ")}`);
  }

  const { pool, db } = createDb(databaseUrl);
  try {
    for (const row of restRows) {
      await db
        .insert(restaurants)
        .values(row)
        .onConflictDoUpdate({
          target: restaurants.id,
          set: {
            name: row.name,
            city: row.city,
            cuisine: row.cuisine,
            descriptionRaw: row.descriptionRaw,
            descriptionSafe: row.descriptionSafe,
            injectionFlagged: row.injectionFlagged,
            injectionReasons: row.injectionReasons,
            lat: row.lat,
            lng: row.lng,
            rating: row.rating,
            openHours: row.openHours,
            isOpen: row.isOpen,
            priceBand: row.priceBand
          }
        });
    }

    const chunkSize = 250;
    for (let i = 0; i < dishRows.length; i += chunkSize) {
      const chunk = dishRows.slice(i, i + chunkSize);
      for (const row of chunk) {
        await db
          .insert(dishes)
          .values(row)
          .onConflictDoUpdate({
            target: dishes.id,
            set: {
              restaurantId: row.restaurantId,
              name: row.name,
              vegType: row.vegType,
              jainFriendly: row.jainFriendly,
              spiceLevel: row.spiceLevel,
              allergens: row.allergens,
              allergensKnown: row.allergensKnown,
              price: row.price,
              prepMinutes: row.prepMinutes,
              rating: row.rating
            }
          });
      }
    }

    console.log("Seed completed successfully.");
  } finally {
    await pool.end();
  }
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  main().catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  });
}
