"use client";

import { ArrowRight, Filter, Lock, Search, Zap } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Kbd } from "@/components/ui/Kbd";
import { apiFetch } from "../../_components/api-client";
import { WorkspaceSkeleton } from "../../_components/Skeleton";
import { SqlDrillRunner, warmBrowserPglite } from "../../_components/SqlDrillRunner";
import { useToast } from "../../_components/ToastProvider";
import { useWorkspace } from "../../_components/WorkspaceContext";
import { Card } from "@/components/ui/Card";
import { Progress } from "@/components/ui/Progress";
import { SKILL_COUNT } from "@/lib/copy/skill-count";

type HubMode = "drills" | "speedrun" | "sql";

const SPEEDRUN_PROMPTS = [
  {
    constraint: "Find the longest subarray with at most K distinct integers in O(N) time.",
    options: [
      "Variable Sliding Window",
      "Binary Search on Answer",
      "Union-Find (DSU)",
      "Interval DP",
    ],
    answer: 0,
  },
  {
    constraint: "Return a valid course completion order given directed prerequisite pairs [a, b].",
    options: [
      "Monotonic Stack",
      "Topological Sort (Kahn)",
      "Two Heaps Median",
      "Trie Prefix Search",
    ],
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
    constraint:
      "Maintain the running median of an unbounded integer stream in O(log N) per insert.",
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
  // The library keeps its filter and search across a drill round trip: starting a drill
  // leaves the page, and coming back to an unfiltered list loses the learner's place.
  const [domainFilter, setDomainFilter] = useState<"all" | "dsa" | "sql" | "core_cs">(() => {
    if (typeof window === "undefined") return "all";
    const saved = window.sessionStorage.getItem("cadence-practice-domain");
    return saved === "dsa" || saved === "sql" || saved === "core_cs" ? saved : "all";
  });
  const [search, setSearch] = useState(() => {
    if (typeof window === "undefined") return "";
    return window.sessionStorage.getItem("cadence-practice-search") ?? "";
  });

  useEffect(() => {
    window.sessionStorage.setItem("cadence-practice-domain", domainFilter);
  }, [domainFilter]);

  useEffect(() => {
    window.sessionStorage.setItem("cadence-practice-search", search);
  }, [search]);
  const [expandedSkillId, setExpandedSkillId] = useState<string | null>(null);
  // The grid grew with the DAG: 140 cards is 140 progress bars, badges and buttons mounted at
  // once, and every keystroke in the filter box re-rendered all of them. The grid draws a page
  // at a time and the rest arrive on request.
  const [visibleSkillCount, setVisibleSkillCount] = useState(30);
  const [selectedSqlId, setSelectedSqlId] = useState("");
  const [skills, setSkills] = useState<ProfileSkillRow[]>(
    (profileCache as { skills?: ProfileSkillRow[] } | null)?.skills ?? [],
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
          nextReview:
            attempts === 0 ? "Not started" : pKnown >= 0.8 ? "Scheduled" : "Due for review",
        };
      })
      .filter((r) => {
        if (domainFilter !== "all" && r.node.domain !== domainFilter) return false;
        if (
          q &&
          !r.node.name.toLowerCase().includes(q) &&
          !r.node.category.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          Number(Boolean(a.node.locked)) - Number(Boolean(b.node.locked)) ||
          b.gapPct - a.gapPct ||
          a.node.name.localeCompare(b.node.name),
      );
  }, [catalog?.dagNodes, domainFilter, search, skillMap]);

  if (authLoading || !catalog) {
    return <WorkspaceSkeleton label="Loading" />;
  }

  const activeSql =
    catalog.sqlDrills.find((d) => d.id === selectedSqlId) ?? catalog.sqlDrills[0] ?? null;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <div className="type-micro text-action-text">Practice</div>
        <h1 className="type-h1 m-0 text-ink">Practice</h1>
        <p className="m-0 text-body text-ink-soft">
          Sorted by how much each skill would move your pass odds.
        </p>
      </div>

      {/* AI Mistake Autopsy door: a learner who knows they got something wrong can get here
          without knowing the feature exists. */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-line bg-card px-4 py-3">
        <div className="min-w-0 space-y-1">
          <div className="type-micro text-action-text">AI mistake autopsy</div>
          <p className="m-0 text-caption text-ink-soft">
            Got something wrong? Turn the miss into a drill on the exact skill that slipped.
          </p>
        </div>
        <Button asChild variant="secondary" size="sm">
          <Link href="/today?autopsy=1">
            Open mistake autopsy
            <ArrowRight size={14} />
          </Link>
        </Button>
      </section>

      {/* Three ways in, as cards rather than ruled columns */}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
        {[
          {
            id: "drills" as const,
            title: "Drills",
            desc: `All ${SKILL_COUNT} skills, sorted by how much each would move your pass odds.`,
          },
          {
            id: "speedrun" as const,
            title: "60-second speedrun",
            desc: "Read a constraint, pick the pattern. Keys 1 to 4.",
          },
          {
            id: "sql" as const,
            title: "SQL lab",
            desc: `${catalog.sqlDrills.length} PostgreSQL drills that run in your browser.`,
          },
        ].map((card) => {
          const active = mode === card.id;
          return (
            <button
              key={card.id}
              type="button"
              aria-pressed={active}
              onClick={() => setMode(card.id)}
              className={`flex min-w-0 flex-col gap-1 rounded-md border px-4 py-3 text-left cursor-pointer transition-colors ${
                active
                  ? "border-action bg-action-soft"
                  : "border-line bg-card hover:border-line-strong"
              }`}
            >
              <span className="text-caption font-semibold text-ink">{card.title}</span>
              <p className="m-0 text-caption leading-normal break-words text-ink-muted">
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
                  { id: "all", label: `All (${SKILL_COUNT})` },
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
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted"
              />
              <input
                data-cadence-search="true"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter skills (/)..."
                aria-label="Filter skills"
                className="h-9 w-55 rounded-sm border border-line-strong bg-card pl-8 pr-3 text-caption text-ink placeholder:text-ink-muted focus:outline-none focus:border-action"
              />
            </div>
          </div>

          {generatedDrills.length > 0 && (
            <section className="rounded-sm border border-line bg-card overflow-hidden">
              <div className="flex items-center justify-between border-b border-line bg-sunk px-4 py-2.5">
                <span className="type-micro text-ink-muted">Generated drills</span>
                <Badge variant="neutral">{generatedDrills.length}</Badge>
              </div>
              <ul className="m-0 divide-y divide-line list-none p-0">
                {generatedDrills.map((item) => {
                  const subId = item.subskills[0] ?? "";
                  const subName = nodeNameMap.get(subId) ?? subId;
                  return (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-sunk transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-caption font-medium text-ink">
                          {item.title}
                        </div>
                        <div className="text-micro text-ink-muted">{subName}</div>
                      </div>
                      <Link
                        href={`/today?item=${encodeURIComponent(item.id)}`}
                        className="inline-flex shrink-0 items-center gap-1 text-caption font-medium text-ink hover:text-action-text no-underline"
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
              description={`Clear the filters to see all ${SKILL_COUNT} skills.`}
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
            <>
              <div className="cd-practice-grid grid grid-cols-1 gap-3 border-t border-line pt-4 sm:grid-cols-2 xl:grid-cols-3">
                {rows.slice(0, visibleSkillCount).map((r) => {
                  const expanded = expandedSkillId === r.node.id;
                  const pct = Math.round(r.pKnown * 100);
                  return (
                    <Card key={r.node.id} variant="plain" className="cd-practice-skill">
                      <div className="flex items-start justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-micro font-bold text-ink-soft">
                          <span className="cd-badge__dot text-action" aria-hidden="true" />
                          {r.node.domain === "core_cs" ? "Core CS" : r.node.domain}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {r.node.locked && (
                            <Badge variant="neutral" className="inline-flex items-center gap-1">
                              <Lock size={10} aria-hidden="true" />
                              {r.node.requiredTier === "elite" ? "Elite" : "Pro"}
                            </Badge>
                          )}
                          <Badge
                            variant={
                              r.attempts === 0 ? "neutral" : pct >= 70 ? "confirmed" : "provisional"
                            }
                          >
                            {r.attempts === 0 ? "New" : `${pct}%`}
                          </Badge>
                        </div>
                      </div>

                      <div>
                        <h3 className="m-0 text-h3 text-ink">{r.node.name}</h3>
                        <p className="m-0 mt-1 text-caption text-ink-soft">{r.node.category}</p>
                      </div>

                      <div>
                        <div className="mb-1 flex items-center justify-between text-micro text-ink-muted">
                          <span>Mastery</span>
                          <span className="font-mono-tabular">
                            {r.attempts === 0 ? "Not assessed" : `${pct}%`}
                          </span>
                        </div>
                        <Progress
                          value={r.attempts > 0 ? pct : 0}
                          ariaLabel={`${r.node.name} mastery`}
                        />
                      </div>

                      {expanded && (
                        <div className="border-t border-line pt-3 text-caption text-ink-soft">
                          {r.attempts > 0
                            ? `${r.attempts} solves · ${pct}% assessed · ${r.nextReview}`
                            : "No attempts yet."}
                        </div>
                      )}

                      <div className="cd-practice-skill__actions flex items-center justify-between gap-2 border-t border-line pt-3 text-micro text-ink-muted">
                        <button
                          type="button"
                          onClick={() => setExpandedSkillId(expanded ? null : r.node.id)}
                          aria-expanded={expanded}
                          className="cd-tap-target cursor-pointer border-0 bg-transparent p-0 text-micro text-ink-muted hover:text-ink"
                        >
                          {r.attempts === 0 ? "No attempts" : `${r.gapPct}% gap`} · {r.nextReview}
                        </button>
                        {r.node.locked ? (
                          <Button asChild variant="secondary" size="sm">
                            <Link href={`/today?skill=${encodeURIComponent(r.node.id)}`}>
                              Preview
                              <ArrowRight size={14} />
                            </Link>
                          </Button>
                        ) : (
                          <Button asChild variant="primary" size="sm">
                            <Link href={`/today?skill=${encodeURIComponent(r.node.id)}`}>
                              {r.attempts === 0 ? "Start" : "Practice"}
                              <ArrowRight size={14} />
                            </Link>
                          </Button>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>
              {rows.length > visibleSkillCount && (
                <div className="mt-4 flex flex-col items-center gap-2 border-t border-line pt-4">
                  <p className="m-0 text-caption text-ink-muted">
                    Showing {Math.min(visibleSkillCount, rows.length)} of {rows.length} skills
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setVisibleSkillCount((n) => n + 30)}
                  >
                    Show 30 more
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* MODE 2: 60s Pattern Speedrun */}
      {mode === "speedrun" && (
        <div className="mx-auto max-w-170 rounded-md border border-line bg-card p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <div className="type-micro text-action-text">60-second speedrun</div>
              <h2 className="type-h2 m-0 text-ink">Match the constraint to the pattern</h2>
            </div>
            <div className="font-mono text-h3 font-bold tabular-nums text-ink">
              00:{String(secondsLeft).padStart(2, "0")}
            </div>
          </div>

          {!speedrunActive && srTotal === 0 ? (
            <div className="space-y-4 border-t border-line pt-4">
              <p className="m-0 text-body text-ink-soft">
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
            <div className="space-y-4 border-t border-line pt-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-sm border border-line bg-sunk p-4">
                  <div className="type-micro text-ink-muted">Accuracy</div>
                  <div className="mt-1 type-kpi text-ink">
                    {Math.round((srCorrect / srTotal) * 100)}%
                  </div>
                </div>
                <div className="rounded-sm border border-line bg-sunk p-4">
                  <div className="type-micro text-ink-muted">Answered</div>
                  <div className="mt-1 type-kpi text-ink">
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
                <div className="space-y-4 border-t border-line pt-4">
                  <p className="m-0 text-body font-medium leading-normal text-ink">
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
                          className={`flex min-h-12 items-center gap-2.5 rounded-sm border px-3 text-left text-caption font-medium cursor-pointer transition-colors ${
                            flash
                              ? srFlash.ok
                                ? "border-action-deep bg-action-soft text-action-text"
                                : "border-danger bg-danger-soft text-danger-text"
                              : "border-line-strong bg-ground text-ink hover:bg-sunk"
                          }`}
                        >
                          <Kbd hideOnTouch={false}>{idx + 1}</Kbd>
                          <span>{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-between font-mono text-micro text-ink-muted">
                    <span>
                      Score: {srCorrect} / {srTotal}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSpeedrunActive(false)}
                      className="text-ink-muted hover:text-ink bg-transparent border-0 cursor-pointer"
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
              className="h-9 max-w-md rounded-sm border border-line-strong bg-card px-3 text-caption font-medium text-ink"
            >
              {catalog.sqlDrills.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
            <span className="font-mono text-micro text-ink-muted">
              {catalog.sqlDrills.length} PostgreSQL drills, running in your browser
            </span>
          </div>

          <div className="min-h-135 overflow-hidden rounded-sm border border-line">
            <SqlDrillRunner
              drill={activeSql}
              onAttemptLogged={() => pushToast({ title: "Attempt logged", tone: "success" })}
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
