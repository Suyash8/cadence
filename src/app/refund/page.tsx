import Link from "next/link";

export default function RefundPolicyPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-16 text-[var(--text-ink)]">
      <div className="mb-8 flex items-center justify-between border-b border-[var(--border-hairline)] pb-4">
        <Link href="/" className="font-mono text-sm font-semibold text-[var(--text-ink)] no-underline">
          Cadence
        </Link>
        <Link href="/pricing" className="text-sm text-[var(--brand-text)] no-underline hover:underline">
          Pricing
        </Link>
      </div>
      <h1 className="type-h1 mb-2">Refunds and cancellation</h1>
      <p className="mb-8 font-mono text-xs text-[var(--text-muted)]">
        Effective 20 Dec 2026 · Cadence Labs Technologies Pvt. Ltd.
      </p>
      <div className="space-y-6 text-sm leading-relaxed text-[var(--text-secondary)]">
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">Monthly and yearly plans</h2>
          <p>
            Turn off auto-renewal from Billing at any time. Access runs to the end of the period you
            paid for. Yearly plans are refundable in full within 7 days of purchase.
          </p>
        </section>
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">90-day UPI passes</h2>
          <p>
            90-day passes do not auto-renew. Full refund within 48 hours of purchase if you have
            used fewer than 3 generated drills.
          </p>
        </section>
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">Processing</h2>
          <p>
            Refunds go back to the original payment method within 5 to 7 business days. When a
            refund is processed, paid access ends at that moment and your history stays readable on
            Starter. To request one, email billing@cadencelabs.in with the invoice ID.
          </p>
        </section>
      </div>
    </main>
  );
}
