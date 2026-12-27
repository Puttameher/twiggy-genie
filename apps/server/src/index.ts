import "dotenv/config";
import { ContextEngineStore } from "./agent/contextEngine.js";
import { createApp } from "./app.js";
import { createDb } from "./db/index.js";
import { PostgresCommerceStore } from "./db/postgresStore.js";
import { CommerceService } from "./services/commerceService.js";

const PORT = Number(process.env.PORT ?? "4000");
const DATABASE_URL = process.env.DATABASE_URL;

if (!DATABASE_URL) {
  console.error("DATABASE_URL is required to start the Twiggy Genie server.");
  process.exit(1);
}

const { pool, db } = createDb(DATABASE_URL);
const store = new PostgresCommerceStore(db);
const contextStore = new ContextEngineStore(pool);
const service = new CommerceService(store, {
  demoSpeed: Number(process.env.DEMO_ORDER_SPEED ?? "1"),
  tokenPepper: process.env.TOKEN_PEPPER
});

const app = createApp(service, {
  appOrigin: process.env.APP_ORIGIN,
  contextStore
});

const server = app.listen(PORT, () => {
  console.log(`Twiggy Genie server listening on http://localhost:${PORT}`);
  console.log(`  REST API: http://localhost:${PORT}/api`);
  console.log(`  MCP HTTP: http://localhost:${PORT}/mcp`);
  console.log(`  Health:   http://localhost:${PORT}/health`);
});

async function shutdown() {
  server.close();
  await pool.end();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
