-- 0005_commercial_billing_entitlements.sql
-- Volume IV: Commercial 3-Tier Entitlements, Dual-Rail Webhooks (Razorpay UPI + Stripe), GST Invoices

CREATE TABLE IF NOT EXISTS user_entitlements (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  tier TEXT NOT NULL DEFAULT 'starter', -- 'starter' | 'pro' | 'elite'
  status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'past_due' | 'grace_period' | 'canceled'
  billing_rail TEXT NOT NULL DEFAULT 'none', -- 'none' | 'razorpay_upi_autopay' | 'razorpay_upi_prepaid' | 'stripe_global'
  billing_cycle TEXT NOT NULL DEFAULT 'none', -- 'none' | 'monthly' | 'sprint_90d' | 'yearly'
  currency TEXT NOT NULL DEFAULT 'INR', -- 'INR' | 'USD'
  provider_customer_id TEXT,
  provider_subscription_id TEXT,
  current_period_start BIGINT,
  current_period_end BIGINT,
  grace_period_ends_at BIGINT,
  ai_generations_used INTEGER NOT NULL DEFAULT 0,
  ai_generations_limit INTEGER NOT NULL DEFAULT 0,
  chopped_prompts_used INTEGER NOT NULL DEFAULT 0,
  remote_runs_today INTEGER NOT NULL DEFAULT 0,
  remote_runs_reset_date TEXT NOT NULL DEFAULT '',
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_entitlements_tier_status
  ON user_entitlements (tier, status);

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  event_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL, -- 'razorpay' | 'stripe'
  event_type TEXT NOT NULL,
  payload_sha256 TEXT NOT NULL,
  user_id TEXT,
  processed_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payment_webhook_provider_time
  ON payment_webhook_events (provider, processed_at DESC);

CREATE TABLE IF NOT EXISTS billing_invoices (
  invoice_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL, -- 'razorpay' | 'stripe'
  provider_payment_id TEXT NOT NULL,
  tier TEXT NOT NULL,
  billing_cycle TEXT NOT NULL,
  currency TEXT NOT NULL, -- 'INR' | 'USD'
  subtotal_minor INTEGER NOT NULL,
  gst_minor INTEGER NOT NULL DEFAULT 0,
  total_minor INTEGER NOT NULL,
  sac_code TEXT NOT NULL DEFAULT '999293',
  buyer_gstin TEXT,
  status TEXT NOT NULL DEFAULT 'paid',
  issued_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_billing_invoices_user_issued
  ON billing_invoices (user_id, issued_at DESC);
