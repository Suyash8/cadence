-- 0010_signup_trial.sql — 14-day Pro signup trial, stored on the entitlement row
-- Trial state lives on user_entitlements (never a cookie or localStorage), so clearing a
-- browser cannot re-earn it. trial_consumed_at is set once at grant and never cleared.
ALTER TABLE "user_entitlements"
  ADD COLUMN IF NOT EXISTS "trial_started_at" BIGINT;

ALTER TABLE "user_entitlements"
  ADD COLUMN IF NOT EXISTS "trial_ends_at" BIGINT;

ALTER TABLE "user_entitlements"
  ADD COLUMN IF NOT EXISTS "trial_consumed_at" BIGINT;
