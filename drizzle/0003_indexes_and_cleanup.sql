DROP INDEX IF EXISTS "timer_sessions_user_idx";

CREATE INDEX IF NOT EXISTS "sessions_expires_at_idx"
  ON "sessions" ("expires_at");

CREATE INDEX IF NOT EXISTS "rate_limit_counters_updated_at_idx"
  ON "rate_limit_counters" ("updated_at");

CREATE INDEX IF NOT EXISTS "timer_sessions_user_active_idx"
  ON "timer_sessions" ("user_id", "last_activity_at")
  WHERE "completed_at" IS NULL;

CREATE INDEX IF NOT EXISTS "timer_sessions_user_item_idx"
  ON "timer_sessions" ("user_id", "item_id");

CREATE INDEX IF NOT EXISTS "item_state_user_due_idx"
  ON "item_state" ("user_id", "due_ms");

CREATE INDEX IF NOT EXISTS "telemetry_user_type_idx"
  ON "telemetry_events" ("user_id", "event_type");
