DROP INDEX IF EXISTS "engine_decisions_user_seq_idx";

CREATE UNIQUE INDEX IF NOT EXISTS "engine_decisions_user_seq_uidx"
  ON "engine_decisions" ("user_id", "seq");

CREATE INDEX IF NOT EXISTS "timer_sessions_user_id_idx"
  ON "timer_sessions" ("user_id", "id");
