-- Quick lessons, XP and daily goals. Separate from the mastery engine on purpose: a tapped
-- multiple-choice answer is practice, not evidence that someone can write the code.
CREATE TABLE IF NOT EXISTS "game_events" (
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "ref" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "question_id" TEXT,
  "correct" BOOLEAN,
  "xp" INTEGER NOT NULL,
  "day_key" TEXT NOT NULL,
  "occurred_at" BIGINT NOT NULL,
  PRIMARY KEY ("user_id", "ref")
);

CREATE TABLE IF NOT EXISTS "lesson_sessions" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "mode" TEXT NOT NULL,
  "skill_id" TEXT,
  "question_ids" JSONB NOT NULL,
  "answered" JSONB NOT NULL,
  "combo" INTEGER NOT NULL DEFAULT 0,
  "best_combo" INTEGER NOT NULL DEFAULT 0,
  "started_at" BIGINT NOT NULL,
  "completed_at" BIGINT
);
CREATE INDEX IF NOT EXISTS "lesson_sessions_user_idx" ON "lesson_sessions" ("user_id", "completed_at");

CREATE TABLE IF NOT EXISTS "game_profile" (
  "user_id" TEXT PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "daily_goal" INTEGER NOT NULL
);

ALTER TABLE "game_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "lesson_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "game_profile" ENABLE ROW LEVEL SECURITY;
