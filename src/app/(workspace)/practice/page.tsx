"use client";

import { ArrowRight, Filter, Search, Zap } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, Suspense, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Kbd } from "@/components/ui/Kbd";
import { apiFetch } from "../../_components/api-client";
import { WorkspaceSkeleton } from "../../_components/Skeleton";
import { SqlDrillRunner, warmBrowserPglite } from "../../_components/SqlDrillRunner";
import { useToast } from "../../_components/ToastProvider";
import { useWorkspace } from "../../_components/WorkspaceContext";

type HubMode = "drills" | "speedrun" | "sql";

const SPEEDRUN_PROMPTS = [
  {
    constraint: "Find the longest subarray with at most K distinct integers in O(N) time.",
    options: ["Variable Sliding Window", "Binary Search on Answer", "Union-Find (DSU)", "Interval DP"],
    answer: 0,
  },
  {
    constraint: "Return a valid course completion order given directed prerequisite pairs [a, b].",
    options: ["Monotonic Stack", "Topological Sort (Kahn)", "Two Heaps Median", "Trie Prefix Search"],
    answer: 1,
  },
  {
    constraint: "Compute the top 3 unique salaries per department without skipping ranks on ties.",
    options: ["ROW_NUMBER() OVER", "RANK() OVER", "DENSE_RANK() OVER", "LAG() OVER"],
    answer: 2,
  },
  {
    constraint: "Find the minimum eating speed K so Koko finishes all banana piles within H hours.",
    options: ["Prefix Sums", "Binary Search on Answer", "Floyd-Warshall", "Monotonic Deque"],
    answer: 1,
  },
  {
    constraint: "Maintain the running median of an unbounded integer stream in O(log N) per insert.",
    options: ["Two Heaps (Min + Max)", "Segment Tree", "Sliding Window", "Topological Sort"],
    answer: 0,
  },
  {
    constraint: "Merge overlapping calendar intervals and return the minimal non-overlapping set.",
    options: ["Bitmask DP", "Sort by Start + Sweep", "Dijkstra Shortest Path", "KMP Rolling Hash"],
    answer: 1,
  },
] as const;

interface ProfileSkillRow {
  id: string;
  p_mastery: number;
  counted_solves: number;
  assisted_solves?: number;
  last_evidence_at?: number | null;
}

function PracticeHubInner() {
  const searchParams = useSearchParams();
  const initialTab = searchParams.get("tab");
  const { authLoading, catalog, profileCache, setProfileCache } = useWorkspace();
  const { pushToast } = useToast();

  const [mode, setMode] = useState<HubMode>(initialTab === "sql" ? "sql" : "drills");
  const [domainFilter, setDomainFilter] = useState<"all" | "dsa" | "sql" | "core_cs">("all");
  const [search, setSearch] = useState("");
  const [expandedSkillId, setExpandedSkillId] = useState<string | null>(null);
  const [selectedSqlId, setSelectedSqlId] = useState("");
  const [skills, setSkills] = useState<ProfileSkillRow[]>(
    ((profileCache as { skills?: ProfileSkillRow[] } | null)?.skills ?? []),
  );

  // 60-second Pattern Speedrun state
  const [speedrunActive, setSpeedrunActive] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(60);
  const [srIndex, setSrIndex] = useState(0);
  const [srCorrect, setSrCorrect] = useState(0);
  const [srTotal, setSrTotal] = useState(0);
  const [srFlash, setSrFlash] = useState<{ idx: number; ok: boolean } | null>(null);

  useEffect(() => {
    if (mode === "sql") void warmBrowserPglite();
  }, [mode]);

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await apiFetch<{ skills?: ProfileSkillRow[] }>("/api/profile");
      if (!active || !res.ok || !res.data) return;
      setSkills(res.data.skills ?? []);
      setProfileCache(res.data);
    })();
    return () => {
      active = false;
    };
  }, [setProfileCache]);

  useEffect(() => {
    if (!selectedSqlId && catalog?.sqlDrills[0]) {
      setSelectedSqlId(catalog.sqlDrills[0].id);
    }
  }, [catalog?.sqlDrills, selectedSqlId]);

  // Speedrun countdown
  useEffect(() => {
    if (!speedrunActive) return;
    if (secondsLeft <= 0) {
      setSpeedrunActive(false);
      return;
    }
    const id = window.setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(id);
  }, [secondsLeft, speedrunActive]);

  // Speedrun keyboard 1-4
  useEffect(() => {
    if (mode !== "speedrun" || !speedrunActive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("input,textarea")) return;
      if (e.key === "1" || e.key === "2" || e.key === "3" || e.key === "4") {
        e.preventDefault();
        const choice = Number(e.key) - 1;
        const q = SPEEDRUN_PROMPTS[srIndex % SPEEDRUN_PROMPTS.length]!;
        const ok = choice === q.answer;
        setSrFlash({ idx: choice, ok });
        setSrTotal((t) => t + 1);
        if (ok) setSrCorrect((c) => c + 1);
        setTimeout(() => {
          setSrFlash(null);
          setSrIndex((i) => i + 1);
        }, 180);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, speedrunActive, srIndex]);

  const skillMap = useMemo(() => new Map(skills.map((s) => [s.id, s])), [skills]);
  const nodeNameMap = useMemo(
    () => new Map((catalog?.dagNodes ?? []).map((n) => [n.id, n.name])),
    [catalog?.dagNodes],
  );
  const generatedDrills = useMemo(
    () => (catalog?.items ?? []).filter((it) => it.tags.includes("ai_generated")),
    [catalog?.items],
  );

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (catalog?.dagNodes ?? [])
      .map((node) => {
        const s = skillMap.get(node.id);
        const pKnown = s?.p_mastery ?? 0.1;
        const attempts =
          (s?.counted_solves ?? 0) +
          (s?.assisted_solves ?? 0) +
          (s?.last_evidence_at !== null && s?.last_evidence_at !== undefined ? 1 : 0);
        const gapPct = Math.round((1 - pKnown) * 100);
        return {
          node,
          pKnown,
          attempts,
          gapPct,
          nextReview: attempts === 0 ? "Not started" : pKnown >= 0.8 ? "Scheduled" : "Due for review",
        };
      })
      .filter((r) => {
        if (domainFilter !== "all" && r.node.domain !== domainFilter) return false;
        if (q && !r.node.name.toLowerCase().includes(q) && !r.node.category.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.gapPct - a.gapPct || a.node.name.localeCompare(b.node.name));
  }, [catalog?.dagNodes, domainFilter, search, skillMap]);

  if (authLoading || !catalog) {
    return <WorkspaceSkeleton label="Loading" />;
  }

  const activeSql =
    catalog.sqlDrills.find((d) => d.id === selectedSqlId) ?? catalog.sqlDrills[0] ?? null;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <div className="type-micro text-[var(--brand-text)]">Practice</div>
        <h1 className="type-h1 m-0 text-[var(--text-ink)]">Practice</h1>
        <p className="m-0 text-[13.5px] text-[var(--text-secondary)]">
          Sorted by how much each skill would move your pass odds.
        </p>
      </div>

      {/* AI Mistake Autopsy door: a learner who knows they got something wrong can get here
          without knowing the feature exists. */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-4 py-3">
        <div className="min-w-0 space-y-1">
          <div className="type-micro text-[var(--brand-text)]">AI mistake autopsy</div>
          <p className="m-0 text-[13px] text-[var(--text-secondary)]">
            Got something wrong? Turn the miss into a drill on the exact skill that slipped.
          </p>
        </div>
        <Link
          href="/today?autopsy=1"
          className="inline-flex shrink-0 items-center gap-1 rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-ink)] no-underline hover:bg-[var(--bg-subtle)]"
        >
          Open mistake autopsy
          <ArrowRight size={12} />
        </Link>
      </section>

      {/* 3-Position Ruled Mode Selector */}
      <div className="grid grid-cols-1 md:grid-cols-3 border-t border-[var(--rule-ink-strong)]">
        {[
          {
            id: "drills" as const,
            idx: "01",
            title: "Drills",
            desc: "All 120 skills, sorted by how much each would move your pass odds.",
          },
          {
            id: "speedrun" as const,
            idx: "02",
            title: "60-second speedrun",
            desc: "Read a constraint, pick the pattern. Keys 1 to 4.",
          },
          {
            id: "sql" as const,
            idx: "03",
            title: "SQL lab",
            desc: `${catalog.sqlDrills.length} PostgreSQL drills that run in your browser.`,
          },
        ].map((card, i) => {
          const active = mode === card.id;
          return (
            <button
              key={card.id}
              type="button"
              aria-pressed={active}
              onClick={() => setMode(card.id)}
              className={`relative flex flex-col gap-1 border-0 border-b md:border-b-0 ${
                i > 0 ? "md:border-l" : ""
              } border-[var(--rule-ink)] bg-transparent px-0 md:px-4 py-3 text-left cursor-pointer transition-colors hover:bg-[var(--bg-surface)]`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 top-0 h-[2px] bg-[var(--text-ink)]"
                />
              )}
              <span className="flex items-baseline gap-2 text-[13px] font-semibold text-[var(--text-ink)]">
                <span className="font-mono-tabular text-[10.5px] font-normal text-[var(--text-muted)]">
                  {card.idx}
                </span>
                <span>{card.title}</span>
              </span>
              <p className="m-0 pl-6 text-[12px] leading-[1.45] text-[var(--text-muted)]">
                {card.desc}
              </p>
            </button>
          );
        })}
      </div>

      {/* MODE 1: Targeted Skill Drills Table */}
      {mode === "drills" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: "All (120)" },
                  { id: "dsa", label: "DSA" },
                  { id: "sql", label: "SQL" },
                  { id: "core_cs", label: "Core CS" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={domainFilter === f.id}
                  onClick={() => setDomainFilter(f.id)}
                  className="cadence-pill"
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search
                size={14}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
              />
              <input
                data-cadence-search="true"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter skills (/)..."
                aria-label="Filter skills"
                className="h-9 w-[220px] rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] pl-8 pr-3 text-[13px] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-fill)]"
              />
            </div>
          </div>

          {generatedDrills.length > 0 && (
            <section className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] overflow-hidden">
              <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2.5">
                <span className="type-micro text-[var(--text-muted)]">Generated drills</span>
                <Badge variant="neutral">{generatedDrills.length}</Badge>
              </div>
              <ul className="m-0 divide-y divide-[var(--border-subtle)] list-none p-0">
                {generatedDrills.map((item) => {
                  const subId = item.subskills[0] ?? "";
                  const subName = nodeNameMap.get(subId) ?? subId;
                  return (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-[var(--bg-surface)] transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium text-[var(--text-ink)]">
                          {item.title}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">{subName}</div>
                      </div>
                      <Link
                        href={`/today?item=${encodeURIComponent(item.id)}`}
                        className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-[var(--text-ink)] hover:text-[var(--brand-text)] no-underline"
                      >
                        Practice
                        <ArrowRight size={12} />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {rows.length === 0 ? (
            <EmptyState
              icon={<Filter size={18} />}
              title={`No skill matches "${search || domainFilter}"`}
              description="Clear the filters to see all 120 skills."
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSearch("");
                    setDomainFilter("all");
                  }}
                >
                  Reset filters
                </Button>
              }
            />
          ) : (
            <div className="cadence-table-wrap border-t border-[var(--rule-ink)]">
              <table className="min-w-[540px]">
                <thead>
                  <tr>
                    <th scope="col">Skill</th>
                    <th scope="col">Domain</th>
                    <th scope="col">Mastery</th>
                    <th scope="col" className="hidden sm:table-cell">
                      Next review
                    </th>
                    <th scope="col" className="num">Gap</th>
                    <th scope="col" className="num">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const expanded = expandedSkillId === r.node.id;
                    return (
                      <Fragment key={r.node.id}>
                        <tr
                          onClick={() => setExpandedSkillId(expanded ? null : r.node.id)}
                          className="h-[30px] cursor-pointer"
                        >
                          <td>
                            <div className="text-[12.5px] font-medium text-[var(--text-ink)]">
                              {r.node.name}
                            </div>
                          </td>
                          <td className="font-mono-tabular text-[10px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
                            {r.node.domain === "core_cs" ? "Core CS" : r.node.domain.toUpperCase()}
                          </td>
                          <td className="w-36 font-mono-tabular text-[11.5px] text-[var(--text-secondary)]">
                            {r.attempts === 0 ? "Not assessed" : `${Math.round(r.pKnown * 100)}%`}
                          </td>
                          <td className="font-mono-tabular text-[11.5px] text-[var(--text-muted)] hidden sm:table-cell">
                            {r.nextReview}
                          </td>
                          <td className="num font-mono-tabular text-[11.5px] text-[var(--text-secondary)]">
                            {r.attempts === 0 ? "No attempts" : `${r.gapPct}% gap`}
                          </td>
                          <td className="num" onClick={(e) => e.stopPropagation()}>
                            <Link
                              href={`/today?skill=${encodeURIComponent(r.node.id)}`}
                              className="inline-flex items-center gap-1 font-mono-tabular text-[11.5px] text-[var(--text-ink)] hover:underline no-underline"
                            >
                              Practice →
                            </Link>
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="bg-[var(--bg-surface)]">
                            <td colSpan={6} className="border-b border-[var(--rule-ink)] px-3 py-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-3 text-[12px]">
                                <div className="space-y-0.5">
                                  <div className="font-mono-tabular text-[10px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
                                    {r.node.category}
                                  </div>
                                  <div className="text-[var(--text-secondary)]">
                                    {r.attempts > 0
                                      ? `${r.attempts} solves · ${Math.round(r.pKnown * 100)}% assessed · ${r.nextReview}`
                                      : "No attempts yet."}
                                  </div>
                                </div>
                                <Link
                                  href={`/today?skill=${encodeURIComponent(r.node.id)}`}
                                  className="cadence-btn-primary inline-flex h-7 items-center gap-1.5 px-2.5 text-[12px] no-underline"
                                >
                                  Practice
                                  <ArrowRight size={12} />
                                </Link>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MODE 2: 60s Pattern Speedrun */}
      {mode === "speedrun" && (
        <div className="mx-auto max-w-[680px] rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <div className="type-micro text-[var(--brand-text)]">60-second speedrun</div>
              <h2 className="type-h2 m-0 text-[var(--text-ink)]">
                Match the constraint to the pattern
              </h2>
            </div>
            <div className="font-mono text-[22px] font-bold tabular-nums text-[var(--text-ink)]">
              00:{String(secondsLeft).padStart(2, "0")}
            </div>
          </div>

          {!speedrunActive && srTotal === 0 ? (
            <div className="space-y-4 border-t border-[var(--border-hairline)] pt-4">
              <p className="m-0 text-[13.5px] text-[var(--text-secondary)]">
                Press <Kbd hideOnTouch={false}>1</Kbd> to <Kbd hideOnTouch={false}>4</Kbd>. Name the
                pattern in under three seconds.
              </p>
              <Button
                variant="primary"
                size="lg"
                onClick={() => {
                  setSecondsLeft(60);
                  setSrCorrect(0);
                  setSrTotal(0);
                  setSrIndex(0);
                  setSpeedrunActive(true);
                }}
              >
                Start
                <Zap size={14} />
              </Button>
            </div>
          ) : !speedrunActive && srTotal > 0 ? (
            <div className="space-y-4 border-t border-[var(--border-hairline)] pt-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                  <div className="type-micro text-[var(--text-muted)]">Accuracy</div>
                  <div className="mt-1 type-kpi text-[var(--text-ink)]">
                    {Math.round((srCorrect / srTotal) * 100)}%
                  </div>
                </div>
                <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                  <div className="type-micro text-[var(--text-muted)]">Answered</div>
                  <div className="mt-1 type-kpi text-[var(--text-ink)]">
                    {srCorrect} / {srTotal}
                  </div>
                </div>
              </div>
              <Button
                variant="primary"
                onClick={() => {
                  setSecondsLeft(60);
                  setSrCorrect(0);
                  setSrTotal(0);
                  setSrIndex(0);
                  setSpeedrunActive(true);
                }}
              >
                Go again
              </Button>
            </div>
          ) : (
            (() => {
              const q = SPEEDRUN_PROMPTS[srIndex % SPEEDRUN_PROMPTS.length]!;
              return (
                <div className="space-y-4 border-t border-[var(--border-hairline)] pt-4">
                  <p className="m-0 text-[15px] font-medium leading-[1.5] text-[var(--text-ink)]">
                    {q.constraint}
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {q.options.map((opt, idx) => {
                      const flash = srFlash?.idx === idx;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => {
                            const ok = idx === q.answer;
                            setSrFlash({ idx, ok });
                            setSrTotal((t) => t + 1);
                            if (ok) setSrCorrect((c) => c + 1);
                            setTimeout(() => {
                              setSrFlash(null);
                              setSrIndex((i) => i + 1);
                            }, 180);
                          }}
                          className={`flex min-h-[48px] items-center gap-2.5 rounded-[6px] border px-3 text-left text-[13px] font-medium cursor-pointer transition-colors ${
                            flash
                              ? srFlash.ok
                                ? "border-[var(--status-confirmed)] bg-[var(--status-confirmed-soft)] text-[var(--status-confirmed)]"
                                : "border-[var(--status-weak)] bg-[var(--status-weak-soft)] text-[var(--status-weak)]"
                              : "border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-ink)] hover:bg-[var(--bg-surface)]"
                          }`}
                        >
                          <Kbd hideOnTouch={false}>{idx + 1}</Kbd>
                          <span>{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-between font-mono text-[11.5px] text-[var(--text-muted)]">
                    <span>
                      Score: {srCorrect} / {srTotal}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSpeedrunActive(false)}
                      className="text-[var(--text-muted)] hover:text-[var(--text-ink)] bg-transparent border-0 cursor-pointer"
                    >
                      End round
                    </button>
                  </div>
                </div>
              );
            })()
          )}
        </div>
      )}

      {/* MODE 3: Standalone PGlite SQL Lab */}
      {mode === "sql" && activeSql && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <select
              aria-label="Select SQL drill"
              value={activeSql.id}
              onChange={(e) => setSelectedSqlId(e.target.value)}
              className="h-9 max-w-md rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 text-[13px] font-medium text-[var(--text-ink)]"
            >
              {catalog.sqlDrills.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
            <span className="font-mono text-[11.5px] text-[var(--text-muted)]">
              {catalog.sqlDrills.length} PostgreSQL drills, running in your browser
            </span>
          </div>

          <div className="min-h-[540px] overflow-hidden rounded-[8px] border border-[var(--border-hairline)]">
            <SqlDrillRunner
              drill={activeSql}
              onAttemptLogged={() =>
                pushToast({ title: "Attempt logged", tone: "success" })
              }
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default function PracticePage() {
  return (
    <Suspense fallback={<WorkspaceSkeleton label="Loading" />}>
      <PracticeHubInner />
    </Suspense>
  );
}
