import { ArrowRight, Check } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { CadenceMark } from "./_components/CadenceMark";
import {
  LandingEditorialShowcase,
  LandingInteractivePreview,
} from "./_components/LandingInteractive";
import { ThemeToggle } from "./_components/ThemeToggle";

const PROOF_METRICS = [
  { value: "72", label: "Mapped DAG skills", sub: "42 DSA · 8 SQL · 22 Core CS" },
  { value: "36", label: "In-browser SQL drills", sub: "Real PGlite PostgreSQL" },
  { value: "1,000", label: "Simulated hiring loops", sub: "Monte Carlo pass odds" },
  { value: "0", label: "Forced AI subscriptions", sub: "Bring your own LLM via Bridge" },
] as const;

const SELF_HOSTED_FEATURES = [
  "Full 72-skill prerequisite DAG & interactive graph",
  "Adaptive daily queue (BKT + FSRS spaced repetition)",
  "36 in-browser PostgreSQL drills with zero local setup",
  "162 DSA problems with pattern playbooks & code workspace",
  "1,000-run Monte Carlo loop simulator & cognitive telemetry",
  "AI Bridge export/import for Claude, ChatGPT, or Gemini",
] as const;

const CLOUD_PRO_FEATURES = [
  "Everything in Self-Hosted, managed with zero DevOps",
  "Automatic encrypted multi-device sync & daily backups",
  "Custom company loop weights & target date presets",
  "Priority access to new System Design & Machine Coding packs",
  "Team & cohort readiness snapshots for study groups",
  "Direct email support & early engine updates",
] as const;

export default async function HomePage() {
  const cookieStore = await cookies();
  const hasSession = Boolean(
    cookieStore.get("__Host-cadence_session")?.value ?? cookieStore.get("cadence_session")?.value,
  );

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      {/* Sticky Top Navigation */}
      <header className="border-b border-hairline sticky top-0 z-20 bg-canvas">
        <div className="max-w-5xl mx-auto px-5 md:px-8 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <Link
              href="/"
              className="flex items-center gap-2 no-underline font-semibold text-sm tracking-tight text-ink"
            >
              <CadenceMark size={16} />
              <span>Cadence</span>
            </Link>

            <nav aria-label="Landing sections" className="hidden md:flex items-center gap-1">
              {[
                { href: "#engine", label: "Engine" },
                { href: "#skill-graph", label: "Skill Graph" },
                { href: "#sql-sandbox", label: "SQL Sandbox" },
                { href: "#pricing", label: "Pricing" },
              ].map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="text-xs font-medium text-muted hover:text-ink no-underline px-2.5 py-1.5 rounded transition-colors"
                >
                  {item.label}
                </a>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            {hasSession ? (
              <Link
                href="/today"
                className="cadence-btn-primary px-3.5 py-1.5 text-xs no-underline inline-flex items-center gap-1.5"
              >
                Open Workspace
                <ArrowRight size={13} />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="text-xs font-medium text-muted hover:text-ink no-underline px-2.5 py-1.5 transition-colors"
                >
                  Sign in
                </Link>
                <Link
                  href="/signup"
                  className="cadence-btn-primary px-3.5 py-1.5 text-xs no-underline inline-flex items-center gap-1.5"
                >
                  Start free
                  <ArrowRight size={13} />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1">
        {/* Hero */}
        <section className="max-w-5xl mx-auto px-5 md:px-8 py-14 md:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <div className="lg:col-span-6 space-y-5">
            <div className="inline-flex items-center gap-2">
              <span className="cadence-badge cadence-badge-brand">
                Deterministic Interview Engine
              </span>
            </div>
            <h1 className="text-4xl md:text-[48px] font-semibold tracking-[-0.03em] leading-[1.06] m-0 text-ink">
              Know exactly what will cost you the offer.
            </h1>
            <p className="text-base leading-relaxed text-muted m-0 max-w-md">
              Cadence maps 72 skills across Algorithms, SQL, and Core CS, adapts your daily queue
              after every solve, and shows what moves your interview pass odds most.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href={hasSession ? "/today" : "/signup"}
                className="cadence-btn-primary px-5 py-2.5 text-sm no-underline inline-flex items-center gap-2"
              >
                {hasSession ? "Open workspace" : "Start free diagnostic"}
                <ArrowRight size={15} />
              </Link>
              {!hasSession && (
                <a
                  href="#engine"
                  className="cadence-btn-secondary px-4 py-2.5 text-sm no-underline"
                >
                  Inspect engine
                </a>
              )}
            </div>
            <p className="text-xs text-muted m-0">
              Self-hostable · Zero self-rating guesswork · Bring your own AI
            </p>
          </div>

          <div className="lg:col-span-6">
            <LandingInteractivePreview />
          </div>
        </section>

        {/* Engine Proof Metric Strip */}
        <section className="border-t border-hairline bg-surface">
          <div className="max-w-5xl mx-auto px-5 md:px-8 py-8 grid grid-cols-2 md:grid-cols-4 gap-6">
            {PROOF_METRICS.map((m) => (
              <div key={m.label} className="space-y-1">
                <div className="text-2xl font-mono-tabular font-semibold tracking-tight text-ink">
                  {m.value}
                </div>
                <div className="text-xs font-medium text-ink">{m.label}</div>
                <div className="text-[11px] text-muted">{m.sub}</div>
              </div>
            ))}
          </div>
        </section>

        {/* 4-Part Capability Showcase */}
        <section className="border-t border-hairline py-16 md:py-24">
          <div className="max-w-5xl mx-auto px-5 md:px-8">
            <LandingEditorialShowcase />
          </div>
        </section>

        {/* Transparent Pricing / Deployment Tiers */}
        <section
          id="pricing"
          className="scroll-mt-16 border-t border-hairline bg-surface py-16 md:py-20"
        >
          <div className="max-w-5xl mx-auto px-5 md:px-8 space-y-10">
            <div className="max-w-xl space-y-2">
              <div className="text-xs font-mono-tabular text-accent font-semibold">
                DEPLOYMENT & PRICING
              </div>
              <h2 className="text-2xl md:text-3xl font-semibold tracking-tight m-0 text-ink">
                Full engine free to self-host. Cloud when you want zero setup.
              </h2>
              <p className="text-sm text-muted m-0 leading-relaxed">
                No paywalled problems or locked review queues. Run the entire deterministic engine
                locally with Docker, or use a managed workspace with automatic sync.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Self-Hosted Tier */}
              <div className="cadence-card-elevated p-6 flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <h3 className="text-base font-semibold m-0 text-ink">Self-Hosted</h3>
                      <p className="text-xs text-muted m-0 mt-0.5">
                        Run locally or on your own VPS
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="text-2xl font-mono-tabular font-semibold text-ink">$0</span>
                      <span className="text-xs text-muted"> / forever</span>
                    </div>
                  </div>

                  <ul className="list-none m-0 p-0 space-y-2.5 border-t border-hairline pt-4">
                    {SELF_HOSTED_FEATURES.map((feat) => (
                      <li key={feat} className="flex items-start gap-2 text-xs text-ink">
                        <Check size={14} className="shrink-0 mt-0.5 text-confirmed" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  href={hasSession ? "/today" : "/signup"}
                  className="cadence-btn-secondary w-full py-2.5 px-4 text-xs font-semibold no-underline inline-flex items-center justify-center gap-1.5"
                >
                  {hasSession ? "Open workspace" : "Start free account"}
                  <ArrowRight size={13} />
                </Link>
              </div>

              {/* Cloud Pro Tier */}
              <div className="cadence-card-elevated p-6 flex flex-col justify-between gap-6 border-accent">
                <div className="space-y-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-semibold m-0 text-ink">Cadence Cloud</h3>
                        <span className="cadence-badge cadence-badge-brand">Managed</span>
                      </div>
                      <p className="text-xs text-muted m-0 mt-0.5">
                        Synced across devices with custom loop presets
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="text-2xl font-mono-tabular font-semibold text-ink">$12</span>
                      <span className="text-xs text-muted"> / month</span>
                    </div>
                  </div>

                  <ul className="list-none m-0 p-0 space-y-2.5 border-t border-hairline pt-4">
                    {CLOUD_PRO_FEATURES.map((feat) => (
                      <li key={feat} className="flex items-start gap-2 text-xs text-ink">
                        <Check size={14} className="shrink-0 mt-0.5 text-accent" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  href={hasSession ? "/today" : "/signup"}
                  className="cadence-btn-primary w-full py-2.5 px-4 text-xs font-semibold no-underline inline-flex items-center justify-center gap-1.5"
                >
                  {hasSession ? "Continue in workspace" : "Start 14-day diagnostic sprint"}
                  <ArrowRight size={13} />
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Bottom CTA Band */}
        <section className="border-t border-hairline py-14">
          <div className="max-w-5xl mx-auto px-5 md:px-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-1.5">
              <h2 className="text-xl font-semibold tracking-tight m-0 text-ink">
                Ready to measure your real pass odds?
              </h2>
              <p className="text-sm text-muted m-0">
                Take the adaptive diagnostic in under 10 minutes and get your Day 1 queue
                immediately.
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <Link
                href={hasSession ? "/today" : "/signup"}
                className="cadence-btn-primary px-5 py-2.5 text-sm no-underline inline-flex items-center gap-2"
              >
                {hasSession ? "Open workspace" : "Start free diagnostic"}
                <ArrowRight size={15} />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-hairline py-8 bg-surface">
        <div className="max-w-5xl mx-auto px-5 md:px-8 flex flex-wrap items-center justify-between gap-4 text-xs text-muted">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-2 text-ink font-medium">
              <CadenceMark size={13} />
              Cadence
            </span>
            <span>Deterministic adaptive interview preparation</span>
          </div>
          <div className="flex items-center gap-4">
            <a href="#engine" className="text-muted hover:text-ink no-underline transition-colors">
              Engine
            </a>
            <a
              href="#skill-graph"
              className="text-muted hover:text-ink no-underline transition-colors"
            >
              Skill Graph
            </a>
            <a href="#pricing" className="text-muted hover:text-ink no-underline transition-colors">
              Pricing
            </a>
            <Link
              href="/login"
              className="text-muted hover:text-ink no-underline transition-colors"
            >
              Sign in
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
