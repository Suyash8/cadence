import Link from "next/link";

export default function PrivacyPage() {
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
      <h1 className="type-h1 mb-2">Privacy Policy</h1>
      <p className="mb-8 font-mono text-xs text-[var(--text-muted)]">
        Effective Date: December 20, 2026 · Cadence Labs Technologies Pvt. Ltd.
      </p>
      <div className="space-y-6 text-sm leading-relaxed text-[var(--text-secondary)]">
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">1. Data We Collect</h2>
          <p>
            We store your email address, salted Argon2id password hash, practice telemetry (attempts,
            solve timings, memory review schedules), study preferences, and payment provider metadata
            (invoice IDs, plan tier, optional buyer GSTIN). We never store raw card numbers or UPI
            PINs.
          </p>
        </section>
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">2. How We Use Your Data</h2>
          <p>
            Your learning telemetry powers spaced-repetition scheduling, diagnostic placement, and
            readiness projections. When you invoke optional Pro/Elite AI features, only the relevant
            problem context and code snippet you submit are sent to our AI provider to generate your
            response.
          </p>
        </section>
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">3. Export &amp; Deletion</h2>
          <p>
            You may export your complete workspace history as JSON or permanently delete your
            account and associated data from Settings at any time. Financial invoices are retained
            only as required by applicable tax law.
          </p>
        </section>
        <section>
          <h2 className="type-h3 mb-2 text-[var(--text-ink)]">4. Contact</h2>
          <p>For privacy requests, email privacy@cadencelabs.in.</p>
        </section>
      </div>
    </main>
  );
}
