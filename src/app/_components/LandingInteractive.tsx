"use client";

import { CheckCircle2, Circle } from "lucide-react";
import { useState } from "react";

interface DemoProblem {
  id: string;
  title: string;
  skill: string;
  reason: string;
  minutes: number;
  deltaSolved: number;
  deltaMissed: number;
}

const DEMO_PROBLEMS: ReadonlyArray<DemoProblem> = [
  {
    id: "course-schedule",
    title: "Course Schedule",
    skill: "Topological Sort",
    reason: "Scheduled because cycle detection tripped you up 3 days ago.",
    minutes: 25,
    deltaSolved: 4,
    deltaMissed: -3,
  },
  {
    id: "min-window",
    title: "Minimum Window Substring",
    skill: "Sliding Window",
    reason: "Due for memory review right before this pattern starts to fade.",
    minutes: 20,
    deltaSolved: 5,
    deltaMissed: -2,
  },
  {
    id: "sql-rank",
    title: "Dense Rank With Ties",
    skill: "SQL Window Functions",
    reason: "Run and verify directly in your browser — no local DB setup.",
    minutes: 15,
    deltaSolved: 3,
    deltaMissed: -2,
  },
];

export function LandingInteractivePreview() {
  const [selectedId, setSelectedId] = useState<string>(DEMO_PROBLEMS[0]!.id);
  const [outcomes, setOutcomes] = useState<Record<string, "solved" | "missed">>({});

  const readiness = DEMO_PROBLEMS.reduce((acc, p) => {
    const out = outcomes[p.id];
    if (out === "solved") return acc + p.deltaSolved;
    if (out === "missed") return acc + p.deltaMissed;
    return acc;
  }, 64);

  const clampedReadiness = Math.max(20, Math.min(96, readiness));
  const selected = DEMO_PROBLEMS.find((p) => p.id === selectedId) ?? DEMO_PROBLEMS[0]!;
  const selectedOutcome = outcomes[selected.id];

  function markOutcome(id: string, next: "solved" | "missed") {
    setOutcomes((prev) => {
      if (prev[id] === next) {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      }
      return { ...prev, [id]: next };
    });
  }

  return (
    <div className="border border-hairline rounded-lg bg-elevated overflow-hidden">
      {/* Slim Top Bar */}
      <div className="relative px-4 h-11 flex items-center justify-between border-b border-hairline bg-surface">
        <div className="flex items-baseline gap-2">
          <span className="text-xs font-semibold text-ink">Day 4 of 15</span>
          <span className="text-[11px] font-mono-tabular text-muted">Interactive preview</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-muted">Pass odds</span>
          <span
            className="text-xs font-mono-tabular font-semibold"
            style={{
              color:
                clampedReadiness >= 70
                  ? "var(--status-confirmed)"
                  : clampedReadiness >= 60
                    ? "var(--text-ink)"
                    : "var(--status-provisional)",
            }}
          >
            {clampedReadiness}%
          </span>
        </div>
        <div className="absolute bottom-[-1px] left-0 right-0 h-[2px] bg-transparent">
          <div
            className="h-full transition-[width] duration-300"
            style={{ width: `${clampedReadiness}%`, backgroundColor: "var(--brand-fill)" }}
          />
        </div>
      </div>

      {/* Hairline List */}
      <ul className="list-none m-0 p-0 divide-y divide-hairline">
        {DEMO_PROBLEMS.map((prob) => {
          const isSel = prob.id === selectedId;
          const out = outcomes[prob.id];
          return (
            <li
              key={prob.id}
              className={`border-l-2 transition-colors ${
                isSel ? "border-l-accent bg-surface" : "border-l-transparent hover:bg-surface"
              }`}
            >
              <button
                type="button"
                onClick={() => setSelectedId(prob.id)}
                className="w-full px-4 py-3 flex items-center gap-3 text-left bg-transparent border-0 cursor-pointer"
              >
                {out === "solved" ? (
                  <CheckCircle2
                    size={15}
                    className="shrink-0"
                    style={{ color: "var(--status-confirmed)" }}
                  />
                ) : (
                  <Circle
                    size={15}
                    className="shrink-0"
                    style={{
                      color: out === "missed" ? "var(--status-provisional)" : "var(--text-muted)",
                    }}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div
                    className={`text-sm truncate ${
                      out === "solved" ? "line-through text-muted" : "font-medium text-ink"
                    }`}
                  >
                    {prob.title}
                  </div>
                  <div className="text-[11px] text-muted truncate">{prob.skill}</div>
                </div>
                <span className="text-xs font-mono-tabular text-muted">{prob.minutes}m</span>
              </button>
            </li>
          );
        })}
      </ul>

      {/* Bottom Interactive Outcome Bar */}
      <div className="px-4 py-3.5 border-t border-hairline bg-surface space-y-2.5">
        <p className="text-xs text-muted m-0 leading-relaxed">{selected.reason}</p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-pressed={selectedOutcome === "solved"}
              onClick={() => markOutcome(selected.id, "solved")}
              className="cadence-pill cadence-pill-confirmed text-xs py-1 px-2.5"
            >
              Solved
            </button>
            <button
              type="button"
              aria-pressed={selectedOutcome === "missed"}
              onClick={() => markOutcome(selected.id, "missed")}
              className="cadence-pill cadence-pill-weak text-xs py-1 px-2.5"
            >
              Missed edge case
            </button>
          </div>
          <span className="text-[11px] font-mono-tabular text-muted">
            {selectedOutcome === "solved"
              ? `Next review in 6d (+${selected.deltaSolved}%)`
              : selectedOutcome === "missed"
                ? `Re-queued for tomorrow (${selected.deltaMissed}%)`
                : "Try toggling an outcome"}
          </span>
        </div>
      </div>
    </div>
  );
}

export function LandingEditorialShowcase() {
  return (
    <div className="space-y-16">
      {/* Row 1: Daily Queue with Reasoning */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
        <div className="md:col-span-5 space-y-2.5">
          <div className="text-xs font-mono-tabular text-muted">01</div>
          <h2 className="text-2xl font-semibold tracking-tight m-0 text-ink">
            Every problem has a reason
          </h2>
          <p className="text-sm text-muted m-0 leading-relaxed">
            Instead of working through a static list of 150 links, Cadence tells you why each
            problem is in front of you today — and adapts tomorrow the moment you log a solve or hit
            a snag.
          </p>
        </div>
        <div className="md:col-span-7 border border-hairline rounded-lg bg-surface p-5 space-y-2.5">
          {[
            { label: "Warm-Up Review", title: "Valid Parentheses", tag: "Due before fading" },
            { label: "Focus Practice", title: "Binary Search on Answer", tag: "High loop weight" },
            { label: "Skill Check", title: "Subarray Sum Equals K", tag: "Confirms hashing" },
          ].map((item) => (
            <div
              key={item.title}
              className="flex items-center justify-between gap-3 py-2 border-b last:border-b-0 border-hairline"
            >
              <div>
                <div className="text-[11px] text-muted">{item.label}</div>
                <div className="text-sm font-medium text-ink">{item.title}</div>
              </div>
              <span className="text-xs text-muted">{item.tag}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Row 2: In-Browser SQL Sandbox */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
        <div className="md:col-span-7 md:order-1 order-2 border border-hairline rounded-lg bg-surface p-5 font-mono-tabular text-xs space-y-3">
          <div className="flex items-center justify-between text-muted">
            <span>scores_ranking.sql</span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="cadence-dot"
                style={{ backgroundColor: "var(--status-confirmed)" }}
              />
              Verified locally
            </span>
          </div>
          <pre className="m-0 overflow-x-auto text-ink leading-relaxed">
            {`SELECT player, score,
  DENSE_RANK() OVER (ORDER BY score DESC)::INT AS rnk
FROM scores
ORDER BY score DESC, player ASC;`}
          </pre>
          <div className="border-t border-hairline pt-2.5 flex justify-between text-muted">
            <span>3/3 rows matched expected output</span>
            <span style={{ color: "var(--status-confirmed)" }}>Passed</span>
          </div>
        </div>
        <div className="md:col-span-5 md:order-2 order-1 space-y-2.5">
          <div className="text-xs font-mono-tabular text-muted">02</div>
          <h2 className="text-2xl font-semibold tracking-tight m-0 text-ink">
            Real PostgreSQL, zero setup
          </h2>
          <p className="text-sm text-muted m-0 leading-relaxed">
            Practice window functions, CTEs, and query plans inside an isolated database running
            directly in your browser. Every drill checks real result sets immediately.
          </p>
        </div>
      </div>

      {/* Row 3: Interview Loop Simulator */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
        <div className="md:col-span-5 space-y-2.5">
          <div className="text-xs font-mono-tabular text-muted">03</div>
          <h2 className="text-2xl font-semibold tracking-tight m-0 text-ink">
            Know where your hours pay off
          </h2>
          <p className="text-sm text-muted m-0 leading-relaxed">
            Run 1,000 simulated hiring loops against your current skill profile to see your
            round-by-round pass likelihood and the exact three skills with the highest return per
            study hour.
          </p>
        </div>
        <div className="md:col-span-7 border border-hairline rounded-lg bg-surface p-5 space-y-3.5">
          {[
            { round: "Coding Screen", pct: 74, color: "var(--status-confirmed)" },
            { round: "Data Structures & Graphs", pct: 58, color: "var(--brand-fill)" },
            { round: "SQL & Systems Fundamentals", pct: 81, color: "var(--status-confirmed)" },
          ].map((r) => (
            <div key={r.round} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-ink">{r.round}</span>
                <span className="font-mono-tabular text-muted">{r.pct}%</span>
              </div>
              <div className="cadence-progress-track">
                <div
                  className="cadence-progress-fill"
                  style={{ width: `${r.pct}%`, backgroundColor: r.color }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
