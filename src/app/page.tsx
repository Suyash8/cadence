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
      {/* 56px Sticky Top Navigation */}
      <header
        role="banner"
        className="sticky top-0 z-[var(--z-sticky)] h-14 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/95"
      >
        <div className="mx-auto flex h-full max-w-[1120px] items-center justify-between gap-4 px-5 md:px-8">
          <div className="flex items-center gap-6">
            <Link
              href="/"
              className="flex items-center gap-2 no-underline font-semibold text-[14px] tracking-tight text-[var(--text-ink)]"
            >
              <CadenceMark size={16} />
              <span>{WORKSPACE_COPY["nav.logo"]}</span>
            </Link>

            <nav aria-label="Page sections" className="hidden md:flex items-center gap-1">
              {[
                { href: "#engine", label: "How it works" },
                { href: "#skill-graph", label: "Skill graph" },
                { href: "#sql-sandbox", label: "SQL sandbox" },
                { href: "#pricing", label: "Pricing" },
              ].map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="rounded-[6px] px-2.5 py-1.5 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)] no-underline transition-colors"
                >
                  {item.label}
                </a>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <details className="relative md:hidden">
              <summary className="list-none inline-flex h-8 items-center rounded-[6px] border border-[var(--border-hairline)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)] cursor-pointer">
                Menu
              </summary>
              <div className="absolute right-0 mt-2 w-44 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-1.5 shadow-[var(--shadow-modal)] z-50 flex flex-col gap-0.5 text-[13px]">
                <a href="#engine" className="rounded px-2.5 py-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] no-underline">How it works</a>
                <a href="#skill-graph" className="rounded px-2.5 py-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] no-underline">Skill graph</a>
                <a href="#sql-sandbox" className="rounded px-2.5 py-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] no-underline">SQL sandbox</a>
                <Link href="/pricing" className="rounded px-2.5 py-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] no-underline">Pricing</Link>
                <Link href="/terms" className="rounded px-2.5 py-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] no-underline">Terms</Link>
                <Link href="/privacy" className="rounded px-2.5 py-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] no-underline">Privacy</Link>
                <Link href="/refund" className="rounded px-2.5 py-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] no-underline">Refunds</Link>
                {!hasSession && (
                  <Link href="/login" className="rounded px-2.5 py-1.5 font-medium text-[var(--text-ink)] hover:bg-[var(--bg-hover)] no-underline">Sign in</Link>
                )}
              </div>
            </details>
            <ThemeToggle />
            {hasSession ? (
              <Link
                href="/today"
                className="cadence-btn-secondary inline-flex h-8 items-center gap-1.5 px-3 text-[12.5px] no-underline"
              >
                Open workspace
                <ArrowRight size={13} />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="hidden sm:inline-flex h-8 items-center rounded-[6px] px-2.5 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-ink)] no-underline transition-colors"
                >
                  {WORKSPACE_COPY["nav.signin"]}
                </Link>
                <Link
                  href="/signup"
                  className="cadence-btn-secondary inline-flex h-8 items-center gap-1.5 px-3 text-[12.5px] no-underline"
                >
                  {WORKSPACE_COPY["nav.cta"]}
                  <ArrowRight size={13} />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1">
        {/* Hero Section (Strictly 1 primary CTA per viewport: Hick-Hyman Law) */}
        <section className="mx-auto grid max-w-[1120px] grid-cols-1 items-center gap-10 px-5 pt-12 pb-16 md:px-8 md:pt-[72px] md:pb-20 lg:grid-cols-12 lg:gap-12">
          <div className="space-y-4 lg:col-span-6">
            <div className="type-micro text-[var(--brand-text)]">
              {WORKSPACE_COPY["hero.kicker"]}
            </div>
            <h1 className="type-hero m-0 max-w-[20ch] text-[var(--text-ink)]">
              {WORKSPACE_COPY["hero.h1"]}
            </h1>
            <p className="m-0 max-w-[520px] text-[15px] leading-[1.6] text-[var(--text-secondary)]">
              {WORKSPACE_COPY["hero.sub"]}
            </p>
            <div className="flex flex-col gap-2.5 pt-2 sm:flex-row sm:items-center">
              <Link
                href={hasSession ? "/today" : "/signup"}
                data-cta="primary"
                className="cadence-btn-primary inline-flex h-[42px] items-center justify-center gap-2 px-[18px] text-[14px] no-underline"
              >
                {hasSession ? "Open workspace" : WORKSPACE_COPY["hero.cta.primary"]}
                <ArrowRight size={15} />
              </Link>
              {!hasSession && (
                <a
                  href="#engine"
                  className="cadence-btn-secondary inline-flex h-[42px] items-center justify-center px-4 text-[14px] no-underline"
                >
                  {WORKSPACE_COPY["hero.cta.secondary"]}
                </a>
              )}
            </div>
            <p className="m-0 pt-1 font-mono text-[11.5px] text-[var(--text-muted)]">
              {WORKSPACE_COPY["hero.trust"]}
            </p>
          </div>

          <div className="lg:col-span-6">
            <LandingInteractivePreview />
          </div>
        </section>

        {/* 4-Column Proof Strip */}
        <section className="border-y border-[var(--border-hairline)] bg-[var(--bg-surface)]">
          <div className="mx-auto grid max-w-[1120px] grid-cols-2 divide-x divide-y divide-[var(--border-hairline)] md:grid-cols-4 md:divide-y-0">
            {PROOF_METRICS.map((m) => (
              <div key={m.label} className="px-5 py-5 md:px-6">
                <div className="type-kpi text-[var(--text-ink)]">{m.value}</div>
                <div className="mt-1 text-[12.5px] font-medium text-[var(--text-ink)]">
                  {m.label}
                </div>
                <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">{m.sub}</div>
              </div>
            ))}
          </div>
        </section>

        {/* 3 Alternating Engine Deep-Dive Rows */}
        <section className="py-16 md:py-24">
          <div className="mx-auto max-w-[1120px] px-5 md:px-8">
            <LandingEditorialShowcase />
          </div>
        </section>

        {/* Transparent Pricing with USD / INR UPI Toggle */}
        <LandingPricingSection hasSession={hasSession} />
      </main>

      <footer
        role="contentinfo"
        className="border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-8"
      >
        <div className="mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-4 px-5 text-[12px] text-[var(--text-muted)] md:px-8">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-2 font-medium text-[var(--text-ink)]">
              <CadenceMark size={13} />
              Cadence
            </span>
            <span>Interview practice for software engineers</span>
          </div>
          <div className="flex items-center gap-4">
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
