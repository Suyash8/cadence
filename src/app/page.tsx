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
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-ink)]">
      {/* Title Block (Masthead) */}
      <header
        role="banner"
        className="sticky top-0 z-[var(--z-sticky)] h-12 border-b border-[var(--rule-ink)] bg-[var(--bg-canvas)]"
      >
        <div className="mx-auto flex h-full max-w-[1160px] items-center justify-between gap-4 px-5 md:px-8">
          <div className="flex items-center gap-6">
            <Link
              href="/"
              className="flex items-center gap-2 no-underline font-semibold text-[13.5px] tracking-tight text-[var(--text-ink)]"
            >
              <CadenceMark size={14} />
              <span>{WORKSPACE_COPY["nav.logo"]}</span>
              <span className="font-mono-tabular text-[10px] font-normal text-[var(--text-muted)]">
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
                  className="font-mono-tabular text-[10.5px] uppercase tracking-[0.085em] text-[var(--text-muted)] hover:text-[var(--text-ink)] no-underline transition-colors"
                >
                  {item.label}
                </a>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            <details className="relative md:hidden">
              <summary className="list-none inline-flex h-7 items-center rounded-[2px] border border-[var(--border-strong)] px-2 font-mono-tabular text-[10.5px] uppercase tracking-[0.085em] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)] cursor-pointer">
                Index
              </summary>
              <div className="absolute right-0 mt-1.5 w-44 rounded-[3px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1 z-50 flex flex-col divide-y divide-[var(--border-subtle)] text-[12px]">
                <a href="#engine" className="px-2.5 py-1.5 font-mono-tabular text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] no-underline">How it works</a>
                <a href="#skill-graph" className="px-2.5 py-1.5 font-mono-tabular text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] no-underline">Skill graph</a>
                <a href="#sql-sandbox" className="px-2.5 py-1.5 font-mono-tabular text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] no-underline">SQL sandbox</a>
                <Link href="/pricing" className="px-2.5 py-1.5 font-mono-tabular text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] no-underline">Pricing</Link>
                <Link href="/terms" className="px-2.5 py-1.5 font-mono-tabular text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] no-underline">Terms</Link>
                <Link href="/privacy" className="px-2.5 py-1.5 font-mono-tabular text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] no-underline">Privacy</Link>
                <Link href="/refund" className="px-2.5 py-1.5 font-mono-tabular text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] no-underline">Refunds</Link>
                {!hasSession && (
                  <Link href="/login" className="px-2.5 py-1.5 font-mono-tabular text-[10.5px] uppercase tracking-[0.06em] font-medium text-[var(--text-ink)] hover:bg-[var(--bg-hover)] no-underline">Sign in</Link>
                )}
              </div>
            </details>
            <ThemeToggle />
            {hasSession ? (
              <Link
                href="/today"
                className="cadence-btn-primary inline-flex h-7 items-center gap-1.5 px-2.5 text-[12px] no-underline"
              >
                Open workspace
                <ArrowRight size={12} />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="hidden sm:inline-flex h-7 items-center px-2 font-mono-tabular text-[10.5px] uppercase tracking-[0.085em] text-[var(--text-muted)] hover:text-[var(--text-ink)] no-underline transition-colors"
                >
                  {WORKSPACE_COPY["nav.signin"]}
                </Link>
                <Link
                  href="/signup"
                  className="cadence-btn-primary inline-flex h-7 items-center gap-1.5 px-2.5 text-[12px] no-underline"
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
        <section className="mx-auto max-w-[1160px] px-5 pt-12 pb-10 md:px-8 md:pt-16">
          <div className="space-y-4">
            <div className="flex items-center gap-2 type-micro">
              <span aria-hidden="true" className="inline-block h-1.5 w-1.5 bg-[var(--text-ink)] shrink-0" />
              <span>{WORKSPACE_COPY["hero.kicker"]}</span>
            </div>
            <h1 className="type-hero m-0 max-w-[26ch] text-[var(--text-ink)]">
              {WORKSPACE_COPY["hero.h1"]}
            </h1>
            <p className="m-0 max-w-[60ch] text-[14px] leading-[1.62] text-[var(--text-secondary)]">
              {WORKSPACE_COPY["hero.sub"]}
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <Link
                href={hasSession ? "/today" : "/signup"}
                data-cta="primary"
                className="cadence-btn-primary inline-flex h-9 items-center justify-center gap-2 px-4 text-[13px] no-underline"
              >
                {hasSession ? "Open workspace" : WORKSPACE_COPY["hero.cta.primary"]}
                <ArrowRight size={14} />
              </Link>
              {!hasSession && (
                <a
                  href="#engine"
                  className="cadence-btn-secondary inline-flex h-9 items-center justify-center px-3.5 text-[13px] no-underline"
                >
                  {WORKSPACE_COPY["hero.cta.secondary"]}
                </a>
              )}
            </div>
            <p className="m-0 mt-6 border-t border-[var(--rule-ink)] pt-3 font-mono-tabular text-[10.5px] uppercase tracking-[0.085em] text-[var(--text-muted)]">
              {WORKSPACE_COPY["hero.trust"]}
            </p>
          </div>
        </section>

        {/* The Instrument (Full-measure live preview panel) */}
        <section className="mx-auto max-w-[1160px] px-5 pb-14 md:px-8">
          <div className="mb-2 flex items-center justify-between font-mono-tabular text-[10px] uppercase tracking-[0.085em] text-[var(--text-muted)]">
            <span>Fig. 1 — Engine</span>
            <span>Live preview</span>
          </div>
          <div className="min-w-0 border border-[var(--border-strong)] bg-[var(--bg-elevated)]">
            <LandingInteractivePreview />
          </div>
        </section>

        {/* Specification Table (replaces 4-stat strip) */}
        <section className="border-t border-[var(--rule-ink)] py-12">
          <div className="mx-auto max-w-[1160px] px-5 md:px-8">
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
                        <div className="font-medium text-[var(--text-ink)]">{m.label}</div>
                        <div className="text-[11.5px] text-[var(--text-muted)]">{m.sub}</div>
                      </td>
                      <td className="num">
                        <span className="type-kpi text-[var(--text-ink)]">{m.value}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Three Plates */}
        <section className="border-t border-[var(--rule-ink)] py-14 md:py-20">
          <div className="mx-auto max-w-[1160px] px-5 md:px-8">
            <LandingEditorialShowcase />
          </div>
        </section>

        {/* Pricing Comparison Table */}
        <LandingPricingSection hasSession={hasSession} />
      </main>

      <footer
        role="contentinfo"
        className="border-t border-[var(--rule-ink)] bg-[var(--bg-canvas)] py-7"
      >
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-4 px-5 md:px-8">
          <div className="flex items-center gap-3 text-[12px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-2 font-medium text-[var(--text-ink)]">
              <CadenceMark size={13} />
              Cadence
            </span>
            <span>Interview practice for software engineers</span>
          </div>
          <div className="flex flex-wrap items-center gap-4 font-mono-tabular text-[10px] uppercase tracking-[0.085em]">
            <a href="#engine" className="text-[var(--text-muted)] hover:text-[var(--text-ink)] no-underline">
              How it works
            </a>
            <a href="#skill-graph" className="text-[var(--text-muted)] hover:text-[var(--text-ink)] no-underline">
              Skill graph
            </a>
            <a href="#sql-sandbox" className="text-[var(--text-muted)] hover:text-[var(--text-ink)] no-underline">
              SQL sandbox
            </a>
            <a href="#pricing" className="text-[var(--text-muted)] hover:text-[var(--text-ink)] no-underline">
              Pricing
            </a>
            <Link href="/terms" className="text-[var(--text-muted)] hover:text-[var(--text-ink)] no-underline">
              Terms
            </Link>
            <Link href="/privacy" className="text-[var(--text-muted)] hover:text-[var(--text-ink)] no-underline">
              Privacy
            </Link>
            <Link href="/refund" className="text-[var(--text-muted)] hover:text-[var(--text-ink)] no-underline">
              Refunds
            </Link>
            <Link href="/login" className="text-[var(--text-muted)] hover:text-[var(--text-ink)] no-underline">
              Sign in
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
