import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.js";

const { Pool } = pg;

export function createDb(databaseUrl: string) {
  const pool = new Pool({
    connectionString: databaseUrl,
    max: 10
  });
  const db = drizzle(pool, { schema });
  return { pool, db };
}

export type TwiggyDb = ReturnType<typeof createDb>["db"];
