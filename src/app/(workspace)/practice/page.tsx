"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { apiFetch, makeClientEventId } from "../../_components/api-client";
import { AppShell, type AuthMeResponse } from "../../_components/AppShell";
import { SqlDrillRunner } from "../../_components/SqlDrillRunner";
import type { SqlDrillSpec } from "../../_components/sql-runner-utils";

interface CoreCsCardDto {
  id: string;
  subskill_id: string;
  language: "any" | "python" | "cpp" | "java" | "go";
  difficulty_elo: number;
  prompt: string;
  answer: string;
  key_points: string[];
  tags: string[];
  verified_at: string | null;
  source: string;
}

interface MachineCodingDto {
  id: string;
  title: string;
  excluded_from_mastery: true;
  summary: string;
  functional_requirements: string[];
  non_functional_requirements: string[];
  design_checklist: string[];
  edge_cases: string[];
}

interface CatalogPracticePayload {
  sqlDrills: SqlDrillSpec[];
  coreCsCards: CoreCsCardDto[];
  machineCodingSpecs: MachineCodingDto[];
}

interface PracticeMistakeDto {
  event_id: string;
  item_id: string;
  item_title: string;
  domain: "dsa" | "sql" | "core_cs";
  url: string | null;
  subskills: string[];
  archetype: string;
  difficulty_elo: number;
  par_minutes: number;
  tier: string;
  solved: boolean;
  hints_used: number;
  elapsed_minutes: number;
  timed: boolean;
  failure_tags: string[];
  pattern_correct: boolean | null;
  occurred_at: number;
}

interface PracticeCardEntryDto {
  item_id: string;
  item_title: string;
  domain: "dsa" | "sql" | "core_cs";
  subskills: string[];
  url: string | null;
  verified_at: string | null;
  difficulty_elo: number;
  par_minutes: number;
  prompt: string | null;
  answer: string | null;
  key_points: string[];
  reps: number;
  lapses: number;
  stability: number;
  difficulty: number;
  state: string;
  last_review_ms: number | null;
  due_ms: number;
  retrievability: number;
  urgency: number;
}

interface PracticeApiPayload {
  mistakes: PracticeMistakeDto[];
  dueRecallItems: PracticeCardEntryDto[];
  reviewedCards: PracticeCardEntryDto[];
  stats: {
    totalAttempts: number;
    mistakeCount: number;
    dueCount: number;
    reviewedCount: number;
  };
}

type PracticeTabId = "sql" | "recall" | "mistakes" | "corecs" | "machine";

const TAB_LIST: Array<{ id: PracticeTabId; label: string }> = [
  { id: "sql", label: "SQL Drills (PGlite)" },
  { id: "recall", label: "FSRS Recall Runner" },
  { id: "mistakes", label: "Mistake Log" },
  { id: "corecs", label: "Core CS Cards" },
  { id: "machine", label: "Machine Coding Specs" },
];

export default function PracticeLabPage() {
  return <AppShell>{(me) => <PracticeLabWorkspace me={me} />}</AppShell>;
}

function PracticeLabWorkspace({ me }: { me: AuthMeResponse }) {
  const [activeTab, setActiveTab] = useState<PracticeTabId>("sql");
  const [catalog, setCatalog] = useState<CatalogPracticePayload | null>(null);
  const [practice, setPractice] = useState<PracticeApiPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const tabRefs = useRef<Partial<Record<PracticeTabId, HTMLButtonElement | null>>>({});

  // SQL tab state
  const [sqlSearch, setSqlSearch] = useState("");
  const [sqlSubskillFilter, setSqlSubskillFilter] = useState("all");
  const [selectedSqlId, setSelectedSqlId] = useState<string>("");

  // Recall tab state
  const [showAllReviewed, setShowAllReviewed] = useState(false);
  const [selectedRecallId, setSelectedRecallId] = useState<string>("");
  const [revealRecallAnswer, setRevealRecallAnswer] = useState(false);
  const [busyRecall, setBusyRecall] = useState(false);

  // Mistake log filters
  const [mistakeSearch, setMistakeSearch] = useState("");
  const [mistakeDomain, setMistakeDomain] = useState<"all" | "dsa" | "sql" | "core_cs">("all");
  const [mistakeTagFilter, setMistakeTagFilter] = useState("all");

  // Core CS cards state
  const [csSearch, setCsSearch] = useState("");
  const [csSubskillFilter, setCsSubskillFilter] = useState("all");
  const [csShowAllLangs, setCsShowAllLangs] = useState(false);
  const [selectedCsId, setSelectedCsId] = useState<string>("");
  const [csAnswerRevealed, setCsAnswerRevealed] = useState(false);
  const [busyCs, setBusyCs] = useState(false);

  // Machine coding local checklist state (excluded from mastery)
  const [selectedMachineId, setSelectedMachineId] = useState<string>("");
  const [checkedChecklistItems, setCheckedChecklistItems] = useState<Record<string, boolean>>({});

  const refreshData = useCallback(async (): Promise<void> => {
    const [catRes, pracRes] = await Promise.all([
      apiFetch<CatalogPracticePayload>("/api/catalog"),
      apiFetch<PracticeApiPayload>("/api/practice"),
    ]);
    if (catRes.ok && catRes.data) {
      setCatalog(catRes.data);
      const firstSql = catRes.data.sqlDrills[0];
      if (firstSql) {
        setSelectedSqlId((prev) => prev || firstSql.id);
      }
      const firstCs = catRes.data.coreCsCards[0];
      if (firstCs) {
        setSelectedCsId((prev) => prev || firstCs.id);
      }
      const firstMachine = catRes.data.machineCodingSpecs[0];
      if (firstMachine) {
        setSelectedMachineId((prev) => prev || firstMachine.id);
      }
    }
    if (pracRes.ok && pracRes.data) {
      setPractice(pracRes.data);
    }
    if (!catRes.ok || !pracRes.ok) {
      setError(catRes.error ?? pracRes.error ?? "Failed to load Practice Lab data.");
    }
  }, []);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, currentIdx: number): void {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") {
      nextIdx = (currentIdx + 1) % TAB_LIST.length;
    } else if (e.key === "ArrowLeft") {
      nextIdx = (currentIdx - 1 + TAB_LIST.length) % TAB_LIST.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = TAB_LIST.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      const targetTab = TAB_LIST[nextIdx];
      if (targetTab) {
        setActiveTab(targetTab.id);
        tabRefs.current[targetTab.id]?.focus();
      }
    }
  }

  const sqlSubskills = useMemo(() => {
    if (!catalog) return [];
    const set = new Set<string>();
    for (const d of catalog.sqlDrills) {
      for (const s of d.subskills) set.add(s);
    }
    return [...set].sort();
  }, [catalog]);

  const filteredSqlDrills = useMemo(() => {
    if (!catalog) return [];
    const q = sqlSearch.trim().toLowerCase();
    return catalog.sqlDrills.filter((d) => {
      if (sqlSubskillFilter !== "all" && !d.subskills.includes(sqlSubskillFilter)) return false;
      if (q) {
        const hit =
          d.title.toLowerCase().includes(q) ||
          d.prompt.toLowerCase().includes(q) ||
          d.subskills.some((s) => s.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [catalog, sqlSearch, sqlSubskillFilter]);

  const activeSqlDrill = useMemo(() => {
    if (filteredSqlDrills.length === 0) return null;
    return filteredSqlDrills.find((d) => d.id === selectedSqlId) ?? filteredSqlDrills[0] ?? null;
  }, [filteredSqlDrills, selectedSqlId]);

  const recallQueue = useMemo(() => {
    if (!practice) return [];
    return showAllReviewed ? practice.reviewedCards : practice.dueRecallItems;
  }, [practice, showAllReviewed]);

  const activeRecallCard = useMemo(() => {
    if (recallQueue.length === 0) return null;
    return recallQueue.find((c) => c.item_id === selectedRecallId) ?? recallQueue[0] ?? null;
  }, [recallQueue, selectedRecallId]);

  const mistakeTags = useMemo(() => {
    if (!practice) return [];
    const tags = new Set<string>();
    for (const m of practice.mistakes) {
      for (const t of m.failure_tags) tags.add(t);
    }
    return [...tags].sort();
  }, [practice]);

  const filteredMistakes = useMemo(() => {
    if (!practice) return [];
    const q = mistakeSearch.trim().toLowerCase();
    return practice.mistakes.filter((m) => {
      if (mistakeDomain !== "all" && m.domain !== mistakeDomain) return false;
      if (mistakeTagFilter !== "all" && !m.failure_tags.includes(mistakeTagFilter)) return false;
      if (q) {
        const hit =
          m.item_title.toLowerCase().includes(q) ||
          m.item_id.toLowerCase().includes(q) ||
          m.subskills.some((s) => s.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [practice, mistakeSearch, mistakeDomain, mistakeTagFilter]);

  const csSubskills = useMemo(() => {
    if (!catalog) return [];
    const set = new Set<string>();
    for (const c of catalog.coreCsCards) set.add(c.subskill_id);
    return [...set].sort();
  }, [catalog]);

  const filteredCsCards = useMemo(() => {
    if (!catalog) return [];
    const q = csSearch.trim().toLowerCase();
    return catalog.coreCsCards.filter((c) => {
      if (!csShowAllLangs && c.language !== "any" && c.language !== me.profile.target_language) {
        return false;
      }
      if (csSubskillFilter !== "all" && c.subskill_id !== csSubskillFilter) return false;
      if (q) {
        const hit =
          c.prompt.toLowerCase().includes(q) ||
          c.subskill_id.toLowerCase().includes(q) ||
          c.tags.some((t) => t.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [catalog, csSearch, csSubskillFilter, csShowAllLangs, me.profile.target_language]);

  const activeCsCard = useMemo(() => {
    if (filteredCsCards.length === 0) return null;
    return filteredCsCards.find((c) => c.id === selectedCsId) ?? filteredCsCards[0] ?? null;
  }, [filteredCsCards, selectedCsId]);

  const activeMachineSpec = useMemo(() => {
    if (!catalog || catalog.machineCodingSpecs.length === 0) return null;
    return (
      catalog.machineCodingSpecs.find((s) => s.id === selectedMachineId) ??
      catalog.machineCodingSpecs[0] ??
      null
    );
  }, [catalog, selectedMachineId]);

  async function submitRecallRating(
    card: PracticeCardEntryDto,
    grade: "easy" | "good" | "hard" | "again",
  ): Promise<void> {
    setBusyRecall(true);
    setError(null);
    setStatusMessage(null);

    const par = Math.max(1, card.par_minutes);
    const solved = grade !== "again";
    const hintsUsed = grade === "hard" ? 1 : 0;
    const elapsedMinutes = grade === "easy" ? Math.max(1, Math.round(par * 0.5)) : par;

    const res = await apiFetch("/api/attempts", {
      method: "POST",
      body: {
        clientEventId: makeClientEventId(`recall-${card.item_id}`),
        itemId: card.item_id,
        subskills: card.subskills.length > 0 ? card.subskills : ["ah.frequency_maps"],
        difficultyElo: card.difficulty_elo,
        parMinutes: card.par_minutes,
        tier: "T3",
        solved,
        hintsUsed,
        elapsedMinutes,
        timed: false,
        failureTags: solved ? [] : ["concept_gap"],
      },
    });
    setBusyRecall(false);

    if (!res.ok) {
      setError(res.error ?? "Failed to log recall review.");
      return;
    }

    setRevealRecallAnswer(false);
    setStatusMessage(`Logged FSRS ${grade.toUpperCase()} review for "${card.item_title}".`);
    await refreshData();
  }

  async function submitCsReview(
    card: CoreCsCardDto,
    grade: "good" | "hard" | "again",
  ): Promise<void> {
    setBusyCs(true);
    setError(null);
    setStatusMessage(null);
    const solved = grade !== "again";
    const hintsUsed = grade === "hard" ? 1 : 0;

    const res = await apiFetch("/api/attempts", {
      method: "POST",
      body: {
        clientEventId: makeClientEventId(`cs-${card.id}`),
        itemId: card.id,
        subskills: [card.subskill_id],
        archetype: "core-cs-recall",
        difficultyElo: card.difficulty_elo,
        parMinutes: 10,
        tier: "T3",
        solved,
        hintsUsed,
        elapsedMinutes: 5,
        timed: false,
        failureTags: solved ? [] : ["concept_gap"],
      },
    });
    setBusyCs(false);

    if (!res.ok) {
      setError(res.error ?? "Failed to log Core CS card review.");
      return;
    }

    setCsAnswerRevealed(false);
    setStatusMessage(`Logged ${grade.toUpperCase()} (T3) for Core CS card ${card.id}.`);

    const idx = filteredCsCards.findIndex((c) => c.id === card.id);
    const nextCard = filteredCsCards[(idx + 1) % Math.max(1, filteredCsCards.length)];
    if (nextCard) {
      setSelectedCsId(nextCard.id);
    }
    await refreshData();
  }

  async function flagCatalogItem(itemId: string, reason: string): Promise<void> {
    const res = await apiFetch("/api/content/flag", {
      method: "POST",
      body: { itemId, reason },
    });
    if (res.ok) {
      setStatusMessage(`Flagged item ${itemId} and excluded it from your bank.`);
      await refreshData();
    } else {
      setError(res.error ?? "Failed to flag item.");
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold m-0">Practice Lab</h1>
          <p className="text-xs mt-0.5 mb-0" style={{ color: "var(--text-muted)" }}>
            In-browser PGlite SQL verification, FSRS recall runner, mistake log, Core CS decks, and
            Machine Coding checklists.
          </p>
        </div>

        {practice && (
          <div className="flex flex-wrap gap-2 text-xs font-mono-tabular">
            <span
              className="px-2 py-1 rounded border"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              Due Recall: {practice.stats.dueCount}
            </span>
            <span
              className="px-2 py-1 rounded border"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              Mistakes: {practice.stats.mistakeCount}
            </span>
            <span
              className="px-2 py-1 rounded border"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              Reviewed Cards: {practice.stats.reviewedCount}
            </span>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="cadence-card p-3 text-xs"
          style={{ color: "var(--status-weak)" }}
        >
          {error}
        </div>
      )}
      {statusMessage && (
        <div
          role="status"
          aria-live="polite"
          className="cadence-card p-3 text-xs"
          style={{ color: "var(--status-confirmed)" }}
        >
          {statusMessage}
        </div>
      )}

      {/* Accessible Tablist */}
      <div role="tablist" aria-label="Practice Lab sections" className="cadence-tablist">
        {TAB_LIST.map((tab, idx) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              id={`tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className="cadence-tab"
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {!catalog || !practice ? (
        <div className="cadence-card p-4 text-sm" style={{ color: "var(--text-muted)" }}>
          Loading Practice Lab catalog and telemetry...
        </div>
      ) : (
        <>
          {/* Tab 1: SQL Drills */}
          <div
            id="panel-sql"
            role="tabpanel"
            aria-labelledby="tab-sql"
            hidden={activeTab !== "sql"}
            className="space-y-4"
          >
            {activeTab === "sql" && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-4 cadence-card p-3 space-y-3">
                  <div className="space-y-2 text-xs">
                    <input
                      type="search"
                      data-cadence-search={activeTab === "sql" ? "true" : undefined}
                      aria-label="Search SQL drills"
                      placeholder="Filter SQL drills (/)..."
                      value={sqlSearch}
                      onChange={(e) => setSqlSearch(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    />
                    <select
                      aria-label="Filter SQL drills by subskill"
                      value={sqlSubskillFilter}
                      onChange={(e) => setSqlSubskillFilter(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border font-mono-tabular"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <option value="all">All SQL subskills ({catalog.sqlDrills.length})</option>
                      {sqlSubskills.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  <ul className="space-y-1.5 list-none m-0 p-0 max-h-[32rem] overflow-y-auto text-xs">
                    {filteredSqlDrills.map((d) => {
                      const isActive = activeSqlDrill?.id === d.id;
                      return (
                        <li key={d.id}>
                          <button
                            type="button"
                            onClick={() => setSelectedSqlId(d.id)}
                            className="w-full text-left p-2 rounded border cursor-pointer"
                            style={{
                              backgroundColor: isActive ? "var(--bg-canvas)" : "transparent",
                              borderColor: isActive ? "var(--accent-text)" : "var(--border-subtle)",
                              color: "var(--text-ink)",
                            }}
                          >
                            <div className="font-medium">{d.title}</div>
                            <div
                              className="font-mono-tabular text-[11px]"
                              style={{ color: "var(--text-muted)" }}
                            >
                              {d.subskills[0]} · Elo {d.difficulty_elo}
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <div className="lg:col-span-8">
                  {activeSqlDrill ? (
                    <SqlDrillRunner
                      drill={activeSqlDrill}
                      onAttemptLogged={() => void refreshData()}
                      onFlagged={(id) => {
                        setStatusMessage(`Flagged SQL drill ${id} and excluded it from your bank.`);
                        void refreshData();
                      }}
                    />
                  ) : (
                    <div
                      className="cadence-card p-4 text-xs"
                      style={{ color: "var(--text-muted)" }}
                    >
                      No SQL drills match the current filter.
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Tab 2: FSRS Recall Runner */}
          <div
            id="panel-recall"
            role="tabpanel"
            aria-labelledby="tab-recall"
            hidden={activeTab !== "recall"}
            className="space-y-4"
          >
            {activeTab === "recall" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showAllReviewed}
                      onChange={(e) => setShowAllReviewed(e.target.checked)}
                    />
                    <span>
                      Include non-due reviewed cards ({practice.reviewedCards.length} total)
                    </span>
                  </label>
                  <span className="font-mono-tabular" style={{ color: "var(--text-muted)" }}>
                    Threshold: R(t, S) &lt; 85% ranked by interview_weight * (1 - R)
                  </span>
                </div>

                {recallQueue.length === 0 ? (
                  <div className="cadence-card p-4 text-xs" style={{ color: "var(--text-muted)" }}>
                    No FSRS recall cards currently due. Solve problems or Core CS cards first, or
                    check &quot;Include non-due reviewed cards&quot; to preview scheduled items.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <div className="lg:col-span-5 cadence-card p-3 space-y-2">
                      <h2 className="text-xs font-semibold m-0">
                        Recall Queue ({recallQueue.length})
                      </h2>
                      <ul className="space-y-1.5 list-none m-0 p-0 max-h-96 overflow-y-auto text-xs">
                        {recallQueue.map((c) => {
                          const selected = activeRecallCard?.item_id === c.item_id;
                          return (
                            <li key={c.item_id}>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedRecallId(c.item_id);
                                  setRevealRecallAnswer(false);
                                }}
                                className="w-full text-left p-2 rounded border cursor-pointer"
                                style={{
                                  backgroundColor: selected ? "var(--bg-canvas)" : "transparent",
                                  borderColor: selected
                                    ? "var(--accent-text)"
                                    : "var(--border-subtle)",
                                }}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-medium">{c.item_title}</span>
                                  <span
                                    className="font-mono-tabular"
                                    style={{
                                      color:
                                        c.retrievability < 0.85
                                          ? "var(--status-weak)"
                                          : "var(--status-confirmed)",
                                    }}
                                  >
                                    R={(c.retrievability * 100).toFixed(0)}%
                                  </span>
                                </div>
                                <div
                                  className="font-mono-tabular text-[11px]"
                                  style={{ color: "var(--text-muted)" }}
                                >
                                  {c.domain.toUpperCase()} · {c.subskills.join(", ")} · {c.state}
                                </div>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>

                    {activeRecallCard && (
                      <div className="lg:col-span-7 cadence-card p-4 space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <h3 className="text-base font-semibold m-0">
                              {activeRecallCard.item_title}
                            </h3>
                            <div
                              className="text-xs font-mono-tabular mt-0.5"
                              style={{ color: "var(--text-muted)" }}
                            >
                              {activeRecallCard.subskills.join(", ")} · S=
                              {activeRecallCard.stability.toFixed(1)}d · D=
                              {activeRecallCard.difficulty.toFixed(1)} · reps=
                              {activeRecallCard.reps} · lapses={activeRecallCard.lapses}
                            </div>
                          </div>
                          <span
                            className="font-mono-tabular text-xs font-semibold px-2 py-1 rounded border"
                            style={{ borderColor: "var(--border-subtle)" }}
                          >
                            R = {(activeRecallCard.retrievability * 100).toFixed(1)}%
                          </span>
                        </div>

                        {activeRecallCard.url && (
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <a
                              href={activeRecallCard.url}
                              target="_blank"
                              rel="noreferrer"
                              className="underline font-medium"
                              style={{ color: "var(--accent-text)" }}
                            >
                              Open Problem Link
                            </a>
                            {activeRecallCard.verified_at === null && (
                              <span
                                className="font-mono-tabular text-[11px] px-1.5 py-0.5 rounded border"
                                style={{
                                  borderColor: "var(--status-provisional)",
                                  color: "var(--status-provisional)",
                                }}
                              >
                                UNVERIFIED URL
                              </span>
                            )}
                          </div>
                        )}

                        {activeRecallCard.prompt && (
                          <div
                            className="p-3 rounded border text-sm space-y-2"
                            style={{
                              backgroundColor: "var(--bg-canvas)",
                              borderColor: "var(--border-subtle)",
                            }}
                          >
                            <p className="m-0">{activeRecallCard.prompt}</p>
                            {activeRecallCard.answer && (
                              <div>
                                {!revealRecallAnswer ? (
                                  <button
                                    type="button"
                                    onClick={() => setRevealRecallAnswer(true)}
                                    className="px-2.5 py-1 text-xs rounded border cursor-pointer"
                                    style={{ borderColor: "var(--border-subtle)" }}
                                  >
                                    Reveal Reference Answer
                                  </button>
                                ) : (
                                  <div
                                    className="pt-2 border-t text-xs space-y-1"
                                    style={{ borderColor: "var(--border-subtle)" }}
                                  >
                                    <p className="m-0">{activeRecallCard.answer}</p>
                                    {activeRecallCard.key_points.length > 0 && (
                                      <ul className="m-0 pl-4">
                                        {activeRecallCard.key_points.map((kp, i) => (
                                          <li key={i}>{kp}</li>
                                        ))}
                                      </ul>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        <div className="space-y-2">
                          <div className="text-xs font-medium">
                            Record Recall Review Outcome (T3 manual recall — FSRS-4.5 updated on
                            server):
                          </div>
                          <div className="flex flex-wrap gap-2 text-xs">
                            <button
                              type="button"
                              disabled={busyRecall}
                              onClick={() => void submitRecallRating(activeRecallCard, "easy")}
                              className="px-3 py-1.5 rounded border font-semibold cursor-pointer"
                              style={{
                                borderColor: "var(--status-confirmed)",
                                color: "var(--status-confirmed)",
                              }}
                            >
                              Easy (&lt;=0.7x par)
                            </button>
                            <button
                              type="button"
                              disabled={busyRecall}
                              onClick={() => void submitRecallRating(activeRecallCard, "good")}
                              className="px-3 py-1.5 rounded font-semibold cursor-pointer"
                              style={{
                                backgroundColor: "var(--brand-fill)",
                                color: "var(--brand-fill-ink)",
                              }}
                            >
                              Good (&lt;=1.3x par)
                            </button>
                            <button
                              type="button"
                              disabled={busyRecall}
                              onClick={() => void submitRecallRating(activeRecallCard, "hard")}
                              className="px-3 py-1.5 rounded border font-semibold cursor-pointer"
                              style={{
                                borderColor: "var(--status-provisional)",
                                color: "var(--status-provisional)",
                              }}
                            >
                              Hard (Hint 1)
                            </button>
                            <button
                              type="button"
                              disabled={busyRecall}
                              onClick={() => void submitRecallRating(activeRecallCard, "again")}
                              className="px-3 py-1.5 rounded border font-semibold cursor-pointer"
                              style={{
                                borderColor: "var(--status-weak)",
                                color: "var(--status-weak)",
                              }}
                            >
                              Again (Missed)
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Tab 3: Filterable Mistake Log */}
          <div
            id="panel-mistakes"
            role="tabpanel"
            aria-labelledby="tab-mistakes"
            hidden={activeTab !== "mistakes"}
            className="space-y-3"
          >
            {activeTab === "mistakes" && (
              <div className="cadence-card p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <h2 id="mistakes-caption" className="text-sm font-semibold m-0">
                    Mistake Log ({filteredMistakes.length} / {practice.mistakes.length})
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="search"
                      data-cadence-search={activeTab === "mistakes" ? "true" : undefined}
                      aria-label="Search mistakes"
                      placeholder="Search item or subskill (/)..."
                      value={mistakeSearch}
                      onChange={(e) => setMistakeSearch(e.target.value)}
                      className="px-2.5 py-1 rounded border"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    />
                    <select
                      aria-label="Filter mistakes by domain"
                      value={mistakeDomain}
                      onChange={(e) =>
                        setMistakeDomain(e.target.value as "all" | "dsa" | "sql" | "core_cs")
                      }
                      className="px-2 py-1 rounded border"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <option value="all">All domains</option>
                      <option value="dsa">DSA</option>
                      <option value="sql">SQL</option>
                      <option value="core_cs">Core CS</option>
                    </select>
                    <select
                      aria-label="Filter mistakes by failure tag"
                      value={mistakeTagFilter}
                      onChange={(e) => setMistakeTagFilter(e.target.value)}
                      className="px-2 py-1 rounded border font-mono-tabular"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <option value="all">All failure tags</option>
                      {mistakeTags.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {filteredMistakes.length === 0 ? (
                  <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
                    No missed, hinted, or failure-tagged attempts match this filter.
                  </p>
                ) : (
                  <div
                    tabIndex={0}
                    role="region"
                    aria-labelledby="mistakes-caption"
                    className="cadence-table-wrap border rounded max-h-[30rem]"
                    style={{ borderColor: "var(--border-subtle)" }}
                  >
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr
                          className="border-b"
                          style={{
                            borderColor: "var(--border-subtle)",
                            color: "var(--text-muted)",
                          }}
                        >
                          <th scope="col" className="py-1.5 px-2.5">
                            Item
                          </th>
                          <th scope="col" className="py-1.5 px-2.5">
                            Subskills
                          </th>
                          <th scope="col" className="py-1.5 px-2.5">
                            Outcome
                          </th>
                          <th scope="col" className="py-1.5 px-2.5">
                            Time / Par
                          </th>
                          <th scope="col" className="py-1.5 px-2.5">
                            Failure Tags
                          </th>
                          <th scope="col" className="py-1.5 px-2.5">
                            Pattern Right?
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredMistakes.map((m) => (
                          <tr
                            key={m.event_id}
                            className="border-b last:border-b-0"
                            style={{ borderColor: "var(--border-subtle)" }}
                          >
                            <th scope="row" className="py-1.5 px-2.5 font-medium">
                              <div>{m.item_title}</div>
                              <div
                                className="font-mono-tabular text-[11px]"
                                style={{ color: "var(--text-muted)" }}
                              >
                                {m.domain.toUpperCase()} · {m.tier}
                              </div>
                            </th>
                            <td className="py-1.5 px-2.5 font-mono-tabular">
                              {m.subskills.join(", ")}
                            </td>
                            <td
                              className="py-1.5 px-2.5 font-mono-tabular font-medium"
                              style={{
                                color: m.solved
                                  ? "var(--status-provisional)"
                                  : "var(--status-weak)",
                              }}
                            >
                              {m.solved ? `SOLVED (${m.hints_used} hints)` : "FAILED"}
                            </td>
                            <td className="py-1.5 px-2.5 font-mono-tabular">
                              {m.elapsed_minutes}m / {m.par_minutes}m
                            </td>
                            <td className="py-1.5 px-2.5 font-mono-tabular">
                              {m.failure_tags.length > 0 ? m.failure_tags.join(", ") : "—"}
                            </td>
                            <td className="py-1.5 px-2.5 font-mono-tabular">
                              {m.pattern_correct === null ? "—" : m.pattern_correct ? "YES" : "NO"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Tab 4: Core CS Cards */}
          <div
            id="panel-corecs"
            role="tabpanel"
            aria-labelledby="tab-corecs"
            hidden={activeTab !== "corecs"}
            className="space-y-4"
          >
            {activeTab === "corecs" && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-5 cadence-card p-3 space-y-3">
                  <div className="space-y-2 text-xs">
                    <input
                      type="search"
                      data-cadence-search={activeTab === "corecs" ? "true" : undefined}
                      aria-label="Search Core CS cards"
                      placeholder="Filter Core CS cards (/)..."
                      value={csSearch}
                      onChange={(e) => setCsSearch(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    />
                    <select
                      aria-label="Filter Core CS cards by subskill"
                      value={csSubskillFilter}
                      onChange={(e) => setCsSubskillFilter(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border font-mono-tabular"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <option value="all">All Core CS subskills</option>
                      {csSubskills.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={csShowAllLangs}
                        onChange={(e) => setCsShowAllLangs(e.target.checked)}
                      />
                      <span>
                        Show cards for all languages (default: {me.profile.target_language} + any)
                      </span>
                    </label>
                  </div>

                  <ul className="space-y-1.5 list-none m-0 p-0 max-h-[28rem] overflow-y-auto text-xs">
                    {filteredCsCards.map((c) => {
                      const active = activeCsCard?.id === c.id;
                      return (
                        <li key={c.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCsId(c.id);
                              setCsAnswerRevealed(false);
                            }}
                            className="w-full text-left p-2 rounded border cursor-pointer"
                            style={{
                              backgroundColor: active ? "var(--bg-canvas)" : "transparent",
                              borderColor: active ? "var(--accent-text)" : "var(--border-subtle)",
                            }}
                          >
                            <div
                              className="font-mono-tabular text-[11px]"
                              style={{ color: "var(--text-muted)" }}
                            >
                              {c.subskill_id} · {c.language} · Elo {c.difficulty_elo}
                            </div>
                            <div className="mt-0.5">{c.prompt.slice(0, 96)}</div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <div className="lg:col-span-7">
                  {activeCsCard ? (
                    <div className="cadence-card p-4 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tabular">
                        <span style={{ color: "var(--text-muted)" }}>
                          {activeCsCard.id} · {activeCsCard.subskill_id} · {activeCsCard.language}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void flagCatalogItem(activeCsCard.id, "Flagged from Core CS card study")
                          }
                          className="px-2 py-1 rounded border cursor-pointer"
                          style={{
                            borderColor: "var(--border-subtle)",
                            color: "var(--text-muted)",
                          }}
                        >
                          Flag Item
                        </button>
                      </div>

                      <h3 className="text-base font-semibold m-0">{activeCsCard.prompt}</h3>

                      {!csAnswerRevealed ? (
                        <button
                          type="button"
                          onClick={() => setCsAnswerRevealed(true)}
                          className="px-3.5 py-1.5 text-xs font-semibold rounded border cursor-pointer"
                          style={{
                            backgroundColor: "var(--bg-canvas)",
                            borderColor: "var(--border-subtle)",
                          }}
                        >
                          Reveal Answer & Key Points
                        </button>
                      ) : (
                        <div
                          className="p-3 rounded border space-y-2 text-xs"
                          style={{
                            backgroundColor: "var(--bg-canvas)",
                            borderColor: "var(--border-subtle)",
                          }}
                        >
                          <p className="m-0 text-sm">{activeCsCard.answer}</p>
                          {activeCsCard.key_points.length > 0 && (
                            <ul className="m-0 pl-4 space-y-1">
                              {activeCsCard.key_points.map((kp, i) => (
                                <li key={i}>{kp}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}

                      <div
                        className="flex flex-wrap gap-2 text-xs pt-2 border-t"
                        style={{ borderColor: "var(--border-subtle)" }}
                      >
                        <button
                          type="button"
                          disabled={busyCs}
                          onClick={() => void submitCsReview(activeCsCard, "good")}
                          className="px-3 py-1.5 rounded font-semibold cursor-pointer"
                          style={{
                            backgroundColor: "var(--brand-fill)",
                            color: "var(--brand-fill-ink)",
                          }}
                        >
                          Got It (Good, T3)
                        </button>
                        <button
                          type="button"
                          disabled={busyCs}
                          onClick={() => void submitCsReview(activeCsCard, "hard")}
                          className="px-3 py-1.5 rounded border font-semibold cursor-pointer"
                          style={{
                            borderColor: "var(--status-provisional)",
                            color: "var(--status-provisional)",
                          }}
                        >
                          Partial / Needed Hint (T3)
                        </button>
                        <button
                          type="button"
                          disabled={busyCs}
                          onClick={() => void submitCsReview(activeCsCard, "again")}
                          className="px-3 py-1.5 rounded border font-semibold cursor-pointer"
                          style={{
                            borderColor: "var(--status-weak)",
                            color: "var(--status-weak)",
                          }}
                        >
                          Missed (T3)
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      className="cadence-card p-4 text-xs"
                      style={{ color: "var(--text-muted)" }}
                    >
                      No Core CS cards match this filter.
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Tab 5: Machine Coding Reference Specs */}
          <div
            id="panel-machine"
            role="tabpanel"
            aria-labelledby="tab-machine"
            hidden={activeTab !== "machine"}
            className="space-y-4"
          >
            {activeTab === "machine" && (
              <div className="space-y-4">
                <div
                  className="cadence-card p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  style={{ borderColor: "var(--status-provisional)" }}
                >
                  <span>
                    Machine Coding Specs are interactive study checklists only. Checking items does
                    not mutate Elo, BKT, or verification states.
                  </span>
                  <span
                    className="font-mono-tabular font-semibold"
                    style={{ color: "var(--status-provisional)" }}
                  >
                    EXCLUDED FROM MASTERY
                  </span>
                </div>

                <div className="flex flex-wrap gap-2 text-xs">
                  {catalog.machineCodingSpecs.map((spec) => {
                    const selected = activeMachineSpec?.id === spec.id;
                    return (
                      <button
                        key={spec.id}
                        type="button"
                        onClick={() => setSelectedMachineId(spec.id)}
                        className="px-3 py-1.5 rounded border font-medium cursor-pointer"
                        style={{
                          backgroundColor: selected ? "var(--brand-fill)" : "var(--bg-surface)",
                          color: selected ? "var(--brand-fill-ink)" : "var(--text-ink)",
                          borderColor: selected ? "var(--brand-fill)" : "var(--border-subtle)",
                        }}
                      >
                        {spec.title}
                      </button>
                    );
                  })}
                </div>

                {activeMachineSpec && (
                  <div className="cadence-card p-4 space-y-4 text-xs">
                    <div>
                      <h3 className="text-base font-semibold m-0">{activeMachineSpec.title}</h3>
                      <p className="mt-1 mb-0" style={{ color: "var(--text-muted)" }}>
                        {activeMachineSpec.summary}
                      </p>
                    </div>

                    {(
                      [
                        ["Functional Requirements", activeMachineSpec.functional_requirements],
                        [
                          "Non-Functional Requirements",
                          activeMachineSpec.non_functional_requirements,
                        ],
                        ["Design & Concurrency Checklist", activeMachineSpec.design_checklist],
                        ["Critical Edge Cases", activeMachineSpec.edge_cases],
                      ] as const
                    ).map(([sectionTitle, list]) => (
                      <div key={sectionTitle} className="space-y-1.5">
                        <h4 className="text-xs font-semibold m-0">{sectionTitle}</h4>
                        <ul className="space-y-1 list-none m-0 p-0">
                          {list.map((entry, idx) => {
                            const key = `${activeMachineSpec.id}:${sectionTitle}:${idx}`;
                            const checked = Boolean(checkedChecklistItems[key]);
                            return (
                              <li key={key}>
                                <label className="inline-flex items-start gap-2 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) =>
                                      setCheckedChecklistItems((prev) => ({
                                        ...prev,
                                        [key]: e.target.checked,
                                      }))
                                    }
                                  />
                                  <span
                                    style={{
                                      textDecoration: checked ? "line-through" : "none",
                                      color: checked ? "var(--text-muted)" : "var(--text-ink)",
                                    }}
                                  >
                                    {entry}
                                  </span>
                                </label>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
