"use client";

import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Database,
  Flame,
  Sparkles,
  Target,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { apiFetch, setCsrfToken } from "./_components/api-client";
import { ThemeToggle } from "./_components/ThemeToggle";
import type { AuthMeResponse } from "./_components/WorkspaceContext";

export default function HomePage() {
  const [signedInTarget, setSignedInTarget] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await apiFetch<AuthMeResponse>("/api/auth/me");
      if (!active || !res.ok || !res.data) return;
      setCsrfToken(res.data.csrfToken);
      setSignedInTarget(res.data.profile.onboarding_completed ? "/today" : "/onboarding");
    })();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-screen flex flex-col">
      {/* Navigation */}
      <header
        className="border-b sticky top-0 z-20"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
      >
        <div className="max-w-6xl mx-auto px-4 md:px-8 h-16 flex items-center justify-between gap-4">
          <Link
            href="/"
            className="flex items-center gap-2 no-underline font-semibold text-base tracking-tight"
            style={{ color: "var(--text-ink)" }}
          >
            <span
              className="w-7 h-7 rounded-md inline-flex items-center justify-center text-xs font-bold"
              style={{ backgroundColor: "var(--brand-fill)", color: "var(--brand-fill-ink)" }}
            >
              C
            </span>
            <span>Cadence</span>
          </Link>

          <div className="flex items-center gap-2.5">
            <ThemeToggle />
            {signedInTarget ? (
              <Link
                href={signedInTarget}
                className="cadence-btn-primary px-4 py-2 text-xs no-underline inline-flex items-center gap-1.5"
              >
                Open Workspace
                <ArrowRight size={14} />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="cadence-btn-secondary px-3.5 py-2 text-xs no-underline"
                >
                  Sign In
                </Link>
                <Link
                  href="/signup"
                  className="cadence-btn-primary px-4 py-2 text-xs no-underline inline-flex items-center gap-1.5"
                >
                  Start Free
                  <ArrowRight size={14} />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1">
        {/* Hero */}
        <section className="max-w-6xl mx-auto px-4 md:px-8 py-14 md:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-6">
            <span
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold"
              style={{ backgroundColor: "var(--brand-soft)", color: "var(--accent-text)" }}
            >
              <Target size={13} strokeWidth={2} />
              Adaptive Technical Interview Coaching
            </span>
            <h1 className="text-4xl md:text-5xl font-bold tracking-tight leading-[1.1] m-0">
              Stop grinding blindly. Practice exactly what moves your offer odds.
            </h1>
            <p className="text-base leading-relaxed m-0" style={{ color: "var(--text-muted)" }}>
              Cadence maps 72 interview skills across Algorithms, SQL, and Core CS — then builds a
              daily plan that adapts after every solve, tracks what you&apos;re forgetting, and
              simulates your interview loop.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href={signedInTarget ?? "/signup"}
                className="cadence-btn-primary px-6 py-3 text-sm no-underline inline-flex items-center gap-2"
              >
                {signedInTarget ? "Continue Your Sprint" : "Start Free Diagnostic"}
                <ArrowRight size={16} />
              </Link>
              {!signedInTarget && (
                <Link
                  href="/login"
                  className="cadence-btn-secondary px-5 py-3 text-sm no-underline"
                >
                  I already have an account
                </Link>
              )}
            </div>
            <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
              Self-hostable · Zero lock-in · No self-rating questionnaires
            </p>
          </div>

          {/* Product Preview Card */}
          <div className="lg:col-span-6">
            <div className="cadence-card-elevated p-5 space-y-4">
              <div
                className="flex items-center justify-between border-b pb-3"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <div>
                  <div className="text-sm font-semibold">Day 4 of 15</div>
                  <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                    68% ready for Senior Backend Loop
                  </div>
                </div>
                <span
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold"
                  style={{
                    backgroundColor: "var(--provisional-soft)",
                    color: "var(--status-provisional)",
                  }}
                >
                  <Flame size={12} /> 4 day streak
                </span>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="font-medium">Today&apos;s session</span>
                  <span className="font-mono-tabular" style={{ color: "var(--text-muted)" }}>
                    2 of 4 done
                  </span>
                </div>
                <div className="cadence-progress-track">
                  <div
                    className="cadence-progress-fill"
                    style={{ width: "50%", backgroundColor: "var(--brand-fill)" }}
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                {[
                  {
                    title: "Course Schedule",
                    skill: "Topological Sort",
                    note: "Scheduled because you missed a cycle edge case 3 days ago.",
                    done: true,
                    time: "25m",
                  },
                  {
                    title: "Minimum Window Substring",
                    skill: "Sliding Window",
                    note: "Memory check — due right before this pattern starts to fade.",
                    done: false,
                    time: "20m",
                  },
                  {
                    title: "Window Function Ranking",
                    skill: "SQL & Databases",
                    note: "Run & verify live in the instant SQL sandbox.",
                    done: false,
                    time: "15m",
                  },
                ].map((row) => (
                  <div
                    key={row.title}
                    className="p-3 rounded-lg border flex items-start gap-3"
                    style={{
                      backgroundColor: row.done ? "var(--bg-canvas)" : "var(--bg-surface)",
                      borderColor: row.done ? "var(--border-subtle)" : "var(--brand-fill)",
                    }}
                  >
                    <CheckCircle2
                      size={16}
                      className="shrink-0 mt-0.5"
                      style={{
                        color: row.done ? "var(--status-confirmed)" : "var(--border-strong)",
                      }}
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-sm font-semibold ${row.done ? "line-through opacity-70" : ""}`}
                        >
                          {row.title}
                        </span>
                        <span
                          className="text-xs font-mono-tabular"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {row.time}
                        </span>
                      </div>
                      <div className="text-xs font-medium" style={{ color: "var(--accent-text)" }}>
                        {row.skill}
                      </div>
                      <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                        {row.note}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Pillars */}
        <section
          className="border-t py-14"
          style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-surface)" }}
        >
          <div className="max-w-6xl mx-auto px-4 md:px-8 space-y-8">
            <div className="max-w-2xl space-y-2">
              <h2 className="text-2xl font-semibold tracking-tight m-0">
                Built like a real coach, not a spreadsheet of links
              </h2>
              <p className="text-sm m-0" style={{ color: "var(--text-muted)" }}>
                Every recommendation, review date, and readiness score comes from a transparent
                cognitive model that learns from how you actually solve problems.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {[
                {
                  icon: BarChart3,
                  title: "Interview Readiness Simulator",
                  body: "See your estimated pass likelihood across every round and the top 3 skills with the highest ROI per study hour.",
                },
                {
                  icon: Database,
                  title: "Instant SQL Sandbox & Memory Review",
                  body: "Run real PostgreSQL drills directly in your browser and refresh fading patterns before interview day with spaced repetition.",
                },
                {
                  icon: Sparkles,
                  title: "Bring Your Own AI",
                  body: "Need fresh problems for a weak topic? Export an anonymous prompt straight to ChatGPT or Claude and import validated drills in one click.",
                },
              ].map((pillar) => {
                const Icon = pillar.icon;
                return (
                  <div key={pillar.title} className="cadence-card p-5 space-y-3">
                    <div
                      className="w-9 h-9 rounded-lg inline-flex items-center justify-center"
                      style={{ backgroundColor: "var(--brand-soft)", color: "var(--accent-text)" }}
                    >
                      <Icon size={18} strokeWidth={1.75} />
                    </div>
                    <h3 className="text-base font-semibold m-0">{pillar.title}</h3>
                    <p
                      className="text-sm m-0 leading-relaxed"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {pillar.body}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
