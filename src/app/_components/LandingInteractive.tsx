"use client";

import { ArrowRight, Check, Database, GitBranch, ListChecks, Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Kbd } from "@/components/ui/Kbd";
import { SegmentedTabs } from "@/components/ui/Tabs";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";
import { getDisplayPrice } from "@/lib/ux/pricingDisplay";

type WorkbenchTab = "queue" | "dag" | "sql";

const DEMO_QUEUE = [
  {
    id: "q1",
    title: "Course Schedule II",
    domain: "DSA",
    meta: "Priority Bottleneck · +3.2% Pass Odds",
    mins: "18m",
    status: "bottleneck" as const,
  },
  {
    id: "q2",
    title: "Department Top Three Salaries",
    domain: "SQL",
    meta: "PGlite Local · Window Ranking",
    mins: "10m",
    status: "provisional" as const,
  },
  {
    id: "q3",
    title: "PostgreSQL MVCC vs InnoDB Undo",
    domain: "Core CS",
    meta: "FSRS Review · Fading in 14h",
    mins: "4m",
    status: "info" as const,
  },
];

const DEMO_DAG_NODES = [
  { id: "n1", label: "Arrays & Hashing", pct: 94, tier: 1, status: "confirmed" as const },
  { id: "n2", label: "Graph BFS & DFS", pct: 84, tier: 2, status: "confirmed" as const },
  { id: "n3", label: "Topological Sort", pct: 42, tier: 3, status: "bottleneck" as const, roi: "+6.4%" },
  { id: "n4", label: "Tarjan SCC & Bridges", pct: 0, tier: 4, status: "neutral" as const },
];

export function LandingInteractivePreview() {
  const [tab, setTab] = useState<WorkbenchTab>("sql");
  const [checkedIds, setCheckedIds] = useState<string[]>(["q3"]);
  const [useDenseRank, setUseDenseRank] = useState(false);
  const [focusedNode, setFocusedNode] = useState<string>("n3");

  function toggleQueue(id: string) {
    setCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  return (
    <div className="overflow-hidden rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] shadow-[var(--shadow-card)]">
      {/* Workbench Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5">
        <SegmentedTabs
          ariaLabel="Interactive engine preview"
          value={tab}
          onChange={(v) => setTab(v as WorkbenchTab)}
          tabs={[
            { id: "queue", label: WORKSPACE_COPY["workbench.tab1"] },
            { id: "dag", label: WORKSPACE_COPY["workbench.tab2"] },
            { id: "sql", label: WORKSPACE_COPY["workbench.tab3"] },
          ]}
        />
        <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
          {tab === "sql" ? "In-Browser PGlite" : tab === "dag" ? "120 nodes · 6 tiers" : "3-item cap"}
        </span>
      </div>

      {/* Tab Body */}
      <div className="min-h-[348px] p-4">
        {tab === "queue" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
                <ListChecks size={14} className="text-[var(--brand-text)]" />
                <span>Today&apos;s Deterministic Queue</span>
              </div>
              <span className="font-mono text-[11px] tabular-nums text-[var(--status-confirmed)]">
                {checkedIds.length} / {DEMO_QUEUE.length} cleared
              </span>
            </div>

            <div className="divide-y divide-[var(--border-hairline)] rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
              {DEMO_QUEUE.map((item) => {
                const done = checkedIds.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={done}
                    onClick={() => toggleQueue(item.id)}
                    className="flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left bg-transparent border-0 hover:bg-[var(--bg-surface)] cursor-pointer transition-colors"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border ${
                          done
                            ? "border-[var(--status-confirmed)] bg-[var(--status-confirmed)] text-white"
                            : "border-[var(--border-strong)] bg-[var(--bg-elevated)]"
                        }`}
                      >
                        {done && <Check size={11} strokeWidth={2.5} />}
                      </span>
                      <div className="min-w-0">
                        <div
                          className={`text-[13px] font-medium ${
                            done ? "line-through text-[var(--text-muted)]" : "text-[var(--text-ink)]"
                          }`}
                        >
                          {item.title}
                        </div>
                        <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                          {item.meta}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge variant={done ? "confirmed" : item.status}>{item.domain}</Badge>
                      <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {item.mins}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-[12px]">
              <span className="text-[var(--text-secondary)]">Projected 4-Round Pass Odds</span>
              <span className="font-mono font-semibold tabular-nums text-[var(--text-ink)]">
                {(64.8 + checkedIds.length * 3.2).toFixed(1)}%{" "}
                <span className="text-[var(--status-confirmed)]">
                  (+{(checkedIds.length * 3.2).toFixed(1)}%)
                </span>
              </span>
            </div>
          </div>
        )}

        {tab === "dag" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
                <GitBranch size={14} className="text-[var(--brand-text)]" />
                <span>Prerequisite Propagation Chain</span>
              </div>
              <Badge variant="bottleneck">#1 Bottleneck Highlighted</Badge>
            </div>

            <div className="cadence-dag-grid rounded-[8px] border border-[var(--border-hairline)] p-4">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {DEMO_DAG_NODES.map((node) => {
                  const selected = focusedNode === node.id;
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => setFocusedNode(node.id)}
                      className={`rounded-[6px] border p-2.5 text-left cursor-pointer transition-colors ${
                        node.status === "bottleneck"
                          ? "border-[var(--brand-fill)] bg-[var(--brand-soft)]"
                          : selected
                            ? "border-[var(--border-strong)] bg-[var(--bg-elevated)]"
                            : "border-[var(--border-hairline)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-semibold text-[var(--text-ink)] truncate">
                          {node.label}
                        </span>
                        <span className="font-mono text-[10.5px] font-semibold tabular-nums text-[var(--text-secondary)]">
                          {node.pct > 0 ? `${node.pct}%` : "New"}
                        </span>
                      </div>
                      <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(6, node.pct)}%`,
                            backgroundColor:
                              node.status === "confirmed"
                                ? "var(--status-confirmed)"
                                : node.status === "bottleneck"
                                  ? "var(--brand-fill)"
                                  : "var(--text-muted)",
                          }}
                        />
                      </div>
                      <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-[var(--text-muted)]">
                        <span>Depth Tier {node.tier}</span>
                        {node.roi ? (
                          <span className="font-semibold text-[var(--brand-text)]">
                            {node.roi} Odds
                          </span>
                        ) : (
                          <span>{node.pct >= 80 ? "Mastered" : "Locked"}</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-[12px] text-[var(--text-secondary)]">
              Mastering <strong className="text-[var(--text-ink)]">Topological Sort</strong>{" "}
              implicitly reinforces <strong className="text-[var(--text-ink)]">Graph BFS &amp; DFS</strong>{" "}
              and unlocks <strong className="text-[var(--text-ink)]">Tarjan SCC</strong>.
            </div>
          </div>
        )}

        {tab === "sql" && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
                <Database size={14} className="text-[var(--brand-text)]" />
                <span>Department Top Three Salaries · PostgreSQL (PGlite)</span>
              </div>
              <button
                type="button"
                onClick={() => setUseDenseRank((v) => !v)}
                className="inline-flex h-7 items-center gap-1.5 rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 font-mono text-[11px] font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Sparkles size={12} className="text-[var(--brand-text)]" />
                {useDenseRank ? "Revert to RANK()" : "Swap in DENSE_RANK()"}
              </button>
            </div>

            {/* Monospace SQL Snippet */}
            <pre className="m-0 overflow-x-auto rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 font-mono text-[12px] leading-[1.6] text-[var(--text-ink)]">
              <code>
                <span style={{ color: "var(--syn-keyword)" }}>SELECT</span> dept, emp, salary,{" "}
                <span style={{ color: "var(--syn-function)", fontWeight: 600 }}>
                  {useDenseRank ? "DENSE_RANK()" : "RANK()"}
                </span>{" "}
                <span style={{ color: "var(--syn-keyword)" }}>OVER</span> (
                <span style={{ color: "var(--syn-keyword)" }}>PARTITION BY</span> dept{" "}
                <span style={{ color: "var(--syn-keyword)" }}>ORDER BY</span> salary{" "}
                <span style={{ color: "var(--syn-keyword)" }}>DESC</span>) AS rnk{"\n"}
                <span style={{ color: "var(--syn-keyword)" }}>FROM</span> employees;
              </code>
            </pre>

            {/* Cell-Level Diff Preview */}
            <div className="overflow-hidden rounded-[6px] border border-[var(--border-hairline)]">
              <div
                className={`flex items-center justify-between px-3 py-1.5 text-[11.5px] font-medium ${
                  useDenseRank
                    ? "bg-[var(--status-confirmed-soft)] text-[var(--status-confirmed)]"
                    : "bg-[var(--status-weak-soft)] text-[var(--status-weak)]"
                }`}
              >
                <span>
                  {useDenseRank
                    ? "Exact match · 4 rows × 4 cols"
                    : "2 cells differ · RANK() skipped rank 2 after the tie. Swap in DENSE_RANK()."}
                </span>
                <span className="font-mono text-[10.5px] tabular-nums">In-Browser PGlite</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse font-mono text-[12px] tabular-nums">
                  <thead className="bg-[var(--bg-surface)] border-b border-[var(--border-strong)]">
                    <tr>
                      {["dept", "emp", "salary", "rnk"].map((col) => (
                        <th
                          key={col}
                          className="px-2.5 py-1.5 text-left text-[11px] font-semibold text-[var(--text-secondary)]"
                        >
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {[
                      { dept: "Eng", emp: "Ava", salary: "185000", actual: "1", expected: "1" },
                      { dept: "Eng", emp: "Ben", salary: "185000", actual: "1", expected: "1" },
                      { dept: "Eng", emp: "Cal", salary: "172000", actual: "3", expected: "2" },
                      { dept: "Eng", emp: "Dia", salary: "160000", actual: "4", expected: "3" },
                    ].map((row) => {
                      const mismatch = !useDenseRank && row.actual !== row.expected;
                      return (
                        <tr key={row.emp} className="h-8 bg-[var(--bg-elevated)]">
                          <td className="px-2.5 text-[var(--text-secondary)]">{row.dept}</td>
                          <td className="px-2.5 text-[var(--text-ink)]">{row.emp}</td>
                          <td className="px-2.5 text-[var(--text-ink)]">{row.salary}</td>
                          <td
                            className={`px-2.5 ${
                              mismatch
                                ? "bg-[var(--status-weak-soft)] ring-1 ring-inset ring-[var(--status-weak)]"
                                : "text-[var(--text-ink)]"
                            }`}
                          >
                            {mismatch ? (
                              <span className="inline-flex items-center gap-1">
                                <span className="line-through text-[var(--status-weak)]">
                                  {row.actual}
                                </span>
                                <span className="text-[var(--text-muted)]">→</span>
                                <span className="font-semibold text-[var(--status-confirmed)]">
                                  {row.expected}
                                </span>
                              </span>
                            ) : (
                              row.expected
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const STARTER_FEATURES = [
  "Tier-0 foundations (18 nodes) + 10 preview Tier-1 nodes",
  "Adaptive daily queue powered by FSRS-6 spaced repetition (3 drills/day)",
  "In-browser Python WASM & PostgreSQL (PGlite WASM) sandbox (15 runs/day)",
  "2 generic study prompts/month with zero credit card required",
] as const;

const PRO_FEATURES = [
  "Tiers 0–4 full curriculum (90 nodes) · unlimited daily drills",
  "Full Cognitive FSRS-6 & BKT (FSRS-6, SSP-MMC, DAS3H, FIRe)",
  "40 Direct 1-Click AI Generations/mo + AI Mistake Autopsy Diff",
  "Unlimited Browser WASM + 50/day remote C++/Java/Go sandbox",
  "1,000-loop Gaussian Copula hiring readiness simulator",
] as const;

const ELITE_FEATURES = [
  "All 120 Nodes (Tiers 0–5 Staff Systems, Concurrency & DB Internals)",
  "150 Direct 1-Click AI Generations/mo + JD-to-DAG Company Sprint",
  "Private custom DAG nodes + 250/day remote sandbox runs",
  "All 5 Copula loops + Top-12 CRN sensitivity + Verified Transcript PDF",
] as const;

export function LandingPricingSection({ hasSession }: { hasSession: boolean }) {
  const [currency, setCurrency] = useState<"USD" | "INR">("INR");

  return (
    <section
      id="pricing"
      className="scroll-mt-16 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] py-16 md:py-20"
    >
      <div className="mx-auto max-w-[1120px] px-5 md:px-8 space-y-10">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="max-w-xl space-y-2">
            <div className="type-micro text-[var(--brand-text)]">PRICING &amp; PLANS</div>
            <h2 className="type-h1 m-0 text-[var(--text-ink)]">
              Start free. Upgrade when your interview sprint begins.
            </h2>
            <p className="m-0 text-[14.5px] leading-[1.6] text-[var(--text-secondary)]">
              Transparent INR UPI Sprint Passes (zero auto-renew) and global USD subscriptions.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <SegmentedTabs
              ariaLabel="Billing currency"
              value={currency}
              onChange={(v) => setCurrency(v as "USD" | "INR")}
              tabs={[
                { id: "INR", label: "INR (₹ UPI)" },
                { id: "USD", label: "USD ($)" },
              ]}
            />
            <Link
              href="/pricing"
              className="text-[12.5px] font-medium text-[var(--brand-text)] hover:underline no-underline"
            >
              Full comparison →
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          {/* Starter */}
          <div className="cadence-card-elevated flex flex-col justify-between gap-6 p-6">
            <div className="space-y-4">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h3 className="type-h3 m-0 text-[var(--text-ink)]">
                    {WORKSPACE_COPY["pricing.free.title"]}
                  </h3>
                  <p className="mt-1 mb-0 text-[12.5px] text-[var(--text-muted)]">
                    {WORKSPACE_COPY["pricing.free.sub"]}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span className="type-kpi text-[var(--text-ink)]">
                    {currency === "INR" ? "₹0" : "$0"}
                  </span>
                  <span className="block font-mono text-[11px] text-[var(--text-muted)]">
                    / month
                  </span>
                </div>
              </div>

              <ul className="m-0 list-none space-y-2.5 border-t border-[var(--border-hairline)] p-0 pt-4">
                {STARTER_FEATURES.map((feat) => (
                  <li
                    key={feat}
                    className="flex items-start gap-2 text-[13px] text-[var(--text-secondary)]"
                  >
                    <Check
                      size={14}
                      className="mt-0.5 shrink-0 text-[var(--status-confirmed)]"
                      aria-hidden="true"
                    />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>

            <Link
              href={hasSession ? "/today" : "/signup"}
              className="cadence-btn-secondary inline-flex h-[42px] w-full items-center justify-center gap-2 text-[13px] no-underline"
            >
              {hasSession ? "Open workspace" : "Start free"}
              <ArrowRight size={14} />
            </Link>
          </div>

          {/* Cadence Pro */}
          <div className="cadence-card-elevated flex flex-col justify-between gap-6 border-[var(--brand-border)] p-6">
            <div className="space-y-4">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="type-h3 m-0 text-[var(--text-ink)]">
                      {WORKSPACE_COPY["pricing.pro.title"]}
                    </h3>
                    <Badge variant="bottleneck">Recommended</Badge>
                  </div>
                  <p className="mt-1 mb-0 text-[12.5px] text-[var(--text-muted)]">
                    {WORKSPACE_COPY["pricing.pro.sub"]}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span className="type-kpi text-[var(--text-ink)]">
                    {getDisplayPrice("pro", currency, "monthly").formatted}
                  </span>
                  <span className="block font-mono text-[11px] text-[var(--text-muted)]">
                    / mo · {getDisplayPrice("pro", currency, "sprint_90d").formatted} / 90d
                  </span>
                </div>
              </div>

              <ul className="m-0 list-none space-y-2.5 border-t border-[var(--border-hairline)] p-0 pt-4">
                {PRO_FEATURES.map((feat) => (
                  <li
                    key={feat}
                    className="flex items-start gap-2 text-[13px] text-[var(--text-secondary)]"
                  >
                    <Check
                      size={14}
                      className="mt-0.5 shrink-0 text-[var(--brand-text)]"
                      aria-hidden="true"
                    />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>

            <Link
              href="/pricing?plan=pro"
              data-cta="primary"
              className="cadence-btn-primary inline-flex h-[42px] w-full items-center justify-center gap-2 text-[13px] no-underline"
            >
              {currency === "INR" ? "Get Pro · UPI Sprint" : "Upgrade to Pro"}
              <ArrowRight size={14} />
            </Link>
          </div>

          {/* Cadence Elite */}
          <div className="cadence-card-elevated flex flex-col justify-between gap-6 p-6">
            <div className="space-y-4">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="type-h3 m-0 text-[var(--text-ink)]">Cadence Elite</h3>
                    <Badge variant="confirmed">Staff / L5</Badge>
                  </div>
                  <p className="mt-1 mb-0 text-[12.5px] text-[var(--text-muted)]">
                    All 120 nodes, 150 Direct AI drills/mo, JD sprints &amp; verified transcript.
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span className="type-kpi text-[var(--text-ink)]">
                    {getDisplayPrice("elite", currency, "monthly").formatted}
                  </span>
                  <span className="block font-mono text-[11px] text-[var(--text-muted)]">
                    / mo · {getDisplayPrice("elite", currency, "sprint_90d").formatted} / 90d
                  </span>
                </div>
              </div>

              <ul className="m-0 list-none space-y-2.5 border-t border-[var(--border-hairline)] p-0 pt-4">
                {ELITE_FEATURES.map((feat) => (
                  <li
                    key={feat}
                    className="flex items-start gap-2 text-[13px] text-[var(--text-secondary)]"
                  >
                    <Check
                      size={14}
                      className="mt-0.5 shrink-0 text-[var(--status-confirmed)]"
                      aria-hidden="true"
                    />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>

            <Link
              href="/pricing?plan=elite"
              className="cadence-btn-secondary inline-flex h-[42px] w-full items-center justify-center gap-2 text-[13px] no-underline"
            >
              Explore Elite
              <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

export function LandingEditorialShowcase() {
  const ROWS = [
    {
      id: "skill-graph",
      kicker: "01 · KNOWLEDGE TOPOLOGY",
      title: "120-Node Prerequisite DAG with Implicit Review Credit",
      body: "Flat problem lists hide why you stall on Hard graphs or interval DP. Cadence maps 61 DSA, 15 PostgreSQL, and 44 Core CS nodes across 6 topological depth tiers so mastering a harder node reinforces its prerequisites automatically.",
      spec: ["6 Topological Depth Tiers", "Cubic Bezier Chain Highlighting", "Zero-Jitter Deterministic Layout"],
      codeTitle: "Skill Node Sensitivity",
      codeLines: [
        "dsa_topological_sort   pKnown=0.42   ROI: +3.2% Pass Odds",
        "sql_window_ranking     pKnown=0.58   ROI: +4.1% Pass Odds",
        "cs_db_mvcc             pKnown=0.61   Fading in 14h",
      ],
    },
    {
      id: "sql-sandbox",
      kicker: "02 · IN-BROWSER POSTGRESQL 16",
      title: "In-Browser PGlite Execution with Deterministic Cell Diff",
      body: "No remote container spin-up and no blunt Wrong Answer banners. Run real PostgreSQL (PGlite WASM) queries inside WebAssembly, inspect PK/FK table schemas, and see exact strikethrough cell diffs with plain-English trap diagnoses.",
      spec: ["In-Browser PostgreSQL Execution", "Inline Red → Emerald Cell Diff", "5s Runaway Recursive CTE Guard"],
      codeTitle: "Deterministic Trap Detector",
      codeLines: [
        "Actual:   (Eng, Cal, 172000, rnk=3)",
        "Expected: (Eng, Cal, 172000, rnk=2)",
        "Diagnosis: RANK() skipped rank 2 on tie. Swap in DENSE_RANK().",
      ],
    },
    {
      id: "engine",
      kicker: "03 · MONTE CARLO & AI BRIDGE",
      title: "1,000 Simulated Hiring Loops and Zero-Lock-In AI Bridge",
      body: "Switch between 4-Round SWE, Backend Heavy, and Startup 2-Round templates to watch your simulated offer odds recalculate immediately in-browser. Need custom drills? Compile a schema-enforced prompt for Claude, ChatGPT, or Gemini and import validated JSON directly.",
      spec: ["1,000 Seeded Client Loops", "FSRS-6 Live Interval Previews", "Bring-Your-Own-LLM JSON Bridge"],
      codeTitle: "Keyboard-First Studio",
      codeLines: [
        "G then T  → Focus Studio       ⌘↵   Run Sample Tests / SQL",
        "G then R  → 120-Node Skill DAG  1–4  Commit FSRS Grade",
        "⌘K        → Command Palette    ⌘⇧L  Toggle Light / Dark",
      ],
    },
  ];

  return (
    <div className="space-y-16 md:space-y-20">
      {ROWS.map((row, idx) => (
        <div
          key={row.id}
          id={row.id}
          className="scroll-mt-20 grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12"
        >
          <div className={`space-y-4 lg:col-span-6 ${idx % 2 === 1 ? "lg:order-2" : ""}`}>
            <div className="type-micro text-[var(--brand-text)]">{row.kicker}</div>
            <h2 className="type-h1 m-0 text-[var(--text-ink)]">{row.title}</h2>
            <p className="m-0 max-w-[65ch] text-[14.5px] leading-[1.6] text-[var(--text-secondary)]">
              {row.body}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {row.spec.map((pill) => (
                <Badge key={pill} variant="neutral">
                  {pill}
                </Badge>
              ))}
            </div>
          </div>

          <div className={`lg:col-span-6 ${idx % 2 === 1 ? "lg:order-1" : ""}`}>
            <div className="overflow-hidden rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] shadow-[var(--shadow-card)]">
              <div className="flex h-9 items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5">
                <span className="font-mono text-[11px] font-semibold text-[var(--text-secondary)]">
                  {row.codeTitle}
                </span>
                <span className="flex items-center gap-1">
                  <Kbd>⌘K</Kbd>
                </span>
              </div>
              <div className="space-y-1.5 p-4 font-mono text-[12px] leading-[1.6] tabular-nums text-[var(--text-ink)]">
                {row.codeLines.map((line) => (
                  <div
                    key={line}
                    className="rounded-[4px] bg-[var(--bg-surface)] px-2.5 py-1.5 border border-[var(--border-subtle)] overflow-x-auto whitespace-nowrap"
                  >
                    {line}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
