import { ArrowRight } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";
import { CadenceMark } from "./_components/CadenceMark";
import {
  LandingEditorialShowcase,
  LandingInteractivePreview,
  LandingPricingSection,
} from "./_components/LandingInteractive";
import { ThemeToggle } from "./_components/ThemeToggle";

const PROOF_METRICS = [
  { value: "120", label: WORKSPACE_COPY["proof.stat1"], sub: "61 DSA · 15 SQL · 44 Core CS" },
  { value: "43", label: WORKSPACE_COPY["proof.stat2"], sub: "PostgreSQL 16, no install" },
  { value: "1,000", label: WORKSPACE_COPY["proof.stat3"], sub: "seeded, repeatable" },
  { value: "3", label: WORKSPACE_COPY["proof.stat4"], sub: "Starter, Pro, Elite. UPI or card." },
] as const;

export default async function HomePage() {
  const cookieStore = await cookies();
  const hasSession = Boolean(
    cookieStore.get("__Host-cadence_session")?.value ?? cookieStore.get("cadence_session")?.value,
  );

  return (
    <div className="min-h-screen flex flex-col bg-ground text-ink">
      {/* Title Block (Masthead) */}
      <header
        role="banner"
        className="sticky top-0 z-sticky h-12 border-b border-line bg-ground"
      >
        <div className="mx-auto flex h-full max-w-290 items-center justify-between gap-4 px-5 md:px-8">
          <div className="flex items-center gap-6">
            <Link
              href="/"
              className="flex items-center gap-2 no-underline font-semibold text-body tracking-tight text-ink"
            >
              <CadenceMark size={14} />
              <span>{WORKSPACE_COPY["nav.logo"]}</span>
              <span className="font-mono-tabular text-micro font-normal text-ink-muted">
                v4.1
              </span>
            </Link>

            <nav aria-label="Page sections" className="hidden md:flex items-center gap-5">
              {[
                { href: "#engine", label: "How it works" },
                { href: "#skill-graph", label: "Skill graph" },
                { href: "#sql-sandbox", label: "SQL sandbox" },
                { href: "#pricing", label: "Pricing" },
              ].map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="font-mono-tabular text-micro uppercase  text-ink-muted hover:text-ink no-underline transition-colors"
                >
                  {item.label}
                </a>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            <details className="relative md:hidden">
              <summary className="list-none inline-flex h-7 items-center rounded-sm border border-line-strong px-2 font-mono-tabular text-micro uppercase  text-ink-soft hover:bg-sunk hover:text-ink cursor-pointer">
                Index
              </summary>
              <div className="absolute right-0 mt-1.5 w-44 rounded-sm border border-line-strong bg-card p-1 z-50 flex flex-col divide-y divide-line text-caption">
                <a href="#engine" className="px-2.5 py-1.5 font-mono-tabular text-micro uppercase  text-ink-soft hover:bg-sunk no-underline">How it works</a>
                <a href="#skill-graph" className="px-2.5 py-1.5 font-mono-tabular text-micro uppercase  text-ink-soft hover:bg-sunk no-underline">Skill graph</a>
                <a href="#sql-sandbox" className="px-2.5 py-1.5 font-mono-tabular text-micro uppercase  text-ink-soft hover:bg-sunk no-underline">SQL sandbox</a>
                <Link href="/pricing" className="px-2.5 py-1.5 font-mono-tabular text-micro uppercase  text-ink-soft hover:bg-sunk no-underline">Pricing</Link>
                <Link href="/terms" className="px-2.5 py-1.5 font-mono-tabular text-micro uppercase  text-ink-soft hover:bg-sunk no-underline">Terms</Link>
                <Link href="/privacy" className="px-2.5 py-1.5 font-mono-tabular text-micro uppercase  text-ink-soft hover:bg-sunk no-underline">Privacy</Link>
                <Link href="/refund" className="px-2.5 py-1.5 font-mono-tabular text-micro uppercase  text-ink-soft hover:bg-sunk no-underline">Refunds</Link>
                {!hasSession && (
                  <Link href="/login" className="px-2.5 py-1.5 font-mono-tabular text-micro uppercase  font-medium text-ink hover:bg-sunk no-underline">Sign in</Link>
                )}
              </div>
            </details>
            <ThemeToggle />
            {hasSession ? (
              <Link
                href="/today"
                className="cadence-btn-primary inline-flex h-7 items-center gap-1.5 px-2.5 text-caption no-underline"
              >
                Open workspace
                <ArrowRight size={12} />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="hidden sm:inline-flex h-7 items-center px-2 font-mono-tabular text-micro uppercase  text-ink-muted hover:text-ink no-underline transition-colors"
                >
                  {WORKSPACE_COPY["nav.signin"]}
                </Link>
                <Link
                  href="/signup"
                  className="cadence-btn-primary inline-flex h-7 items-center gap-1.5 px-2.5 text-caption no-underline"
                >
                  {WORKSPACE_COPY["nav.cta"]}
                  <ArrowRight size={12} />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1">
        {/* Statement Band (Full measure, no two-column hero) */}
        <section className="mx-auto max-w-290 px-5 pt-12 pb-10 md:px-8 md:pt-16">
          <div className="space-y-4">
            <div className="flex items-center gap-2 type-micro">
              <span aria-hidden="true" className="inline-block h-1.5 w-1.5 bg-ink shrink-0" />
              <span>{WORKSPACE_COPY["hero.kicker"]}</span>
            </div>
            <h1 className="type-hero m-0 l-prose-26 text-ink">
              {WORKSPACE_COPY["hero.h1"]}
            </h1>
            <p className="m-0 l-prose text-body leading-normal text-ink-soft">
              {WORKSPACE_COPY["hero.sub"]}
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <Link
                href={hasSession ? "/today" : "/signup"}
                data-cta="primary"
                className="cadence-btn-primary inline-flex h-9 items-center justify-center gap-2 px-4 text-caption no-underline"
              >
                {hasSession ? "Open workspace" : WORKSPACE_COPY["hero.cta.primary"]}
                <ArrowRight size={14} />
              </Link>
              {!hasSession && (
                <a
                  href="#engine"
                  className="cadence-btn-secondary inline-flex h-9 items-center justify-center px-3.5 text-caption no-underline"
                >
                  {WORKSPACE_COPY["hero.cta.secondary"]}
                </a>
              )}
            </div>
            <p className="m-0 mt-6 border-t border-line pt-3 font-mono-tabular text-micro uppercase  text-ink-muted">
              {WORKSPACE_COPY["hero.trust"]}
            </p>
          </div>
        </section>

        {/* The Instrument (Full-measure live preview panel) */}
        <section className="mx-auto max-w-290 px-5 pb-14 md:px-8">
          <div className="mb-2 flex items-center justify-between font-mono-tabular text-micro uppercase  text-ink-muted">
            <span>Fig. 1 — Engine</span>
            <span>Live preview</span>
          </div>
          <div className="min-w-0 border border-line-strong bg-card">
            <LandingInteractivePreview />
          </div>
        </section>

        {/* Specification Table (replaces 4-stat strip) */}
        <section className="border-t border-line py-12">
          <div className="mx-auto max-w-290 px-5 md:px-8">
            <div className="cadence-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Parameter</th>
                    <th scope="col" className="num">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {PROOF_METRICS.map((m) => (
                    <tr key={m.label}>
                      <td>
                        <div className="font-medium text-ink">{m.label}</div>
                        <div className="text-micro text-ink-muted">{m.sub}</div>
                      </td>
                      <td className="num">
                        <span className="type-kpi text-ink">{m.value}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Three Plates */}
        <section className="border-t border-line py-14 md:py-20">
          <div className="mx-auto max-w-290 px-5 md:px-8">
            <LandingEditorialShowcase />
          </div>
        </section>

        {/* Pricing Comparison Table */}
        <LandingPricingSection hasSession={hasSession} />
      </main>

      <footer
        role="contentinfo"
        className="border-t border-line bg-ground py-7"
      >
        <div className="mx-auto flex max-w-290 flex-wrap items-center justify-between gap-4 px-5 md:px-8">
          <div className="flex items-center gap-3 text-caption text-ink-muted">
            <span className="inline-flex items-center gap-2 font-medium text-ink">
              <CadenceMark size={13} />
              Cadence
            </span>
            <span>Interview practice for software engineers</span>
          </div>
          <div className="flex flex-wrap items-center gap-4 font-mono-tabular text-micro uppercase ">
            <a href="#engine" className="text-ink-muted hover:text-ink no-underline">
              How it works
            </a>
            <a href="#skill-graph" className="text-ink-muted hover:text-ink no-underline">
              Skill graph
            </a>
            <a href="#sql-sandbox" className="text-ink-muted hover:text-ink no-underline">
              SQL sandbox
            </a>
            <a href="#pricing" className="text-ink-muted hover:text-ink no-underline">
              Pricing
            </a>
            <Link href="/terms" className="text-ink-muted hover:text-ink no-underline">
              Terms
            </Link>
            <Link href="/privacy" className="text-ink-muted hover:text-ink no-underline">
              Privacy
            </Link>
            <Link href="/refund" className="text-ink-muted hover:text-ink no-underline">
              Refunds
            </Link>
            <Link href="/login" className="text-ink-muted hover:text-ink no-underline">
              Sign in
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
