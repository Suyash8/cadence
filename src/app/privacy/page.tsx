import Link from "next/link";

export default function PrivacyPage() {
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
      <h1 className="type-h1 mb-2">Privacy policy</h1>
      <p className="mb-8 font-mono-tabular text-[11px] text-[var(--text-muted)]">
        Effective 20 Dec 2026 · Cadence Labs Technologies Pvt. Ltd.
      </p>
      <div className="text-[14px] leading-[1.65] text-[var(--text-secondary)]">
        <section className="border-t border-[var(--rule-ink)] pt-4 mt-8">
          <h2 className="type-h3 mb-2 font-medium text-[var(--text-ink)]">
            <span className="mr-2 font-mono-tabular text-[11px] text-[var(--text-muted)]">01</span>
            What we collect
          </h2>
          <p className="m-0">
            We store your email address, a salted Argon2id hash of your password, your practice
            records (attempts, solve times, review schedules), your settings, and payment metadata
            from our provider (invoice IDs, plan, optional GSTIN). We never store card numbers or
            UPI PINs.
          </p>
        </section>
        <section className="border-t border-[var(--rule-ink)] pt-4 mt-8">
          <h2 className="type-h3 mb-2 font-medium text-[var(--text-ink)]">
            <span className="mr-2 font-mono-tabular text-[11px] text-[var(--text-muted)]">02</span>
            What we use it for
          </h2>
          <p className="m-0">
            Your practice records drive review scheduling, the starting-point check, and pass odds.
            When you use a Pro or Elite AI feature, the problem and the code you submitted are sent
            to our AI provider. Nothing else is.
          </p>
        </section>
        <section className="border-t border-[var(--rule-ink)] pt-4 mt-8">
          <h2 className="type-h3 mb-2 font-medium text-[var(--text-ink)]">
            <span className="mr-2 font-mono-tabular text-[11px] text-[var(--text-muted)]">03</span>
            Export and deletion
          </h2>
          <p className="m-0">
            You can export everything as JSON, or delete your account and its data from Settings,
            at any time. Invoices are kept as long as tax law requires.
          </p>
        </section>
        <section className="border-t border-[var(--rule-ink)] pt-4 mt-8">
          <h2 className="type-h3 mb-2 font-medium text-[var(--text-ink)]">
            <span className="mr-2 font-mono-tabular text-[11px] text-[var(--text-muted)]">04</span>
            Contact
          </h2>
          <p className="m-0 font-mono-tabular text-[13px]">privacy@cadencelabs.in</p>
        </section>
      </div>
    </main>
  );
}
