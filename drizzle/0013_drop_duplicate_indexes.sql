-- 0007 and 0009 created the same unique index under two names; the schema declares the second.
DROP INDEX IF EXISTS uq_billing_invoices_provider_payment;
