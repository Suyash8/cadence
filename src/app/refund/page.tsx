import Link from "next/link";

export default function RefundPolicyPage() {
  return (
    <main className="mx-auto max-w-[68ch] px-6 py-16 text-[var(--text-ink)]">
      <div className="mb-8 flex items-center justify-between border-b border-[var(--rule-ink)] pb-4">
        <Link href="/" className="font-mono-tabular text-[13px] font-semibold text-[var(--text-ink)] no-underline">
          Cadence
        </Link>
        <Link href="/pricing" className="font-mono-tabular text-[10.5px] uppercase tracking-[0.085em] text-[var(--text-muted)] no-underline hover:text-[var(--text-ink)]">
          Pricing
        </Link>
      </div>
      <h1 className="type-h1 mb-2">Refunds and cancellation</h1>
      <p className="mb-8 font-mono-tabular text-[11px] text-[var(--text-muted)]">
        Effective 20 Dec 2026 · Cadence Labs Technologies Pvt. Ltd.
      </p>
      <div className="text-[14px] leading-[1.65] text-[var(--text-secondary)]">
        <section className="border-t border-[var(--rule-ink)] pt-4 mt-8">
          <h2 className="type-h3 mb-2 font-medium text-[var(--text-ink)]">
            <span className="mr-2 font-mono-tabular text-[11px] text-[var(--text-muted)]">01</span>
            Monthly and yearly plans
          </h2>
          <p className="m-0">
            Turn off auto-renewal from Billing at any time. Access runs to the end of the period you
            paid for. Yearly plans are refundable in full within 7 days of purchase.
          </p>
        </section>
        <section className="border-t border-[var(--rule-ink)] pt-4 mt-8">
          <h2 className="type-h3 mb-2 font-medium text-[var(--text-ink)]">
            <span className="mr-2 font-mono-tabular text-[11px] text-[var(--text-muted)]">02</span>
            90-day UPI passes
          </h2>
          <p className="m-0">
            90-day passes do not auto-renew. Full refund within 48 hours of purchase if you have
            used fewer than 3 generated drills.
          </p>
        </section>
        <section className="border-t border-[var(--rule-ink)] pt-4 mt-8">
          <h2 className="type-h3 mb-2 font-medium text-[var(--text-ink)]">
            <span className="mr-2 font-mono-tabular text-[11px] text-[var(--text-muted)]">03</span>
            Processing
          </h2>
          <p className="m-0">
            Refunds go back to the original payment method within 5 to 7 business days. When a
            refund is processed, paid access ends at that moment and your history stays readable on
            Starter. To request one, email billing@cadencelabs.in with the invoice ID.
          </p>
        </section>
      </div>
    </main>
  );
}
