import Link from "next/link";

export default function PrivacyPage() {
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
      <h1 className="type-h1 mb-2">Privacy policy</h1>
      <p className="mb-8 font-mono text-xs text-[var(--text-muted)]">
        Effective 20 Dec 2026 · Cadence Labs Technologies Pvt. Ltd.
      </p>
      <div className="space-y-6 text-sm leading-relaxed text-[var(--text-secondary)]">
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">What we collect</h2>
          <p>
            We store your email address, a salted Argon2id hash of your password, your practice
            records (attempts, solve times, review schedules), your settings, and payment metadata
            from our provider (invoice IDs, plan, optional GSTIN). We never store card numbers or
            UPI PINs.
          </p>
        </section>
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">What we use it for</h2>
          <p>
            Your practice records drive review scheduling, the starting-point check, and pass odds.
            When you use a Pro or Elite AI feature, the problem and the code you submitted are sent
            to our AI provider. Nothing else is.
          </p>
        </section>
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">Export and deletion</h2>
          <p>
            You can export everything as JSON, or delete your account and its data from Settings,
            at any time. Invoices are kept as long as tax law requires.
          </p>
        </section>
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">Contact</h2>
          <p>privacy@cadencelabs.in</p>
        </section>
      </div>
    </main>
  );
}
