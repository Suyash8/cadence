import Link from "next/link";

export default function RefundPolicyPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-16 text-[var(--text-ink)]">
      <div className="mb-8 flex items-center justify-between border-b border-[var(--border-hairline)] pb-4">
        <Link href="/" className="font-mono text-sm font-semibold text-[var(--text-ink)] no-underline">
          Cadence
        </Link>
        <Link href="/pricing" className="text-sm text-[var(--brand-text)] no-underline hover:underline">
          Back to Pricing
        </Link>
      </div>
      <h1 className="type-h1 mb-2">Refund &amp; Cancellation Policy</h1>
      <p className="mb-8 font-mono text-xs text-[var(--text-muted)]">
        Effective Date: December 20, 2026 · Cadence Labs Technologies Pvt. Ltd.
      </p>
      <div className="space-y-6 text-sm leading-relaxed text-[var(--text-secondary)]">
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">1. Monthly &amp; Yearly Subscriptions</h2>
          <p>
            You can cancel auto-renewal anytime in one click from Billing Settings. Access continues
            through the end of your current paid billing period. Yearly plans are eligible for a
            full refund within 7 calendar days of purchase.
          </p>
        </section>
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">2. Prepaid 90-Day UPI Sprint Passes</h2>
          <p>
            Prepaid 90-day passes do not auto-renew. Full refunds are honored within 48 hours of
            purchase if fewer than 3 direct AI generations have been consumed.
          </p>
        </section>
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">3. Processing Timeline</h2>
          <p>
            Approved refunds are issued back to the original payment method (UPI/card) within 5–7
            business days. Once a refund is processed, paid access ends immediately at the refund
            timestamp while your solved history and notes remain readable on Starter. To request a
            refund, email billing@cadencelabs.in with your receipt or invoice ID.
          </p>
        </section>
      </div>
    </main>
  );
}
