-- drizzle/0007_billing_atomicity_and_intents.sql
-- Fixes P0-01 (double stacking & duplicate invoices), P0-03 (cancel at period end), P1 (provider_customer_id index)
ALTER TABLE user_entitlements ADD COLUMN IF NOT EXISTS cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_user_entitlements_provider_customer ON user_entitlements(provider_customer_id);

-- Enforce 1 invoice & 1 entitlement credit per underlying provider payment
CREATE UNIQUE INDEX IF NOT EXISTS uq_billing_invoices_provider_payment
  ON billing_invoices(provider, provider_payment_id);

-- Server-side source of truth for initiated checkouts (never trust webhook notes blindly)
CREATE TABLE IF NOT EXISTS checkout_intents (
  intent_id        TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider         TEXT NOT NULL CHECK (provider IN ('razorpay', 'stripe')),
  tier             TEXT NOT NULL CHECK (tier IN ('pro', 'elite')),
  billing_cycle    TEXT NOT NULL CHECK (billing_cycle IN ('monthly', 'sprint_90d', 'yearly')),
  currency         TEXT NOT NULL CHECK (currency IN ('INR', 'USD')),
  expected_minor   INTEGER NOT NULL,
  buyer_gstin      TEXT,
  status           TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'paid', 'refunded', 'expired')),
  created_at       BIGINT NOT NULL
);
