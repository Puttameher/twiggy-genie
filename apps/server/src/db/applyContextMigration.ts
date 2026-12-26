import "dotenv/config";
import pg from "pg";

const MIGRATION_SQL = `
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS chat_sessions (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'Genie Chat',
  summary_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_sessions_user_idx ON chat_sessions(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS chat_messages (
  id text PRIMARY KEY,
  session_id text NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL,
  content text NOT NULL,
  tool_trace_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  model_id text,
  latency_ms integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_messages_session_idx ON chat_messages(session_id, created_at ASC);

CREATE TABLE IF NOT EXISTS user_memories (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fact_text text NOT NULL,
  category text NOT NULL DEFAULT 'preference',
  source text NOT NULL DEFAULT 'chat',
  embedding vector(64) NOT NULL,
  confidence double precision NOT NULL DEFAULT 0.8,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_memories_user_idx ON user_memories(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS user_memories_user_fact_unique ON user_memories(user_id, fact_text);
`;

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(MIGRATION_SQL);
    const ext = await client.query("SELECT extname, extversion FROM pg_extension WHERE extname = 'vector'");
    const tables = await client.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename IN ('chat_sessions','chat_messages','user_memories') ORDER BY tablename"
    );
    console.log("PGVECTOR:", ext.rows);
    console.log("CONTEXT_TABLES:", tables.rows.map((r) => r.tablename));
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("Context migration failed:", err);
  process.exit(1);
});
