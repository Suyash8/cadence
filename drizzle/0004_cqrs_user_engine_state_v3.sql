-- PostgreSQL 16 CQRS + Binary-Packed Schema v3 (Supabase Free-Tier Optimized: < 28 KB/user)
CREATE TABLE IF NOT EXISTS user_engine_state_v3 (
  user_id              TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  state_version        INTEGER NOT NULL DEFAULT 1,
  skill_blob_3840b     BYTEA NOT NULL,
  ml_weights_blob      BYTEA NOT NULL,
  streak_days          SMALLINT NOT NULL DEFAULT 0,
  confirmed_count      SMALLINT NOT NULL DEFAULT 0,
  overall_mastery_bp   SMALLINT NOT NULL DEFAULT 0,
  starting_floor_band  SMALLINT NOT NULL DEFAULT 2,
  explanation_depth    SMALLINT NOT NULL DEFAULT 1,
  target_company_code  SMALLINT NOT NULL DEFAULT 0,
  today_plan_compact   JSONB NOT NULL DEFAULT '{}'::jsonb,
  recent_failures_top8 JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at           BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS attempt_ledger_v3 (
  id                   BIGSERIAL PRIMARY KEY,
  user_id              TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_event_id      TEXT NOT NULL,
  node_slot            SMALLINT NOT NULL,
  item_hash            INTEGER NOT NULL,
  outcome_flags        SMALLINT NOT NULL,
  elapsed_sec          SMALLINT NOT NULL,
  pre_pred_bp          SMALLINT NOT NULL,
  occurred_at          BIGINT NOT NULL,
  UNIQUE (user_id, client_event_id)
);

CREATE INDEX IF NOT EXISTS idx_attempt_ledger_user_time
  ON attempt_ledger_v3 (user_id, occurred_at DESC);
