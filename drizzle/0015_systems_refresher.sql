-- 10-Week Systems, C++ & Linux Refresher standalone persistence (0015).
-- Isolated from the core DAG mastery engine so pass-odds and FSRS cards stay untouched.
CREATE TABLE IF NOT EXISTS "refresher_state" (
  "user_id" TEXT PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "topics_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "labs_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "dsa_counts_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "daily_loop_day" TEXT NOT NULL DEFAULT '',
  "daily_loop_steps_json" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "tomorrow_first_task" TEXT NOT NULL DEFAULT '',
  "seeded_misconceptions" BOOLEAN NOT NULL DEFAULT FALSE,
  "updated_at" BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS "refresher_misconceptions" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "module_id" TEXT NOT NULL,
  "topic_id" TEXT,
  "thought" TEXT NOT NULL,
  "reality" TEXT NOT NULL,
  "fix" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'manual',
  "created_at" BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS "refresher_misconceptions_user_idx"
  ON "refresher_misconceptions" ("user_id", "created_at");

CREATE TABLE IF NOT EXISTS "refresher_ai_threads" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "mode" TEXT NOT NULL,
  "target_id" TEXT NOT NULL,
  "prompt_summary" TEXT NOT NULL,
  "response_json" JSONB NOT NULL,
  "created_at" BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS "refresher_ai_threads_user_idx"
  ON "refresher_ai_threads" ("user_id", "created_at");

ALTER TABLE "refresher_state" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "refresher_misconceptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "refresher_ai_threads" ENABLE ROW LEVEL SECURITY;
