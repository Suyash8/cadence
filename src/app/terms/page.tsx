import Link from "next/link";

export default function TermsPage() {
  return (
    <main className="mx-auto l-prose-68 px-6 py-16 text-ink">
      <div className="mb-8 flex items-center justify-between border-b border-line pb-4">
        <Link
          href="/"
          className="font-mono-tabular text-caption font-semibold text-ink no-underline"
        >
          Cadence
        </Link>
        <Link
          href="/pricing"
          className="font-mono-tabular text-micro uppercase  text-ink-muted no-underline hover:text-ink"
        >
          Pricing
        </Link>
      </div>
      <h1 className="type-h1 mb-2">Terms of service</h1>
      <p className="mb-8 font-mono-tabular text-micro text-ink-muted">
        Effective 20 Dec 2026 · Cadence Labs Technologies Pvt. Ltd.
      </p>
      <div className="text-body leading-relaxed text-ink-soft">
        <section className="border-t border-line pt-4 mt-8">
          <h2 className="type-h3 mb-2 font-medium text-ink">
            <span className="mr-2 font-mono-tabular text-micro text-ink-muted">01</span>
            Service and accounts
          </h2>
          <p className="m-0">
            Cadence provides interview practice, code execution in the browser and on our servers,
            and curriculum material. Keep your credentials to yourself. Do not share, resell or
            scrape paid content.
          </p>
        </section>
        <section className="border-t border-line pt-4 mt-8">
          <h2 className="type-h3 mb-2 font-medium text-ink">
            <span className="mr-2 font-mono-tabular text-micro text-ink-muted">02</span>
            Plans, billing and taxes
          </h2>
          <p className="m-0">
            Pro and Elite are billed through Razorpay (INR, UPI or UPI Autopay) or Stripe (USD
            cards). Receipts, and GST invoices under SAC 999293 where registration applies, are in
            Billing. 90-day passes do not auto-renew.
          </p>
        </section>
        <section className="border-t border-line pt-4 mt-8">
          <h2 className="type-h3 mb-2 font-medium text-ink">
            <span className="mr-2 font-mono-tabular text-micro text-ink-muted">03</span>
            Downgrades
          </h2>
          <p className="m-0">
            If you cancel, you keep paid access until the end of the period you paid for. If a
            payment is refunded, paid access ends at the refund. Either way your account moves to
            Starter and your attempts, review history and notes stay readable.
          </p>
        </section>
        <section className="border-t border-line pt-4 mt-8">
          <h2 className="type-h3 mb-2 font-medium text-ink">
            <span className="mr-2 font-mono-tabular text-micro text-ink-muted">04</span>
            Acceptable use
          </h2>
          <p className="m-0">
            Cryptomining, network scanning, denial of service and automated scraping of curriculum
            content end the account immediately, with no refund.
          </p>
        </section>
        <section className="border-t border-line pt-4 mt-8">
          <h2 className="type-h3 mb-2 font-medium text-ink">
            <span className="mr-2 font-mono-tabular text-micro text-ink-muted">05</span>
            Contact
          </h2>
          <p className="m-0 font-mono-tabular text-caption">support@cadencelabs.in</p>
        </section>
      </div>
    </main>
  );
}
