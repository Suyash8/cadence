"use client";

import {
  CheckCircle2,
  Circle,
  Database,
  GitBranch,
  ListChecks,
  Play,
  RotateCcw,
  XCircle,
} from "lucide-react";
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

interface MiniDagNode {
  id: string;
  label: string;
  domain: "DSA" | "SQL";
  x: number;
  y: number;
  mastery: number;
  status: "confirmed" | "provisional" | "weak";
  prereqs: ReadonlyArray<string>;
  note: string;
}

const MINI_DAG_NODES: ReadonlyArray<MiniDagNode> = [
  {
    id: "ah",
    label: "Arrays & Hashing",
    domain: "DSA",
    x: 16,
    y: 66,
    mastery: 88,
    status: "confirmed",
    prereqs: [],
    note: "Verified across 6 attempts. Unlocks Sliding Window, Two Pointers, and Graph adjacency lists.",
  },
  {
    id: "sw",
    label: "Sliding Window",
    domain: "DSA",
    x: 190,
    y: 22,
    mastery: 74,
    status: "provisional",
    prereqs: ["ah"],
    note: "Due for FSRS review in 1 day. Shrink-condition edge cases still need one clean confirmation.",
  },
  {
    id: "gr",
    label: "Graphs & BFS",
    domain: "DSA",
    x: 190,
    y: 110,
    mastery: 68,
    status: "provisional",
    prereqs: ["ah"],
    note: "Prerequisite for Topological Sort. Visited-state tracking is solid; multi-source BFS pending.",
  },
  {
    id: "ts",
    label: "Topological Sort",
    domain: "DSA",
    x: 364,
    y: 66,
    mastery: 42,
    status: "weak",
    prereqs: ["gr", "sw"],
    note: "Highest ROI bottleneck (+6.4% loop pass odds). Indegree queue initialization slipped 3 days ago.",
  },
];

const MINI_DAG_EDGES: ReadonlyArray<{ from: string; to: string }> = [
  { from: "ah", to: "sw" },
  { from: "ah", to: "gr" },
  { from: "gr", to: "ts" },
  { from: "sw", to: "ts" },
];

type WorkbenchTab = "queue" | "dag" | "sql";

export function LandingInteractivePreview() {
  const [activeTab, setActiveTab] = useState<WorkbenchTab>("queue");

  // Queue state
  const [selectedId, setSelectedId] = useState<string>(DEMO_PROBLEMS[0]!.id);
  const [outcomes, setOutcomes] = useState<Record<string, "solved" | "missed">>({});

  // DAG state
  const [selectedNodeId, setSelectedNodeId] = useState<string>("ts");

  // SQL state
  const [sqlFixed, setSqlFixed] = useState<boolean>(true);

  const readiness = DEMO_PROBLEMS.reduce((acc, p) => {
    const out = outcomes[p.id];
    if (out === "solved") return acc + p.deltaSolved;
    if (out === "missed") return acc + p.deltaMissed;
    return acc;
  }, 64);

  const clampedReadiness = Math.max(20, Math.min(96, readiness));
  const selected = DEMO_PROBLEMS.find((p) => p.id === selectedId) ?? DEMO_PROBLEMS[0]!;
  const selectedOutcome = outcomes[selected.id];
  const selectedNode = MINI_DAG_NODES.find((n) => n.id === selectedNodeId) ?? MINI_DAG_NODES[3]!;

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
    <div className="cadence-card-elevated overflow-hidden">
      {/* Workbench Mode Switcher */}
      <div className="relative px-3.5 h-11 flex items-center justify-between gap-2 border-b border-hairline bg-surface">
        <div
          role="tablist"
          aria-label="Interactive product preview"
          className="inline-flex items-center gap-1"
        >
          {[
            { id: "queue" as const, label: "Daily Queue", icon: ListChecks },
            { id: "dag" as const, label: "Skill DAG", icon: GitBranch },
            { id: "sql" as const, label: "SQL Sandbox", icon: Database },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer border inline-flex items-center gap-1.5 transition-colors ${
                  active
                    ? "bg-elevated border-hairline text-ink"
                    : "bg-transparent border-transparent text-muted hover:text-ink"
                }`}
              >
                <Icon size={12} />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="hidden sm:flex items-center gap-1.5 shrink-0">
          <span className="text-[11px] text-muted">Pass odds</span>
          <span
            className={`text-xs font-mono-tabular font-semibold ${
              clampedReadiness >= 70
                ? "text-confirmed"
                : clampedReadiness >= 60
                  ? "text-ink"
                  : "text-provisional"
            }`}
          >
            {clampedReadiness}%
          </span>
        </div>

        <div className="absolute bottom-[-1px] left-0 right-0 h-[2px] bg-transparent">
          <div
            className="h-full transition-[width] duration-300 bg-brand"
            style={{ width: `${clampedReadiness}%` }}
          />
        </div>
      </div>

      {/* TAB 1: Adaptive Daily Queue */}
      {activeTab === "queue" && (
        <div>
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
                      <CheckCircle2 size={15} className="shrink-0 text-confirmed" />
                    ) : (
                      <Circle
                        size={15}
                        className={`shrink-0 ${
                          out === "missed" ? "text-provisional" : "text-muted"
                        }`}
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
                    : "Click an outcome to simulate"}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Mini Interactive Skill DAG */}
      {activeTab === "dag" && (
        <div>
          <div className="p-3 bg-canvas overflow-x-auto">
            <svg
              viewBox="0 0 510 170"
              className="w-full h-auto block"
              role="img"
              aria-label="Interactive prerequisite skill graph preview"
            >
              {MINI_DAG_EDGES.map((edge) => {
                const src = MINI_DAG_NODES.find((n) => n.id === edge.from)!;
                const dst = MINI_DAG_NODES.find((n) => n.id === edge.to)!;
                const x1 = src.x + 130;
                const y1 = src.y + 22;
                const x2 = dst.x;
                const y2 = dst.y + 22;
                const cx = (x1 + x2) / 2;
                const highlighted =
                  selectedNode.id === dst.id ||
                  selectedNode.id === src.id ||
                  selectedNode.prereqs.includes(src.id);
                return (
                  <path
                    key={`${edge.from}-${edge.to}`}
                    d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                    fill="none"
                    stroke={highlighted ? "var(--brand-fill)" : "var(--border-hairline)"}
                    strokeWidth={highlighted ? 2 : 1.25}
                  />
                );
              })}

              {MINI_DAG_NODES.map((node) => {
                const isSel = node.id === selectedNode.id;
                const statusColor =
                  node.status === "confirmed"
                    ? "var(--status-confirmed)"
                    : node.status === "provisional"
                      ? "var(--status-provisional)"
                      : "var(--status-weak)";
                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x}, ${node.y})`}
                    onClick={() => setSelectedNodeId(node.id)}
                    className="cursor-pointer"
                  >
                    <rect
                      width={130}
                      height={44}
                      rx={7}
                      fill="var(--bg-elevated)"
                      stroke={isSel ? "var(--brand-fill)" : "var(--border-hairline)"}
                      strokeWidth={isSel ? 1.75 : 1}
                    />
                    <text
                      x={10}
                      y={18}
                      fill="var(--text-ink)"
                      fontSize={11}
                      fontWeight={600}
                      fontFamily="var(--font-sans)"
                    >
                      {node.label}
                    </text>
                    <text
                      x={10}
                      y={33}
                      fill={statusColor}
                      fontSize={10}
                      fontFamily="var(--font-mono)"
                    >
                      {node.mastery}%
                    </text>
                    <rect
                      x={46}
                      y={27}
                      width={74}
                      height={4}
                      rx={2}
                      fill="var(--border-hairline)"
                    />
                    <rect
                      x={46}
                      y={27}
                      width={(74 * node.mastery) / 100}
                      height={4}
                      rx={2}
                      fill={statusColor}
                    />
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="px-4 py-3.5 border-t border-hairline bg-surface space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink">{selectedNode.label}</span>
              <span className="text-[11px] font-mono-tabular text-muted">
                {selectedNode.mastery}% mastery · click any node
              </span>
            </div>
            <p className="text-xs text-muted m-0 leading-relaxed">{selectedNode.note}</p>
          </div>
        </div>
      )}

      {/* TAB 3: Live SQL Sandbox Preview */}
      {activeTab === "sql" && (
        <div>
          <div className="px-4 py-3 bg-canvas font-mono-tabular text-xs space-y-2.5">
            <div className="flex items-center justify-between text-[11px] text-muted">
              <span>scores_ranking.sql · PGlite 16</span>
              <button
                type="button"
                onClick={() => setSqlFixed((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-hairline bg-elevated text-ink cursor-pointer hover:bg-subtle transition-colors"
              >
                {sqlFixed ? <RotateCcw size={11} /> : <Play size={11} />}
                {sqlFixed ? "Test tie bug" : "Fix with DENSE_RANK"}
              </button>
            </div>
            <pre className="m-0 overflow-x-auto text-ink leading-relaxed p-2.5 rounded border border-hairline bg-elevated">
              {sqlFixed
                ? `SELECT player, score,
  DENSE_RANK() OVER (ORDER BY score DESC)::INT AS rnk
FROM scores
ORDER BY score DESC, player ASC;`
                : `SELECT player, score,
  RANK() OVER (ORDER BY score DESC)::INT AS rnk
FROM scores
ORDER BY score DESC, player ASC;`}
            </pre>
            <div className="grid grid-cols-3 gap-2 text-[11px] text-muted border-t border-hairline pt-2">
              <span className="font-semibold text-ink">player</span>
              <span className="font-semibold text-ink">score</span>
              <span className="font-semibold text-ink">rnk</span>
              <span>alex</span>
              <span>98</span>
              <span>1</span>
              <span>maya</span>
              <span>98</span>
              <span>1</span>
              <span>dev</span>
              <span>91</span>
              <span
                className={sqlFixed ? "text-confirmed font-semibold" : "text-weak font-semibold"}
              >
                {sqlFixed ? "2" : "3 (expected 2)"}
              </span>
            </div>
          </div>

          <div className="px-4 py-3 border-t border-hairline bg-surface flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium">
              {sqlFixed ? (
                <>
                  <CheckCircle2 size={14} className="text-confirmed" />
                  <span className="text-confirmed">3/3 rows matched expected output</span>
                </>
              ) : (
                <>
                  <XCircle size={14} className="text-weak" />
                  <span className="text-weak">Row 3 mismatch: RANK() skips rank 2 on ties</span>
                </>
              )}
            </span>
            <span className="text-[11px] font-mono-tabular text-muted">14ms local</span>
          </div>
        </div>
      )}
    </div>
  );
}

export function LandingEditorialShowcase() {
  return (
    <div className="space-y-20">
      {/* Row 1: Daily Queue with Reasoning */}
      <div id="engine" className="scroll-mt-20 grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
        <div className="md:col-span-5 space-y-2.5">
          <div className="text-xs font-mono-tabular text-accent font-semibold">
            01 · ADAPTIVE QUEUE
          </div>
          <h2 className="text-2xl font-semibold tracking-tight m-0 text-ink">
            Every problem has a reason
          </h2>
          <p className="text-sm text-muted m-0 leading-relaxed">
            Instead of grinding a static list of 150 links, Cadence pairs Bayesian Knowledge Tracing
            with FSRS spaced repetition. It tells you why each problem is scheduled today — and
            recomputes tomorrow the moment you log a solve or hit a trap.
          </p>
        </div>
        <div className="md:col-span-7 cadence-surface-panel p-5 space-y-2.5">
          {[
            {
              label: "Warm-Up Review",
              title: "Valid Parentheses",
              tag: "FSRS review due",
              badge: "cadence-badge-confirmed",
            },
            {
              label: "Focus Practice",
              title: "Binary Search on Answer",
              tag: "High loop weight",
              badge: "cadence-badge-brand",
            },
            {
              label: "Skill Check",
              title: "Subarray Sum Equals K",
              tag: "Confirms hashing",
              badge: "cadence-badge-provisional",
            },
          ].map((item) => (
            <div
              key={item.title}
              className="flex items-center justify-between gap-3 py-2.5 border-b last:border-b-0 border-hairline"
            >
              <div>
                <div className="text-[11px] text-muted">{item.label}</div>
                <div className="text-sm font-medium text-ink">{item.title}</div>
              </div>
              <span className={`cadence-badge ${item.badge}`}>{item.tag}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Row 2: 72-Node Skill DAG */}
      <div
        id="skill-graph"
        className="scroll-mt-20 grid grid-cols-1 md:grid-cols-12 gap-8 items-center"
      >
        <div className="md:col-span-7 md:order-1 order-2 cadence-surface-panel p-5 space-y-3">
          <div className="flex items-center justify-between text-xs text-muted">
            <span className="font-medium text-ink">Prerequisite mastery propagation</span>
            <span className="font-mono-tabular">72 nodes · 82 edges</span>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              { domain: "Algorithms", count: "42 skills", mastered: "28 confirmed", pct: 67 },
              { domain: "SQL", count: "8 skills", mastered: "6 confirmed", pct: 75 },
              { domain: "Core CS", count: "22 skills", mastered: "14 confirmed", pct: 64 },
            ].map((track) => (
              <div
                key={track.domain}
                className="rounded-md border border-hairline bg-elevated p-3 space-y-2"
              >
                <div className="text-xs font-semibold text-ink">{track.domain}</div>
                <div className="text-[11px] font-mono-tabular text-muted">{track.count}</div>
                <div className="cadence-progress-track">
                  <div
                    className="cadence-progress-fill bg-brand"
                    style={{ width: `${track.pct}%` }}
                  />
                </div>
                <div className="text-[11px] text-muted">{track.mastered}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="md:col-span-5 md:order-2 order-1 space-y-2.5">
          <div className="text-xs font-mono-tabular text-accent font-semibold">
            02 · SKILL GRAPH
          </div>
          <h2 className="text-2xl font-semibold tracking-tight m-0 text-ink">
            See every prerequisite bottleneck
          </h2>
          <p className="text-sm text-muted m-0 leading-relaxed">
            Explore your entire 72-skill dependency graph across Algorithms, SQL, and Core CS. Click
            any weak node to trace which foundational pattern is holding it back and jump directly
            into a targeted practice session.
          </p>
        </div>
      </div>

      {/* Row 3: In-Browser SQL Sandbox */}
      <div
        id="sql-sandbox"
        className="scroll-mt-20 grid grid-cols-1 md:grid-cols-12 gap-8 items-center"
      >
        <div className="md:col-span-5 space-y-2.5">
          <div className="text-xs font-mono-tabular text-accent font-semibold">
            03 · SQL SANDBOX
          </div>
          <h2 className="text-2xl font-semibold tracking-tight m-0 text-ink">
            Real PostgreSQL, zero setup
          </h2>
          <p className="text-sm text-muted m-0 leading-relaxed">
            Practice window functions, recursive CTEs, and aggregation edge cases inside an isolated
            PGlite PostgreSQL engine running directly in your browser. Every drill verifies real
            result sets in milliseconds.
          </p>
        </div>
        <div className="md:col-span-7 cadence-surface-panel p-5 font-mono-tabular text-xs space-y-3">
          <div className="flex items-center justify-between text-muted">
            <span>scores_ranking.sql</span>
            <span className="inline-flex items-center gap-1.5 text-confirmed">
              <span className="cadence-dot bg-confirmed" />
              Verified locally
            </span>
          </div>
          <pre className="m-0 overflow-x-auto text-ink leading-relaxed p-3 rounded border border-hairline bg-elevated">
            {`SELECT player, score,
  DENSE_RANK() OVER (ORDER BY score DESC)::INT AS rnk
FROM scores
ORDER BY score DESC, player ASC;`}
          </pre>
          <div className="border-t border-hairline pt-2.5 flex justify-between text-muted">
            <span>3/3 rows matched expected output</span>
            <span className="text-confirmed font-medium">Passed · 14ms</span>
          </div>
        </div>
      </div>

      {/* Row 4: Interview Loop Simulator & Cognitive Telemetry */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
        <div className="md:col-span-7 md:order-1 order-2 cadence-surface-panel p-5 space-y-3.5">
          {[
            { round: "Coding Screen", pct: 74, fillClass: "bg-confirmed" },
            { round: "Data Structures & Graphs", pct: 58, fillClass: "bg-brand" },
            { round: "SQL & Systems Fundamentals", pct: 81, fillClass: "bg-confirmed" },
          ].map((r) => (
            <div key={r.round} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-ink">{r.round}</span>
                <span className="font-mono-tabular text-muted">{r.pct}%</span>
              </div>
              <div className="cadence-progress-track">
                <div
                  className={`cadence-progress-fill ${r.fillClass}`}
                  style={{ width: `${r.pct}%` }}
                />
              </div>
            </div>
          ))}
          <div className="pt-2 border-t border-hairline flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
            <span>Peak accuracy window: 09:00–12:00</span>
            <span className="font-mono-tabular text-ink">1,000 Monte Carlo loops</span>
          </div>
        </div>
        <div className="md:col-span-5 md:order-2 order-1 space-y-2.5">
          <div className="text-xs font-mono-tabular text-accent font-semibold">
            04 · LOOP SIMULATOR
          </div>
          <h2 className="text-2xl font-semibold tracking-tight m-0 text-ink">
            Know where your hours pay off
          </h2>
          <p className="text-sm text-muted m-0 leading-relaxed">
            Run 1,000 simulated hiring loops against your live skill profile. Cadence surfaces your
            round-by-round pass odds, peak circadian study windows, fatigue inflection point, and
            the exact three skills with the highest return per study hour.
          </p>
        </div>
      </div>
    </div>
  );
}
