import { ArrowRight } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";
import { SKILL_COUNT, SKILL_COUNT_BY_DOMAIN, SQL_DRILL_COUNT } from "@/lib/copy/skill-count";
import { CadenceMark } from "./_components/CadenceMark";
import {
  LandingEditorialShowcase,
  LandingInteractivePreview,
  LandingPricingSection,
} from "./_components/LandingInteractive";
import { ThemeToggle } from "./_components/ThemeToggle";

const PROOF_METRICS = [
  {
    value: String(SKILL_COUNT),
    label: WORKSPACE_COPY["proof.stat1"],
    sub: `${SKILL_COUNT_BY_DOMAIN.dsa} DSA · ${SKILL_COUNT_BY_DOMAIN.sql} SQL · ${SKILL_COUNT_BY_DOMAIN.coreCs} Core CS`,
  },
  {
    value: String(SQL_DRILL_COUNT),
    label: WORKSPACE_COPY["proof.stat2"],
    sub: "PostgreSQL 16, no install",
  },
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
      <header role="banner" className="sticky top-0 z-sticky h-12 border-b border-line bg-ground">
        <div className="mx-auto flex h-full max-w-290 items-center justify-between gap-4 px-5 md:px-8">
          <div className="flex items-center gap-6">
            <Link
              href="/"
              className="flex items-center gap-2 no-underline font-semibold text-body tracking-tight text-ink"
            >
              <CadenceMark size={14} />
              <span>{WORKSPACE_COPY["nav.logo"]}</span>
              <span className="hidden sm:inline font-mono-tabular text-micro font-normal text-ink-muted">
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
                  className="text-micro  text-ink-muted hover:text-ink no-underline transition-colors"
                >
                  {item.label}
                </a>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            <details className="relative md:hidden">
              <summary className="list-none inline-flex h-7 items-center rounded-sm border border-line-strong px-2 text-micro  text-ink-soft hover:bg-sunk hover:text-ink cursor-pointer">
                Index
              </summary>
              <div className="absolute right-0 mt-1.5 w-44 rounded-sm border border-line-strong bg-card p-1 z-50 flex flex-col divide-y divide-line text-caption">
                <a
                  href="#engine"
                  className="px-2.5 py-1.5 text-micro  text-ink-soft hover:bg-sunk no-underline"
                >
                  How it works
                </a>
                <a
                  href="#skill-graph"
                  className="px-2.5 py-1.5 text-micro  text-ink-soft hover:bg-sunk no-underline"
                >
                  Skill graph
                </a>
                <a
                  href="#sql-sandbox"
                  className="px-2.5 py-1.5 text-micro  text-ink-soft hover:bg-sunk no-underline"
                >
                  SQL sandbox
                </a>
                <Link
                  href="/pricing"
                  className="px-2.5 py-1.5 text-micro  text-ink-soft hover:bg-sunk no-underline"
                >
                  Pricing
                </Link>
                <Link
                  href="/terms"
                  className="px-2.5 py-1.5 text-micro  text-ink-soft hover:bg-sunk no-underline"
                >
                  Terms
                </Link>
                <Link
                  href="/privacy"
                  className="px-2.5 py-1.5 text-micro  text-ink-soft hover:bg-sunk no-underline"
                >
                  Privacy
                </Link>
                <Link
                  href="/refund"
                  className="px-2.5 py-1.5 text-micro  text-ink-soft hover:bg-sunk no-underline"
                >
                  Refunds
                </Link>
                {!hasSession && (
                  <Link
                    href="/login"
                    className="px-2.5 py-1.5 text-micro  font-medium text-ink hover:bg-sunk no-underline"
                  >
                    Sign in
                  </Link>
                )}
              </div>
            </details>
            <ThemeToggle />
            {hasSession ? (
              <Button asChild variant="primary" size="sm">
                <Link href="/today">
                  <span className="sm:hidden">Open</span>
                  <span className="hidden sm:inline">Open workspace</span>
                  <ArrowRight size={14} />
                </Link>
              </Button>
            ) : (
              <>
                <Link
                  href="/login"
                  className="hidden sm:inline-flex h-7 items-center px-2 text-micro  text-ink-muted hover:text-ink no-underline transition-colors"
                >
                  {WORKSPACE_COPY["nav.signin"]}
                </Link>
                <Button asChild variant="primary" size="sm">
                  <Link href="/signup">
                    {WORKSPACE_COPY["nav.cta"]}
                    <ArrowRight size={14} />
                  </Link>
                </Button>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1">
        <section
          aria-labelledby="welcome-title"
          className="cd-landing-hero mx-auto max-w-290 px-5 md:px-8"
        >
          <div className="min-w-0 space-y-4">
            <div className="flex items-center gap-2 type-micro">
              <span aria-hidden="true" className="cd-badge__dot shrink-0 text-action" />
              <span>{WORKSPACE_COPY["hero.kicker"]}</span>
            </div>
            <h1 id="welcome-title" className="type-hero m-0 text-ink">
              {WORKSPACE_COPY["hero.h1"]}
            </h1>
            <p className="m-0 l-prose text-body leading-normal text-ink-soft">
              {WORKSPACE_COPY["hero.sub"]}
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <Button asChild variant="primary" size="lg">
                <Link href={hasSession ? "/today" : "/signup"}>
                  {hasSession ? "Open workspace" : WORKSPACE_COPY["hero.cta.primary"]}
                  <ArrowRight size={18} />
                </Link>
              </Button>
              {!hasSession && (
                <Button asChild variant="secondary" size="lg">
                  <a href="#engine">{WORKSPACE_COPY["hero.cta.secondary"]}</a>
                </Button>
              )}
            </div>
            <p className="m-0 mt-6 border-t border-line pt-3 text-caption text-ink-muted">
              {WORKSPACE_COPY["hero.trust"]}
            </p>
          </div>
          <Card
            as="section"
            aria-label="Interactive practice preview"
            className="cd-landing-preview"
            dense
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2">
              <h2 className="m-0 text-h3 text-ink">Try a sample drill</h2>
              <span className="text-micro font-bold text-action-text">Live preview</span>
            </div>
            <LandingInteractivePreview />
          </Card>
        </section>

        <section aria-label="Cadence at a glance" className="border-y border-line">
          <dl className="cd-landing-facts mx-auto max-w-290 px-5 md:px-8">
            {PROOF_METRICS.map((metric) => (
              <div key={metric.label}>
                <dt className="text-caption font-bold text-ink">{metric.label}</dt>
                <dd className="m-0 text-h3 text-action-text">{metric.value}</dd>
                <dd className="m-0 text-micro text-ink-muted">{metric.sub}</dd>
              </div>
            ))}
          </dl>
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

      <footer role="contentinfo" className="border-t border-line bg-ground py-7">
        <div className="mx-auto flex max-w-290 flex-wrap items-center justify-between gap-4 px-5 md:px-8">
          <div className="flex items-center gap-3 text-caption text-ink-muted">
            <span className="inline-flex items-center gap-2 font-medium text-ink">
              <CadenceMark size={13} />
              Cadence
            </span>
            <span>Interview practice for software engineers</span>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-micro ">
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
