-- 0006_quota_reset.sql — BUG-08 & BUG-09: Monthly AI/Prompt quota rollover & daily drill cap
ALTER TABLE user_entitlements ADD COLUMN IF NOT EXISTS quota_period_key TEXT NOT NULL DEFAULT '';
ALTER TABLE user_entitlements ADD COLUMN IF NOT EXISTS drills_today INTEGER NOT NULL DEFAULT 0;
ALTER TABLE user_entitlements ADD COLUMN IF NOT EXISTS drills_reset_date TEXT NOT NULL DEFAULT '';
