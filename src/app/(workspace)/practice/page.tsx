"use client";

import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Database,
  Layers,
  RotateCcw,
  Search,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { apiFetch, makeClientEventId } from "../../_components/api-client";
import { WorkspaceSkeleton } from "../../_components/Skeleton";
import { SqlDrillRunner, warmBrowserPglite } from "../../_components/SqlDrillRunner";
import { useToast } from "../../_components/ToastProvider";
import { formatFailureTag } from "../../_components/ui-labels";
import { useWorkspace } from "../../_components/WorkspaceContext";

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

const TAB_LIST: Array<{ id: PracticeTabId; label: string; icon: typeof Database }> = [
  { id: "sql", label: "SQL Sandbox", icon: Database },
  { id: "recall", label: "Memory Review", icon: RotateCcw },
  { id: "mistakes", label: "Mistake Log", icon: AlertCircle },
  { id: "corecs", label: "Core CS Cards", icon: BookOpen },
  { id: "machine", label: "Design Checklists", icon: ClipboardList },
];

function PracticeLabWorkspace() {
  const searchParams = useSearchParams();
  const initialTab = searchParams.get("tab") as PracticeTabId | null;
  const {
    me,
    authLoading,
    catalog,
    skillNameMap,
    practiceCache,
    setPracticeCache,
    refreshCatalog,
  } = useWorkspace();
  const { pushToast } = useToast();

  const [activeTab, setActiveTab] = useState<PracticeTabId>(
    initialTab && TAB_LIST.some((t) => t.id === initialTab) ? initialTab : "sql",
  );
  const [practice, setPractice] = useState<PracticeApiPayload | null>(
    (practiceCache as PracticeApiPayload | null) ?? null,
  );
  const [sqlEngineState, setSqlEngineState] = useState<"warming" | "ready">("warming");
  const tabRefs = useRef<Partial<Record<PracticeTabId, HTMLButtonElement | null>>>({});

  // SQL state
  const [sqlSearch, setSqlSearch] = useState("");
  const [selectedSqlId, setSelectedSqlId] = useState("");

  // Memory review state
  const [selectedRecallId, setSelectedRecallId] = useState("");
  const [revealRecall, setRevealRecall] = useState(false);

  // Mistake log state
  const [mistakeSearch, setMistakeSearch] = useState("");
  const [mistakeDomain, setMistakeDomain] = useState<"all" | "dsa" | "sql" | "core_cs">("all");

  // Core CS state
  const [csSearch, setCsSearch] = useState("");
  const [selectedCsId, setSelectedCsId] = useState("");
  const [csRevealed, setCsRevealed] = useState(false);

  // Machine coding state
  const [selectedMachineId, setSelectedMachineId] = useState("");
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});

  // Background preload PGlite WASM engine on mount
  useEffect(() => {
    let active = true;
    void warmBrowserPglite().then(() => {
      if (active) setSqlEngineState("ready");
    });
    return () => {
      active = false;
    };
  }, []);

  const refreshPractice = useCallback(async () => {
    const res = await apiFetch<PracticeApiPayload>("/api/practice");
    if (res.ok && res.data) {
      setPractice(res.data);
      setPracticeCache(res.data);
    }
  }, [setPracticeCache]);

  useEffect(() => {
    void refreshPractice();
  }, [refreshPractice]);

  // Select initial items from catalog
  useEffect(() => {
    if (!catalog) return;
    if (!selectedSqlId && catalog.sqlDrills[0]) {
      setSelectedSqlId(catalog.sqlDrills[0].id);
    }
    if (!selectedCsId && catalog.coreCsCards[0]) {
      setSelectedCsId(catalog.coreCsCards[0].id);
    }
    if (!selectedMachineId && catalog.machineCodingSpecs[0]) {
      setSelectedMachineId(catalog.machineCodingSpecs[0].id);
    }
  }, [catalog, selectedSqlId, selectedCsId, selectedMachineId]);

  useEffect(() => {
    if (practice?.dueRecallItems[0] && !selectedRecallId) {
      setSelectedRecallId(practice.dueRecallItems[0].item_id);
    }
  }, [practice, selectedRecallId]);

  const filteredSqlDrills = useMemo(() => {
    const list = catalog?.sqlDrills ?? [];
    const q = sqlSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.prompt.toLowerCase().includes(q) ||
        d.subskills.some((s) => (skillNameMap.get(s) ?? s).toLowerCase().includes(q)),
    );
  }, [catalog, skillNameMap, sqlSearch]);

  const activeSqlDrill = useMemo(
    () => filteredSqlDrills.find((d) => d.id === selectedSqlId) ?? filteredSqlDrills[0] ?? null,
    [filteredSqlDrills, selectedSqlId],
  );

  const dueRecallList = useMemo(() => practice?.dueRecallItems ?? [], [practice]);
  const activeRecall = useMemo(
    () => dueRecallList.find((c) => c.item_id === selectedRecallId) ?? dueRecallList[0] ?? null,
    [dueRecallList, selectedRecallId],
  );

  const filteredMistakes = useMemo(() => {
    const list = practice?.mistakes ?? [];
    const q = mistakeSearch.trim().toLowerCase();
    return list.filter((m) => {
      if (mistakeDomain !== "all" && m.domain !== mistakeDomain) return false;
      if (!q) return true;
      return (
        m.item_title.toLowerCase().includes(q) ||
        m.failure_tags.some((t) => formatFailureTag(t).toLowerCase().includes(q))
      );
    });
  }, [mistakeDomain, mistakeSearch, practice]);

  const filteredCsCards = useMemo(() => {
    const list = catalog?.coreCsCards ?? [];
    const userLang = me?.profile.target_language ?? "python";
    const q = csSearch.trim().toLowerCase();
    return list.filter((c) => {
      if (c.language !== "any" && c.language !== userLang) return false;
      if (!q) return true;
      return (
        c.prompt.toLowerCase().includes(q) ||
        (skillNameMap.get(c.subskill_id) ?? "").toLowerCase().includes(q)
      );
    });
  }, [catalog, csSearch, me?.profile.target_language, skillNameMap]);

  const activeCsCard = useMemo(
    () => filteredCsCards.find((c) => c.id === selectedCsId) ?? filteredCsCards[0] ?? null,
    [filteredCsCards, selectedCsId],
  );

  const activeMachine = useMemo(
    () =>
      catalog?.machineCodingSpecs.find((s) => s.id === selectedMachineId) ??
      catalog?.machineCodingSpecs[0] ??
      null,
    [catalog, selectedMachineId],
  );

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, idx: number): void {
    let nextIdx = idx;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % TAB_LIST.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + TAB_LIST.length) % TAB_LIST.length;
    else return;
    e.preventDefault();
    const target = TAB_LIST[nextIdx];
    if (target) {
      setActiveTab(target.id);
      tabRefs.current[target.id]?.focus();
    }
  }

  async function gradeRecallCard(card: PracticeCardEntryDto, grade: "again" | "good" | "easy") {
    const solved = grade !== "again";
    const hintsUsed = grade === "again" ? 2 : 0;

    // Optimistic removal from due list
    setPractice((prev) =>
      prev
        ? {
            ...prev,
            dueRecallItems: prev.dueRecallItems.filter((c) => c.item_id !== card.item_id),
            stats: { ...prev.stats, dueCount: Math.max(0, prev.stats.dueCount - 1) },
          }
        : prev,
    );
    setRevealRecall(false);
    pushToast({
      title: grade === "again" ? "Queued to review again soon" : "Memory refreshed",
      description: card.item_title,
      tone: grade === "again" ? "info" : "success",
    });

    const res = await apiFetch("/api/attempts", {
      method: "POST",
      body: {
        clientEventId: makeClientEventId(`recall-${card.item_id}`),
        itemId: card.item_id,
        tier: "T3",
        solved,
        hintsUsed,
        elapsedMinutes: 5,
        timed: false,
        failureTags: solved ? [] : ["concept_gap"],
      },
    });
    if (!res.ok) {
      pushToast({ title: res.error ?? "Could not save review", tone: "error" });
    }
    void refreshPractice();
  }

  async function gradeCoreCsCard(grade: "again" | "good" | "easy") {
    if (!activeCsCard) return;
    const solved = grade !== "again";
    const idx = filteredCsCards.findIndex((c) => c.id === activeCsCard.id);
    const nextCard = filteredCsCards[(idx + 1) % Math.max(1, filteredCsCards.length)];
    if (nextCard) setSelectedCsId(nextCard.id);
    setCsRevealed(false);

    pushToast({
      title: solved ? "Card reviewed" : "We'll bring this card back soon",
      tone: solved ? "success" : "info",
    });

    const res = await apiFetch("/api/attempts", {
      method: "POST",
      body: {
        clientEventId: makeClientEventId(`cs-${activeCsCard.id}`),
        itemId: activeCsCard.id,
        tier: "T3",
        solved,
        hintsUsed: solved ? 0 : 2,
        elapsedMinutes: 3,
        timed: false,
        failureTags: solved ? [] : ["concept_gap"],
      },
    });
    if (!res.ok) {
      pushToast({ title: res.error ?? "Could not save card review", tone: "error" });
    }
    void refreshPractice();
  }

  if (authLoading || !catalog) {
    return <WorkspaceSkeleton />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight m-0">Practice Lab</h1>
          <p className="text-sm m-0" style={{ color: "var(--text-muted)" }}>
            Instant SQL sandbox, spaced-repetition memory review, and Core CS flashcards.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-medium"
            style={{
              backgroundColor:
                sqlEngineState === "ready" ? "var(--confirmed-soft)" : "var(--bg-subtle)",
              color: sqlEngineState === "ready" ? "var(--status-confirmed)" : "var(--text-muted)",
            }}
          >
            <Database size={12} strokeWidth={1.75} />
            {sqlEngineState === "ready" ? "SQL engine ready" : "Warming SQL engine..."}
          </span>
          {practice && (
            <span
              className="px-2.5 py-1 rounded-full font-mono-tabular"
              style={{ backgroundColor: "var(--bg-subtle)", color: "var(--text-ink)" }}
            >
              {practice.stats.dueCount} due · {practice.stats.mistakeCount} mistakes
            </span>
          )}
        </div>
      </div>

      {/* Accessible Tabs */}
      <div role="tablist" aria-label="Practice Lab sections" className="cadence-tablist">
        {TAB_LIST.map((tab, idx) => {
          const Icon = tab.icon;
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
              <Icon size={15} strokeWidth={1.75} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: SQL Sandbox */}
      <div id="panel-sql" role="tabpanel" aria-labelledby="tab-sql" hidden={activeTab !== "sql"}>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-4 space-y-3">
            <div className="relative">
              <Search
                size={13}
                className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: "var(--text-muted)" }}
              />
              <input
                type="search"
                data-cadence-search="true"
                value={sqlSearch}
                onChange={(e) => setSqlSearch(e.target.value)}
                placeholder="Search SQL drills (/)"
                className="cadence-input pl-8 py-1.5 text-xs"
              />
            </div>
            <div className="space-y-1.5 max-h-[32rem] overflow-y-auto pr-1">
              {filteredSqlDrills.map((d) => {
                const selected = activeSqlDrill?.id === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setSelectedSqlId(d.id)}
                    className="w-full text-left p-3 rounded-lg border cursor-pointer transition-colors"
                    style={{
                      backgroundColor: selected ? "var(--brand-soft)" : "var(--bg-surface)",
                      borderColor: selected ? "var(--brand-fill)" : "var(--border-subtle)",
                    }}
                  >
                    <div className="text-sm font-medium">{d.title}</div>
                    <div className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
                      {d.subskills.map((s) => skillNameMap.get(s) ?? s).join(", ")} ·{" "}
                      {d.par_minutes}m
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-8">
            {activeSqlDrill ? (
              <SqlDrillRunner
                drill={activeSqlDrill}
                onAttemptLogged={() => {
                  pushToast({ title: "SQL drill logged", tone: "success" });
                  void refreshPractice();
                }}
                onFlagged={() => {
                  pushToast({ title: "Removed drill from your bank", tone: "info" });
                  void refreshCatalog();
                }}
              />
            ) : (
              <div
                className="cadence-card p-8 text-center text-sm"
                style={{ color: "var(--text-muted)" }}
              >
                No SQL drills match your search.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Tab 2: Memory Review */}
      <div
        id="panel-recall"
        role="tabpanel"
        aria-labelledby="tab-recall"
        hidden={activeTab !== "recall"}
      >
        {dueRecallList.length === 0 ? (
          <div className="cadence-card p-10 text-center space-y-3">
            <CheckCircle2
              size={32}
              strokeWidth={1.5}
              className="mx-auto"
              style={{ color: "var(--status-confirmed)" }}
            />
            <div className="text-base font-semibold">All caught up on memory reviews</div>
            <p className="text-sm m-0 max-w-md mx-auto" style={{ color: "var(--text-muted)" }}>
              Nothing is fading right now. Solve a problem on Today or practice Core CS cards to
              keep your review queue active.
            </p>
            <button
              type="button"
              onClick={() => setActiveTab("corecs")}
              className="cadence-btn-primary px-4 py-2 text-xs"
            >
              Review Core CS Cards
            </button>
          </div>
        ) : activeRecall ? (
          <div className="cadence-card p-6 space-y-5 max-w-2xl">
            <div
              className="flex items-center justify-between text-xs"
              style={{ color: "var(--text-muted)" }}
            >
              <span>{dueRecallList.length} due right now</span>
              <span className="font-mono-tabular">
                Recall chance: {Math.round(activeRecall.retrievability * 100)}%
              </span>
            </div>
            <h2 className="text-xl font-semibold m-0">{activeRecall.item_title}</h2>
            {activeRecall.prompt && <p className="text-sm m-0">{activeRecall.prompt}</p>}

            {!revealRecall ? (
              <button
                type="button"
                onClick={() => setRevealRecall(true)}
                className="cadence-btn-primary px-4 py-2 text-sm"
              >
                Show Answer
              </button>
            ) : (
              <div className="space-y-4">
                {activeRecall.answer && (
                  <div
                    className="p-4 rounded-lg text-sm"
                    style={{ backgroundColor: "var(--bg-subtle)" }}
                  >
                    {activeRecall.answer}
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void gradeRecallCard(activeRecall, "again")}
                    className="cadence-pill cadence-pill-weak px-4 py-2"
                    data-active="true"
                  >
                    Forgot — Review Soon
                  </button>
                  <button
                    type="button"
                    onClick={() => void gradeRecallCard(activeRecall, "good")}
                    className="cadence-btn-primary px-4 py-2 text-xs"
                  >
                    Remembered
                  </button>
                  <button
                    type="button"
                    onClick={() => void gradeRecallCard(activeRecall, "easy")}
                    className="cadence-btn-secondary px-4 py-2 text-xs"
                  >
                    Easy
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </div>

      {/* Tab 3: Mistake Log */}
      <div
        id="panel-mistakes"
        role="tabpanel"
        aria-labelledby="tab-mistakes"
        hidden={activeTab !== "mistakes"}
        className="space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {(["all", "dsa", "sql", "core_cs"] as const).map((dom) => (
              <button
                key={dom}
                type="button"
                aria-pressed={mistakeDomain === dom}
                onClick={() => setMistakeDomain(dom)}
                className="cadence-pill text-xs py-1.5 px-3"
              >
                {dom === "all"
                  ? "All"
                  : dom === "dsa"
                    ? "Algorithms"
                    : dom === "sql"
                      ? "SQL"
                      : "Core CS"}
              </button>
            ))}
          </div>
          <input
            type="search"
            value={mistakeSearch}
            onChange={(e) => setMistakeSearch(e.target.value)}
            placeholder="Search mistakes..."
            className="cadence-input py-1.5 text-xs w-52"
          />
        </div>

        {filteredMistakes.length === 0 ? (
          <div className="cadence-card p-10 text-center space-y-2">
            <Layers
              size={28}
              strokeWidth={1.5}
              className="mx-auto"
              style={{ color: "var(--text-muted)" }}
            />
            <div className="text-sm font-semibold">No mistakes logged yet</div>
            <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
              Whenever you tag a tough attempt, it appears here so you can spot patterns fast.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {filteredMistakes.map((m) => (
              <div
                key={m.event_id}
                className="cadence-card p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="text-sm font-semibold">{m.item_title}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {m.failure_tags.map((t) => (
                      <span
                        key={t}
                        className="text-xs px-2 py-0.5 rounded-full font-medium"
                        style={{ backgroundColor: "var(--weak-soft)", color: "var(--status-weak)" }}
                      >
                        {formatFailureTag(t)}
                      </span>
                    ))}
                  </div>
                </div>
                <span className="text-xs font-mono-tabular" style={{ color: "var(--text-muted)" }}>
                  {new Date(m.occurred_at).toLocaleDateString()}
                </span>
              </div>
            ))}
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
        <div className="relative max-w-sm">
          <Search
            size={13}
            className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: "var(--text-muted)" }}
          />
          <input
            type="search"
            value={csSearch}
            onChange={(e) => setCsSearch(e.target.value)}
            placeholder="Filter Core CS topics..."
            className="cadence-input pl-8 py-1.5 text-xs"
          />
        </div>

        {activeCsCard ? (
          <div className="cadence-card p-6 space-y-5 max-w-2xl">
            <div
              className="flex items-center justify-between text-xs"
              style={{ color: "var(--text-muted)" }}
            >
              <span>{skillNameMap.get(activeCsCard.subskill_id) ?? activeCsCard.subskill_id}</span>
              <span className="font-mono-tabular">{filteredCsCards.length} cards</span>
            </div>
            <h2 className="text-lg font-semibold leading-snug m-0">{activeCsCard.prompt}</h2>
            {!csRevealed ? (
              <button
                type="button"
                onClick={() => setCsRevealed(true)}
                className="cadence-btn-primary px-4 py-2 text-sm"
              >
                Reveal Answer
              </button>
            ) : (
              <div className="space-y-4">
                <div
                  className="p-4 rounded-lg text-sm space-y-2"
                  style={{ backgroundColor: "var(--bg-subtle)" }}
                >
                  <p className="m-0">{activeCsCard.answer}</p>
                  {activeCsCard.key_points.length > 0 && (
                    <ul
                      className="m-0 pl-4 text-xs space-y-1"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {activeCsCard.key_points.map((kp, i) => (
                        <li key={i}>{kp}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void gradeCoreCsCard("again")}
                    className="cadence-btn-secondary px-4 py-2 text-xs"
                    style={{ color: "var(--status-weak)", borderColor: "var(--status-weak)" }}
                  >
                    Need Review
                  </button>
                  <button
                    type="button"
                    onClick={() => void gradeCoreCsCard("good")}
                    className="cadence-btn-primary px-4 py-2 text-xs"
                  >
                    Got It
                  </button>
                  <button
                    type="button"
                    onClick={() => void gradeCoreCsCard("easy")}
                    className="cadence-btn-secondary px-4 py-2 text-xs"
                  >
                    Too Easy
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div
            className="cadence-card p-8 text-center text-sm"
            style={{ color: "var(--text-muted)" }}
          >
            No flashcards match your filter.
          </div>
        )}
      </div>

      {/* Tab 5: Machine Coding Checklists */}
      <div
        id="panel-machine"
        role="tabpanel"
        aria-labelledby="tab-machine"
        hidden={activeTab !== "machine"}
        className="space-y-4"
      >
        <div className="flex flex-wrap gap-2">
          {catalog.machineCodingSpecs.map((spec) => (
            <button
              key={spec.id}
              type="button"
              aria-pressed={activeMachine?.id === spec.id}
              onClick={() => setSelectedMachineId(spec.id)}
              className="cadence-pill text-xs py-1.5 px-3"
            >
              {spec.title}
            </button>
          ))}
        </div>

        {activeMachine && (
          <div className="cadence-card p-6 space-y-4 max-w-3xl">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold m-0">{activeMachine.title}</h2>
              <p className="text-sm m-0" style={{ color: "var(--text-muted)" }}>
                {activeMachine.summary}
              </p>
            </div>
            <div className="space-y-2">
              <h3 className="text-sm font-semibold m-0">Design Checklist</h3>
              {activeMachine.design_checklist.map((item, idx) => {
                const key = `${activeMachine.id}-${idx}`;
                return (
                  <label
                    key={key}
                    className="flex items-start gap-2.5 text-sm p-2.5 rounded-lg border cursor-pointer"
                    style={{ borderColor: "var(--border-subtle)" }}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(checkedItems[key])}
                      onChange={(e) =>
                        setCheckedItems((prev) => ({ ...prev, [key]: e.target.checked }))
                      }
                      className="mt-0.5"
                    />
                    <span className={checkedItems[key] ? "line-through opacity-70" : ""}>
                      {item}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function PracticeLabPage() {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <PracticeLabWorkspace />
    </Suspense>
  );
}
