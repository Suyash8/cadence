import Link from "next/link";

export default function TermsPage() {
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
      <h1 className="type-h1 mb-2">Terms of Service</h1>
      <p className="mb-8 font-mono text-xs text-[var(--text-muted)]">
        Effective Date: December 20, 2026 · Cadence Labs Technologies Pvt. Ltd.
      </p>
      <div className="space-y-6 text-sm leading-relaxed text-[var(--text-secondary)]">
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">1. Service &amp; Accounts</h2>
          <p>
            Cadence provides adaptive technical-interview preparation, browser-based and sandboxed
            code execution, and curated curriculum materials. You must keep your account credentials
            confidential and may not share, resell, or scrape subscription content or problem sets.
          </p>
        </section>
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">2. Plans, Billing &amp; Taxes</h2>
          <p>
            Paid plans (Pro and Elite) are billed via Razorpay (INR UPI / UPI Autopay) or Stripe
            (USD cards). Downloadable receipts (or GST tax invoices under SAC 999293 when GST
            registration applies) are provided in Billing Settings. Prepaid 90-day Sprint Passes do
            not auto-renew.
          </p>
        </section>
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">3. Zero-Loss Downgrades</h2>
          <p>
            If a paid subscription is canceled, you retain full paid access through the end of your
            current billing period. If a payment is refunded, paid access ends immediately at the
            refund timestamp. In all cases, your account reverts to Starter while your solved
            attempts, review history, and notes remain readable.
          </p>
        </section>
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">4. Acceptable Use</h2>
          <p>
            Abuse of remote code execution sandboxes (cryptomining, network scanning, denial of
            service) or automated scraping of curriculum content will result in immediate account
            suspension without refund.
          </p>
        </section>
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">5. Contact</h2>
          <p>Questions regarding these terms may be sent to support@cadencelabs.in.</p>
        </section>
      </div>
    </main>
  );
}
