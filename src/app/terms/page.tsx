import Link from "next/link";

export default function TermsPage() {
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
      <h1 className="type-h1 mb-2">Terms of service</h1>
      <p className="mb-8 font-mono text-xs text-[var(--text-muted)]">
        Effective 20 Dec 2026 · Cadence Labs Technologies Pvt. Ltd.
      </p>
      <div className="space-y-6 text-sm leading-relaxed text-[var(--text-secondary)]">
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">Service and accounts</h2>
          <p>
            Cadence provides interview practice, code execution in the browser and on our servers,
            and curriculum material. Keep your credentials to yourself. Do not share, resell or
            scrape paid content.
          </p>
        </section>
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">Plans, billing and taxes</h2>
          <p>
            Pro and Elite are billed through Razorpay (INR, UPI or UPI Autopay) or Stripe (USD
            cards). Receipts, and GST invoices under SAC 999293 where registration applies, are in
            Billing. 90-day passes do not auto-renew.
          </p>
        </section>
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">Downgrades</h2>
          <p>
            If you cancel, you keep paid access until the end of the period you paid for. If a
            payment is refunded, paid access ends at the refund. Either way your account moves to
            Starter and your attempts, review history and notes stay readable.
          </p>
        </section>
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">Acceptable use</h2>
          <p>
            Cryptomining, network scanning, denial of service and automated scraping of curriculum
            content end the account immediately, with no refund.
          </p>
        </section>
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">Contact</h2>
          <p>support@cadencelabs.in</p>
        </section>
      </div>
    </main>
  );
}
