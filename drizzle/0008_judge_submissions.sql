-- 0008_judge_submissions.sql — Server-side judge submission records for tamper-proof evidence tiers
CREATE TABLE IF NOT EXISTS "judge_submissions" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "item_id" TEXT NOT NULL,
  "language" TEXT NOT NULL,
  "verdict" TEXT NOT NULL,
  "passed_cases" INTEGER NOT NULL DEFAULT 0,
  "total_cases" INTEGER NOT NULL DEFAULT 0,
  "runtime_ms" INTEGER NOT NULL DEFAULT 0,
  "hints_used" INTEGER NOT NULL DEFAULT 0,
  "timed" BOOLEAN NOT NULL DEFAULT FALSE,
  "timer_session_id" TEXT,
  "code_sha256" TEXT NOT NULL DEFAULT '',
  "verified" BOOLEAN NOT NULL DEFAULT FALSE,
  "failure_summary" TEXT,
  "attempt_event_id" TEXT,
  "created_at" BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_judge_submissions_user_item_created"
  ON "judge_submissions" ("user_id", "item_id", "created_at" DESC);

CREATE UNIQUE INDEX IF NOT EXISTS "idx_judge_submissions_user_attempt"
  ON "judge_submissions" ("user_id", "attempt_event_id")
  WHERE "attempt_event_id" IS NOT NULL;
