"use client";

import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Kbd } from "@/components/ui/Kbd";
import { SegmentedTabs } from "@/components/ui/Tabs";
import { PLAN_CATALOG } from "@/domain/engine/entitlements";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";
import { getDisplayPrice } from "@/lib/ux/pricingDisplay";

type WorkbenchTab = "queue" | "dag" | "sql";

const DEMO_QUEUE = [
  {
    id: "q1",
    title: "Course Schedule II",
    domain: "DSA",
    meta: "Biggest gap · +3.2% pass odds",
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
    <div className="min-w-0 overflow-hidden bg-[var(--bg-elevated)]">
      {/* Workbench Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule-ink)] bg-[var(--bg-canvas)] px-3 py-1.5">
        <SegmentedTabs
          ariaLabel="Interactive engine preview"
          value={tab}
          onChange={(v) => setTab(v as WorkbenchTab)}
          className="border-b-0"
          tabs={[
            { id: "queue", label: WORKSPACE_COPY["workbench.tab1"] },
            { id: "dag", label: WORKSPACE_COPY["workbench.tab2"] },
            { id: "sql", label: WORKSPACE_COPY["workbench.tab3"] },
          ]}
        />
        <span className="font-mono-tabular text-[10px] uppercase tracking-[0.085em] text-[var(--text-muted)]">
          {tab === "sql" ? "PostgreSQL 16" : tab === "dag" ? "120 skills · 6 tiers" : "3 drills a day"}
        </span>
      </div>

      {/* Tab Body */}
      <div className="min-h-[344px] min-w-0 p-3.5">
        {tab === "queue" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="type-micro">Today&apos;s queue</span>
              <span className="font-mono-tabular text-[11px] text-[var(--text-ink)]">
                {checkedIds.length} of {DEMO_QUEUE.length} done
              </span>
            </div>

            <div className="border-t border-[var(--rule-ink)]">
              {DEMO_QUEUE.map((item) => {
                const done = checkedIds.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={done}
                    onClick={() => toggleQueue(item.id)}
                    className="flex w-full items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-transparent py-2 text-left hover:bg-[var(--bg-surface)] cursor-pointer transition-colors border-x-0 border-t-0"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className={`mt-0.5 flex h-[14px] w-[14px] shrink-0 items-center justify-center rounded-[2px] border ${
                          done
                            ? "border-[var(--text-ink)] bg-[var(--text-ink)] text-[var(--bg-canvas)]"
                            : "border-[var(--border-strong)] bg-transparent"
                        }`}
                      >
                        {done && <Check size={10} strokeWidth={2.5} />}
                      </span>
                      <div className="min-w-0">
                        <div
                          className={`text-[12.5px] font-medium ${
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
                    <div className="flex shrink-0 items-center gap-2.5">
                      <Badge variant={done ? "confirmed" : item.status}>{item.domain}</Badge>
                      <span className="font-mono-tabular text-[11px] text-[var(--text-muted)] text-right min-w-[28px]">
                        {item.mins}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--rule-ink)] pt-2 font-mono-tabular text-[10.5px] text-[var(--text-muted)]">
              <span>
                Example queue ({checkedIds.length} of {DEMO_QUEUE.length} checked)
              </span>
              <span>Pass odds appear after the check</span>
            </div>
          </div>
        )}

        {tab === "dag" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="type-micro">Prerequisites</span>
              <Badge variant="bottleneck">Biggest gap</Badge>
            </div>

            <div className="cadence-dag-grid border border-[var(--border-hairline)] p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {DEMO_DAG_NODES.map((node) => {
                  const selected = focusedNode === node.id;
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => setFocusedNode(node.id)}
                      className={`border-0 border-t px-2 py-1.5 text-left cursor-pointer transition-colors ${
                        node.status === "bottleneck"
                          ? "border-t-[var(--brand-fill)] bg-[var(--brand-soft)]"
                          : selected
                            ? "border-t-[var(--text-ink)] bg-[var(--bg-surface)]"
                            : "border-t-[var(--rule-ink)] bg-transparent hover:bg-[var(--bg-surface)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-semibold text-[var(--text-ink)] truncate">
                          {node.label}
                        </span>
                        <span className="font-mono-tabular text-[10.5px] text-[var(--text-secondary)]">
                          {node.pct > 0 ? `${node.pct}%` : "New"}
                        </span>
                      </div>
                      <div className="mt-2 h-[2px] w-full bg-[var(--border-hairline)]">
                        <div
                          className="h-full"
                          style={{
                            width: `${Math.max(4, node.pct)}%`,
                            backgroundColor:
                              node.status === "bottleneck"
                                ? "var(--brand-fill)"
                                : "var(--text-ink)",
                          }}
                        />
                      </div>
                      <div className="mt-1.5 flex items-center justify-between font-mono-tabular text-[9.5px] uppercase text-[var(--text-muted)]">
                        <span>Tier {node.tier}</span>
                        {node.roi ? (
                          <span className="text-[var(--brand-text)]">
                            {node.roi} pass odds
                          </span>
                        ) : (
                          <span>{node.pct >= 80 ? "mastered" : "locked"}</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-[var(--rule-ink)] pt-2 text-[12px] text-[var(--text-secondary)]">
              Solving <strong className="text-[var(--text-ink)]">Topological Sort</strong> also
              counts toward <strong className="text-[var(--text-ink)]">Graph BFS and DFS</strong>,
              and unlocks <strong className="text-[var(--text-ink)]">Tarjan SCC</strong>.
            </div>
          </div>
        )}

        {tab === "sql" && (
          <div className="space-y-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="type-micro">Department Top Three Salaries · PostgreSQL 16</span>
              <button
                type="button"
                onClick={() => setUseDenseRank((v) => !v)}
                className="cadence-btn-secondary inline-flex h-7 items-center px-2.5 font-mono-tabular text-[11px]"
              >
                {useDenseRank ? "Back to RANK()" : "Use DENSE_RANK()"}
              </button>
            </div>

            {/* Monospace SQL Snippet */}
            <pre className="field m-0 overflow-x-auto p-3 font-mono text-[12px] leading-[1.6] text-[var(--text-ink)]">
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

            {/* Status Strip (hairline row, no fill) */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[var(--rule-ink)] py-1.5 text-[11.5px]">
              <span className={useDenseRank ? "text-[var(--text-ink)]" : "text-[var(--brand-text)]"}>
                {useDenseRank
                  ? "Match. 4 rows, 4 columns."
                  : "2 cells differ. RANK() skipped rank 2 after the tie. DENSE_RANK() does not."}
              </span>
              <span className="font-mono-tabular text-[10px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
                PostgreSQL 16
              </span>
            </div>

            {/* Cell-Level Diff Table */}
            <div className="cadence-table-wrap">
              <table>
                <thead>
                  <tr>
                    {["dept", "emp", "salary", "rnk"].map((col) => (
                      <th key={col} scope="col" className={col === "salary" || col === "rnk" ? "num" : ""}>
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[
                    { dept: "Eng", emp: "Ava", salary: "185000", actual: "1", expected: "1" },
                    { dept: "Eng", emp: "Ben", salary: "185000", actual: "1", expected: "1" },
                    { dept: "Eng", emp: "Cal", salary: "172000", actual: "3", expected: "2" },
                    { dept: "Eng", emp: "Dia", salary: "160000", actual: "4", expected: "3" },
                  ].map((row) => {
                    const mismatch = !useDenseRank && row.actual !== row.expected;
                    return (
                      <tr key={row.emp}>
                        <td className="text-[var(--text-secondary)]">{row.dept}</td>
                        <td>{row.emp}</td>
                        <td className="num">{row.salary}</td>
                        <td
                          className={`num ${
                            mismatch
                              ? "bg-[var(--brand-soft)] outline outline-1 -outline-offset-1 outline-[var(--brand-border)]"
                              : ""
                          }`}
                        >
                          {mismatch ? (
                            <span className="inline-flex items-center gap-1.5">
                              <span className="line-through text-[var(--brand-text)]">
                                {row.actual}
                              </span>
                              <span className="font-medium text-[var(--text-ink)]">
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
        )}
      </div>
    </div>
  );
}

const COMPARISON_ROWS: Array<{
  label: string;
  starter: string | boolean;
  pro: string | boolean;
  elite: string | boolean;
}> = [
  {
    label: PLAN_CATALOG.starter.highlights[0]!,
    starter: true,
    pro: PLAN_CATALOG.pro.highlights[0]!,
    elite: PLAN_CATALOG.elite.highlights[0]!,
  },
  {
    label: PLAN_CATALOG.starter.highlights[1]!,
    starter: true,
    pro: PLAN_CATALOG.pro.highlights[1]!,
    elite: true,
  },
  {
    label: PLAN_CATALOG.starter.highlights[2]!,
    starter: true,
    pro: PLAN_CATALOG.pro.highlights[3]!,
    elite: PLAN_CATALOG.elite.highlights[2]!,
  },
  {
    label: PLAN_CATALOG.starter.highlights[3]!,
    starter: true,
    pro: PLAN_CATALOG.pro.highlights[2]!,
    elite: PLAN_CATALOG.elite.highlights[1]!,
  },
  {
    label: PLAN_CATALOG.pro.highlights[4]!,
    starter: false,
    pro: true,
    elite: PLAN_CATALOG.elite.highlights[3]!,
  },
  {
    label: PLAN_CATALOG.elite.highlights[4]!,
    starter: false,
    pro: false,
    elite: true,
  },
];

function PlanCell({ value }: { value: string | boolean }) {
  if (value === true) {
    return <Check size={13} className="inline text-[var(--text-ink)]" aria-label="Included" />;
  }
  if (value === false) {
    return (
      <span className="font-mono-tabular text-[var(--text-disabled)]" aria-label="Not included">
        —
      </span>
    );
  }
  return <span className="text-[12.5px] text-[var(--text-secondary)]">{value}</span>;
}

export function LandingPricingSection({ hasSession }: { hasSession: boolean }) {
  const [currency, setCurrency] = useState<"USD" | "INR">("INR");

  return (
    <section
      id="pricing"
      className="scroll-mt-16 border-t border-[var(--rule-ink)] bg-[var(--bg-canvas)] py-14 md:py-18"
    >
      <div className="mx-auto max-w-[1160px] px-5 md:px-8 space-y-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="max-w-xl space-y-2">
            <div className="type-micro border-b border-[var(--rule-ink)] pb-2">Pricing</div>
            <h2 className="type-h1 m-0 text-[var(--text-ink)]">
              Free to start. Pay when you have a loop to prepare for.
            </h2>
            <p className="m-0 text-[14px] leading-[1.6] text-[var(--text-secondary)]">
              UPI passes in INR that do not auto-renew, and card subscriptions in USD.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <SegmentedTabs
              ariaLabel="Billing currency"
              value={currency}
              onChange={(v) => setCurrency(v as "USD" | "INR")}
              tabs={[
                { id: "INR", label: "INR (UPI)" },
                { id: "USD", label: "USD (card)" },
              ]}
            />
            <Link
              href="/pricing"
              className="font-mono-tabular text-[10.5px] uppercase tracking-[0.085em] text-[var(--text-ink)] hover:underline no-underline"
            >
              Compare all three plans
            </Link>
          </div>
        </div>

        {/* Desktop Comparison Table */}
        <div className="hidden md:block cadence-table-wrap border-t border-[var(--rule-ink)]">
          <table>
            <thead>
              <tr>
                <th scope="col" className="w-[34%] align-bottom py-4">
                  Plan
                </th>
                <th scope="col" className="w-[22%] align-top py-4 normal-case tracking-normal font-sans">
                  <div className="text-[13px] font-semibold text-[var(--text-ink)]">
                    {WORKSPACE_COPY["pricing.free.title"]}
                  </div>
                  <div className="mt-1 type-kpi-xl text-[var(--text-ink)]">
                    {currency === "INR" ? "₹0" : "$0"}
                  </div>
                  <div className="mt-0.5 font-mono-tabular text-[11px] text-[var(--text-muted)]">
                    / mo
                  </div>
                  <div className="mt-3">
                    <Link
                      href={hasSession ? "/today" : "/signup"}
                      className="cadence-btn-secondary inline-flex h-8 w-full items-center justify-center gap-1.5 text-[12px] no-underline"
                    >
                      {hasSession ? "Open workspace" : "Start free"}
                      <ArrowRight size={13} />
                    </Link>
                  </div>
                </th>
                <th
                  scope="col"
                  className="w-[22%] align-top py-4 normal-case tracking-normal font-sans border-t-2 border-t-[var(--text-ink)] bg-[var(--bg-surface)]"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold text-[var(--text-ink)]">
                      {WORKSPACE_COPY["pricing.pro.title"]}
                    </span>
                    <Badge variant="confirmed">For SDE-1 and SDE-2 loops</Badge>
                  </div>
                  <div className="mt-1 type-kpi-xl text-[var(--text-ink)]">
                    {getDisplayPrice("pro", currency, "monthly").formatted}
                  </div>
                  <div className="mt-0.5 font-mono-tabular text-[11px] text-[var(--text-muted)]">
                    / mo · {getDisplayPrice("pro", currency, "sprint_90d").formatted} / 90d
                  </div>
                  <div className="mt-3">
                    <Link
                      href="/pricing?plan=pro"
                      data-cta="primary"
                      className="cadence-btn-primary inline-flex h-8 w-full items-center justify-center gap-1.5 text-[12px] no-underline"
                    >
                      {currency === "INR" ? "Get Pro with UPI" : "Get Pro"}
                      <ArrowRight size={13} />
                    </Link>
                  </div>
                </th>
                <th scope="col" className="w-[22%] align-top py-4 normal-case tracking-normal font-sans">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold text-[var(--text-ink)]">Elite</span>
                    <Badge variant="neutral">For staff-level loops</Badge>
                  </div>
                  <div className="mt-1 type-kpi-xl text-[var(--text-ink)]">
                    {getDisplayPrice("elite", currency, "monthly").formatted}
                  </div>
                  <div className="mt-0.5 font-mono-tabular text-[11px] text-[var(--text-muted)]">
                    / mo · {getDisplayPrice("elite", currency, "sprint_90d").formatted} / 90d
                  </div>
                  <div className="mt-3">
                    <Link
                      href="/pricing?plan=elite"
                      className="cadence-btn-secondary inline-flex h-8 w-full items-center justify-center gap-1.5 text-[12px] no-underline"
                    >
                      See Elite
                      <ArrowRight size={13} />
                    </Link>
                  </div>
                </th>
              </tr>
            </thead>
            <tbody>
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.label} className="h-[30px]">
                  <td className="text-[12.5px] font-medium text-[var(--text-ink)]">{row.label}</td>
                  <td>
                    <PlanCell value={row.starter} />
                  </td>
                  <td className="bg-[var(--bg-surface)]">
                    <PlanCell value={row.pro} />
                  </td>
                  <td>
                    <PlanCell value={row.elite} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile Stacked Blocks (no horizontal scroll) */}
        <div className="space-y-6 md:hidden">
          {[
            {
              key: "starter",
              name: WORKSPACE_COPY["pricing.free.title"],
              sub: WORKSPACE_COPY["pricing.free.sub"],
              price: currency === "INR" ? "₹0" : "$0",
              suffix: "/ mo",
              features: PLAN_CATALOG.starter.highlights,
              href: hasSession ? "/today" : "/signup",
              cta: hasSession ? "Open workspace" : "Start free",
              primary: false,
            },
            {
              key: "pro",
              name: WORKSPACE_COPY["pricing.pro.title"],
              sub: WORKSPACE_COPY["pricing.pro.sub"],
              price: getDisplayPrice("pro", currency, "monthly").formatted,
              suffix: `/ mo · ${getDisplayPrice("pro", currency, "sprint_90d").formatted} / 90d`,
              features: PLAN_CATALOG.pro.highlights,
              href: "/pricing?plan=pro",
              cta: currency === "INR" ? "Get Pro with UPI" : "Get Pro",
              primary: true,
            },
            {
              key: "elite",
              name: "Elite",
              sub: "All 120 skills, 150 generated drills a month, company sprints and a transcript PDF.",
              price: getDisplayPrice("elite", currency, "monthly").formatted,
              suffix: `/ mo · ${getDisplayPrice("elite", currency, "sprint_90d").formatted} / 90d`,
              features: PLAN_CATALOG.elite.highlights,
              href: "/pricing?plan=elite",
              cta: "See Elite",
              primary: false,
            },
          ].map((plan) => (
            <div
              key={plan.key}
              className={`border-t pt-4 space-y-3 ${
                plan.primary ? "border-t-2 border-[var(--text-ink)]" : "border-[var(--rule-ink)]"
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-mono-tabular text-[10px] uppercase tracking-[0.085em] text-[var(--text-muted)]">
                  {plan.name}
                </span>
                <div className="text-right">
                  <span className="type-kpi text-[var(--text-ink)]">{plan.price}</span>
                  <span className="ml-1.5 font-mono-tabular text-[11px] text-[var(--text-muted)]">
                    {plan.suffix}
                  </span>
                </div>
              </div>
              <p className="m-0 text-[12.5px] text-[var(--text-muted)]">{plan.sub}</p>
              <ul className="m-0 list-none space-y-1.5 p-0 text-[12.5px] text-[var(--text-secondary)]">
                {plan.features.map((feat) => (
                  <li key={feat} className="flex items-start gap-2">
                    <Check size={13} className="mt-0.5 shrink-0 text-[var(--text-ink)]" aria-hidden="true" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
              <Link
                href={plan.href}
                data-cta={plan.primary ? "primary" : undefined}
                className={`${
                  plan.primary ? "cadence-btn-primary" : "cadence-btn-secondary"
                } inline-flex h-10 w-full items-center justify-center gap-1.5 text-[13px] no-underline`}
              >
                {plan.cta}
                <ArrowRight size={13} />
              </Link>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function LandingEditorialShowcase() {
  const ROWS = [
    {
      id: "skill-graph",
      kicker: "01 · Skill graph",
      title: "120 skills, wired to their prerequisites",
      body: "A flat problem list cannot tell you why graph problems stall you. Cadence puts 61 algorithms, 15 SQL and 44 core CS skills into 6 tiers, so a hard solve also counts toward the skills underneath it.",
      spec: ["6 tiers", "Prerequisite chain on hover", "Fixed node positions"],
      codeTitle: "Sample output",
      codeLines: [
        "dsa_topological_sort   pKnown=0.42   ROI: +3.2% pass odds",
        "sql_window_ranking     pKnown=0.58   ROI: +4.1% pass odds",
        "cs_db_mvcc             pKnown=0.61   Due for review",
        "Sample data, not your account.",
      ],
    },
    {
      id: "sql-sandbox",
      kicker: "02 · SQL in the browser",
      title: "PostgreSQL 16 in the tab, with cell-level diffs",
      body: "Your query runs in the browser, so there is no container to wait for. You see the schema, the rows you got, the rows you should have got, and which cells differ.",
      spec: ["PostgreSQL 16", "Cell-level diff", "5-second timeout on runaway queries"],
      codeTitle: "Sample output",
      codeLines: [
        "Actual:   (Eng, Cal, 172000, rnk=3)",
        "Expected: (Eng, Cal, 172000, rnk=2)",
        "Diagnosis: RANK() skipped rank 2 on the tie. Use DENSE_RANK().",
      ],
    },
    {
      id: "engine",
      kicker: "03 · Pass odds and the prompt bridge",
      title: "1,000 simulated loops, and a bridge to your own model",
      body: "Pick a loop: 4 rounds for general SWE, backend-heavy, or a 2-round startup loop. Pass odds recalculate in the browser. When you want drills we do not have, compile a prompt for Claude, ChatGPT or Gemini and import the JSON back.",
      spec: ["1,000 seeded loops", "Next review interval, before you rate", "Any model, validated on import"],
      codeTitle: "Keyboard",
      codeLines: [
        "G then T  Today           ⌘↵   Run",
        "G then R  Skill graph     1 to 4  Rate recall",
        "⌘K        Commands        ⌘⇧L  Toggle dark mode",
      ],
    },
  ];

  return (
    <div className="space-y-16 md:space-y-20">
      {ROWS.map((row, idx) => (
        <div
          key={row.id}
          id={row.id}
          className="scroll-mt-20 grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-12"
        >
          <div className={`space-y-4 lg:col-span-6 ${idx % 2 === 1 ? "lg:order-2" : ""}`}>
            <div className="type-micro border-b border-[var(--rule-ink)] pb-2">{row.kicker}</div>
            <h2 className="type-h1 m-0 text-[var(--text-ink)]">{row.title}</h2>
            <p className="m-0 max-w-[60ch] text-[14px] leading-[1.62] text-[var(--text-secondary)]">
              {row.body}
            </p>
            <ul className="m-0 list-none border-t border-[var(--border-subtle)] p-0">
              {row.spec.map((item) => (
                <li
                  key={item}
                  className="flex items-center gap-2 border-b border-[var(--border-subtle)] py-1.5 font-mono-tabular text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-secondary)]"
                >
                  <span aria-hidden="true" className="inline-block h-1 w-1 shrink-0 bg-[var(--text-ink)]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className={`min-w-0 lg:col-span-6 ${idx % 2 === 1 ? "lg:order-1" : ""}`}>
            <div className="border border-[var(--border-strong)] bg-[var(--bg-elevated)]">
              <div className="flex h-8 items-center justify-between border-b border-[var(--rule-ink)] bg-[var(--bg-canvas)] px-3">
                <span className="font-mono-tabular text-[10px] uppercase tracking-[0.085em] text-[var(--text-muted)]">
                  {row.codeTitle}
                </span>
                <Kbd>⌘K</Kbd>
              </div>
              <div className="feed-stock font-mono-tabular text-[11.5px] leading-[1.6] text-[var(--text-ink)]">
                {row.codeLines.map((line, i) => (
                  <div
                    key={line}
                    className={`overflow-x-auto whitespace-nowrap px-3 py-1.5 ${
                      i < row.codeLines.length - 1 ? "border-b border-[var(--border-subtle)]" : ""
                    }`}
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
