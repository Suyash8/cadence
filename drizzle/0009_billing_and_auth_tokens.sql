-- 0009_billing_and_auth_tokens.sql — Atomic invoice uniqueness + password reset & email verification tokens
CREATE UNIQUE INDEX IF NOT EXISTS "idx_billing_invoices_provider_payment_uidx"
  ON "billing_invoices" ("provider", "provider_payment_id");

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "email_verified_at" BIGINT;

CREATE TABLE IF NOT EXISTS "auth_tokens" (
  "token_hash" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "purpose" TEXT NOT NULL,
  "expires_at" BIGINT NOT NULL,
  "used_at" BIGINT,
  "created_at" BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_auth_tokens_user_purpose"
  ON "auth_tokens" ("user_id", "purpose");
