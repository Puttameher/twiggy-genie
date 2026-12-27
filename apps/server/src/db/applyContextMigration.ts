import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config({ path: path.resolve(__dirname, "../../../../.env") });

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");

  const pool = new pg.Pool({ connectionString: url });
  try {
    await pool.query(`CREATE EXTENSION IF NOT EXISTS vector;`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS chat_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL DEFAULT 'Genie Chat',
        summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        gate_state_json JSONB NOT NULL DEFAULT '{"pendingConfirmationId":null,"sawOverBudgetWarning":false,"sawHighValueWarning":false}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    await pool.query(`
      ALTER TABLE chat_sessions
      ADD COLUMN IF NOT EXISTS gate_state_json JSONB NOT NULL DEFAULT '{"pendingConfirmationId":null,"sawOverBudgetWarning":false,"sawHighValueWarning":false}'::jsonb;
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS chat_sessions_user_idx ON chat_sessions(user_id, updated_at DESC);
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
        content TEXT NOT NULL,
        tool_trace_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        model_id TEXT,
        latency_ms INTEGER,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS chat_messages_session_idx ON chat_messages(session_id, created_at ASC);
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_memories (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        fact_text TEXT NOT NULL,
        category TEXT NOT NULL CHECK (category IN ('preference', 'order_habit', 'avoid')),
        source TEXT NOT NULL CHECK (source IN ('order', 'chat')),
        embedding vector(64) NOT NULL,
        search_tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', fact_text)) STORED,
        confidence DOUBLE PRECISION NOT NULL DEFAULT 0.8,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    // Add generated tsvector column if user_memories already existed from an earlier run
    await pool.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'user_memories' AND column_name = 'search_tsv'
        ) THEN
          ALTER TABLE user_memories
          ADD COLUMN search_tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', fact_text)) STORED;
        END IF;
      END $$;
    `);

    await pool.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS user_memories_unique ON user_memories(user_id, fact_text);
      CREATE INDEX IF NOT EXISTS user_memories_user_idx ON user_memories(user_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS user_memories_tsv_idx ON user_memories USING GIN (search_tsv);
      CREATE INDEX IF NOT EXISTS user_memories_vec_idx ON user_memories USING hnsw (embedding vector_cosine_ops);
    `);

    const ext = await pool.query(`SELECT extname, extversion FROM pg_extension WHERE extname = 'vector'`);
    const cols = await pool.query(`
      SELECT table_name, column_name
      FROM information_schema.columns
      WHERE table_name IN ('chat_sessions', 'chat_messages', 'user_memories')
      ORDER BY table_name, ordinal_position
    `);
    console.log("PGVECTOR:", ext.rows);
    console.log("SCHEMA_READY:", cols.rows.length, "columns across 3 context/Hybrid-RAG tables");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
