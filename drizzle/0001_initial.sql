CREATE TABLE IF NOT EXISTS "schema_migrations" (
  "version" TEXT PRIMARY KEY,
  "applied_at" BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS "users" (
  "id" TEXT PRIMARY KEY,
  "email" TEXT NOT NULL UNIQUE,
  "password_hash" TEXT NOT NULL,
  "target_language" TEXT NOT NULL DEFAULT 'python',
  "track_id" TEXT NOT NULL DEFAULT 'systems-backend',
  "loop_profile_id" TEXT NOT NULL DEFAULT 'standard-swe-loop',
  "sprint_days" INTEGER NOT NULL DEFAULT 15,
  "sprint_daily_minutes" INTEGER NOT NULL DEFAULT 120,
  "maintenance_daily_minutes" INTEGER NOT NULL DEFAULT 60,
  "timezone" TEXT NOT NULL DEFAULT 'UTC',
  "rollover_hour" INTEGER NOT NULL DEFAULT 4,
  "leetcode_username" TEXT,
  "onboarding_completed" BOOLEAN NOT NULL DEFAULT FALSE,
  "created_at" BIGINT NOT NULL,
  "updated_at" BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS "sessions" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "token_hash" TEXT NOT NULL UNIQUE,
  "csrf_token" TEXT NOT NULL,
  "created_at" BIGINT NOT NULL,
  "last_seen_at" BIGINT NOT NULL,
  "expires_at" BIGINT NOT NULL,
  "absolute_expires_at" BIGINT NOT NULL,
  "revoked_at" BIGINT
);

CREATE INDEX IF NOT EXISTS "sessions_user_id_idx" ON "sessions" ("user_id");

CREATE TABLE IF NOT EXISTS "rate_limit_counters" (
  "key" TEXT PRIMARY KEY,
  "failures" INTEGER NOT NULL DEFAULT 0,
  "window_start_ms" BIGINT NOT NULL,
  "blocked_until_ms" BIGINT NOT NULL DEFAULT 0,
  "updated_at" BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS "telemetry_events" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "event_seq" INTEGER NOT NULL,
  "client_event_id" TEXT NOT NULL,
  "event_type" TEXT NOT NULL,
  "payload_json" JSONB NOT NULL,
  "engine_version" TEXT NOT NULL,
  "occurred_at" BIGINT NOT NULL,
  "recorded_at" BIGINT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "telemetry_user_seq_idx" ON "telemetry_events" ("user_id", "event_seq");
CREATE UNIQUE INDEX IF NOT EXISTS "telemetry_user_client_id_idx" ON "telemetry_events" ("user_id", "client_event_id");

CREATE TABLE IF NOT EXISTS "skill_state" (
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "subskill_id" TEXT NOT NULL,
  "elo" DOUBLE PRECISION NOT NULL,
  "sigma" DOUBLE PRECISION NOT NULL,
  "p_mastery" DOUBLE PRECISION NOT NULL,
  "distinct_archetypes" JSONB NOT NULL,
  "seen_archetypes" JSONB NOT NULL,
  "counted_solves" INTEGER NOT NULL,
  "assisted_solves" INTEGER NOT NULL,
  "earliest_counted_solve_at" BIGINT,
  "latest_counted_solve_at" BIGINT,
  "last_evidence_at" BIGINT,
  "consecutive_easy_fails" INTEGER NOT NULL,
  "verification_state" TEXT NOT NULL,
  "skill_retrievability" DOUBLE PRECISION NOT NULL,
  "remedial_flagged" BOOLEAN NOT NULL,
  PRIMARY KEY ("user_id", "subskill_id")
);

CREATE TABLE IF NOT EXISTS "item_state" (
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "item_id" TEXT NOT NULL,
  "subskills" JSONB NOT NULL,
  "stability" DOUBLE PRECISION NOT NULL,
  "difficulty" DOUBLE PRECISION NOT NULL,
  "elapsed_days" INTEGER NOT NULL,
  "scheduled_days" INTEGER NOT NULL,
  "reps" INTEGER NOT NULL,
  "lapses" INTEGER NOT NULL,
  "state" TEXT NOT NULL,
  "last_review_ms" BIGINT,
  "due_ms" BIGINT NOT NULL,
  PRIMARY KEY ("user_id", "item_id")
);

CREATE TABLE IF NOT EXISTS "plan_days" (
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "local_date" TEXT NOT NULL,
  "day_number" INTEGER NOT NULL,
  "phase" TEXT NOT NULL,
  "planned_minutes" INTEGER NOT NULL,
  "completed_minutes" INTEGER NOT NULL,
  "throttle_percent" INTEGER NOT NULL,
  "is_recovery_day" BOOLEAN NOT NULL,
  "blocks_json" JSONB NOT NULL,
  "items_json" JSONB NOT NULL,
  "closed" BOOLEAN NOT NULL,
  "slipped" BOOLEAN NOT NULL,
  "pull_forward_count" INTEGER NOT NULL,
  PRIMARY KEY ("user_id", "local_date")
);

CREATE TABLE IF NOT EXISTS "profile_snapshot" (
  "user_id" TEXT PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "state_version" INTEGER NOT NULL,
  "engine_version" TEXT NOT NULL,
  "consecutive_slips" INTEGER NOT NULL,
  "throttle_percent" INTEGER NOT NULL,
  "sprint_day_counter" INTEGER NOT NULL,
  "last_active_local_date" TEXT,
  "carry_over_json" JSONB NOT NULL,
  "probe_queue_json" JSONB NOT NULL,
  "pair_probe_timestamps_json" JSONB NOT NULL,
  "subskill_probe_timestamps_json" JSONB NOT NULL,
  "daily_probe_counts_json" JSONB NOT NULL,
  "plan_hints_json" JSONB NOT NULL,
  "updated_at" BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS "engine_decisions" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "seq" INTEGER NOT NULL,
  "timestamp" BIGINT NOT NULL,
  "trigger_event_id" TEXT NOT NULL,
  "rule_name" TEXT NOT NULL,
  "inputs_json" JSONB NOT NULL,
  "action_taken" TEXT NOT NULL,
  "explanation" TEXT NOT NULL,
  "engine_version" TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS "engine_decisions_user_seq_idx" ON "engine_decisions" ("user_id", "seq");

CREATE TABLE IF NOT EXISTS "bridge_requests" (
  "prompt_id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "trigger" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "created_at" BIGINT NOT NULL,
  "expires_at" BIGINT NOT NULL,
  "dismissed_at" BIGINT
);

CREATE INDEX IF NOT EXISTS "bridge_requests_user_idx" ON "bridge_requests" ("user_id");

CREATE TABLE IF NOT EXISTS "user_content_nodes" (
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "node_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "domain" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "prerequisites" JSONB NOT NULL,
  "aliases" JSONB NOT NULL,
  "created_at" BIGINT NOT NULL,
  PRIMARY KEY ("user_id", "node_id")
);

CREATE TABLE IF NOT EXISTS "user_content_edges" (
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "from_prereq_id" TEXT NOT NULL,
  "to_node_id" TEXT NOT NULL,
  "created_at" BIGINT NOT NULL,
  PRIMARY KEY ("user_id", "from_prereq_id", "to_node_id")
);

CREATE TABLE IF NOT EXISTS "user_content_items" (
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "item_id" TEXT NOT NULL,
  "domain" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "url" TEXT,
  "subskills" JSONB NOT NULL,
  "archetype" TEXT NOT NULL,
  "difficulty_elo" INTEGER NOT NULL,
  "par_minutes" INTEGER NOT NULL,
  "tags" JSONB NOT NULL,
  "notes" TEXT,
  "created_at" BIGINT NOT NULL,
  PRIMARY KEY ("user_id", "item_id")
);

CREATE TABLE IF NOT EXISTS "user_content_cards" (
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "card_id" TEXT NOT NULL,
  "subskill_id" TEXT NOT NULL,
  "prompt" TEXT NOT NULL,
  "answer" TEXT NOT NULL,
  "created_at" BIGINT NOT NULL,
  PRIMARY KEY ("user_id", "card_id")
);

CREATE TABLE IF NOT EXISTS "flagged_items" (
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "item_id" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "created_at" BIGINT NOT NULL,
  PRIMARY KEY ("user_id", "item_id")
);

CREATE TABLE IF NOT EXISTS "timer_sessions" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "item_id" TEXT NOT NULL,
  "current_phase" TEXT NOT NULL,
  "phase_started_at" BIGINT NOT NULL,
  "paused_at" BIGINT,
  "accumulated_think_ms" INTEGER NOT NULL DEFAULT 0,
  "accumulated_code_ms" INTEGER NOT NULL DEFAULT 0,
  "accumulated_debug_ms" INTEGER NOT NULL DEFAULT 0,
  "last_activity_at" BIGINT NOT NULL,
  "idle_gap_count" INTEGER NOT NULL DEFAULT 0,
  "completed_at" BIGINT
);

CREATE INDEX IF NOT EXISTS "timer_sessions_user_idx" ON "timer_sessions" ("user_id");
