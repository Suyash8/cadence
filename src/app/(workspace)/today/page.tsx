"use client";

import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  Circle,
  Code2,
  ExternalLink,
  FastForward,
  Flag,
  Lightbulb,
  MoreHorizontal,
  RefreshCw,
  ShieldAlert,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { apiFetch, makeClientEventId } from "../../_components/api-client";
import { CodeEditor, type EditorLanguage } from "../../_components/CodeEditor";
import { getPatternPlaybook } from "../../_components/pattern-playbooks";
import { PhaseTimer, type TimerSessionDto } from "../../_components/PhaseTimer";
import { WorkspaceSkeleton } from "../../_components/Skeleton";
import { SqlDrillRunner } from "../../_components/SqlDrillRunner";
import { useToast } from "../../_components/ToastProvider";
import {
  FAILURE_TAG_ORDER,
  explainPlanItemReason,
  formatBlockTitle,
  formatFailureTag,
  formatNextReview,
} from "../../_components/ui-labels";
import { useWorkspace } from "../../_components/WorkspaceContext";

interface AttemptFeedbackPayload {
  duplicate: boolean;
  feedback?: {
    skillDeltas: Array<{
      subskillId: string;
      eloBefore: number;
      eloAfter: number;
      masteryBefore: number;
      masteryAfter: number;
      stateBefore: string;
      stateAfter: string;
      newlyConfirmed: boolean;
    }>;
    nextReviewDays: number | null;
  };
}

interface SyncedItemDto {
  submissionId: string;
  slug: string;
  title: string;
  tier: "T2" | "T4";
  matchedItemId: string | null;
}

const BLOCK_ORDER: ReadonlyArray<"recall" | "core" | "verify_remedial" | "timed_stretch"> = [
  "recall",
  "core",
  "verify_remedial",
  "timed_stretch",
];

const QUICK_FAILURE_TAGS = FAILURE_TAG_ORDER.slice(0, 6);

function TodayWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedItemId = searchParams.get("item");
  const requestedSkillId = searchParams.get("skill");
  const {
    me,
    authLoading,
    catalog,
    catalogItemMap,
    skillNameMap,
    planToday,
    planLoading,
    refreshPlan,
    optimisticCompletePlanItem,
    optimisticFlagItem,
    developerMode,
  } = useWorkspace();
  const { pushToast } = useToast();

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [scratchpads, setScratchpads] = useState<Record<string, string>>({});
  const [dsaTab, setDsaTab] = useState<"playbook" | "editor">("playbook");
  const [customLang, setCustomLang] = useState<EditorLanguage | null>(null);
  const [showStudyAnswer, setShowStudyAnswer] = useState(false);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const overflowRef = useRef<HTMLDivElement | null>(null);

  const [timerSession, setTimerSession] = useState<TimerSessionDto | null>(null);
  const [timerMs, setTimerMs] = useState(0);

  // Sticky 1-row completion bar state
  const [outcomeMode, setOutcomeMode] = useState<"none" | "solved" | "stuck">("none");
  const [hintsUsed, setHintsUsed] = useState<0 | 1 | 2>(0);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  // Focus-return LeetCode sync state
  const [matchedExternalAc, setMatchedExternalAc] = useState<SyncedItemDto | null>(null);
  const [recentSynced, setRecentSynced] = useState<SyncedItemDto[]>([]);
  const openedExternalRef = useRef<{ itemId: string; title: string; openedAt: number } | null>(
    null,
  );
  const lastAutoSyncRef = useRef(0);

  useEffect(() => {
    if (!overflowOpen) return;
    function onDocClick(e: MouseEvent) {
      if (overflowRef.current && !overflowRef.current.contains(e.target as Node)) {
        setOverflowOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [overflowOpen]);

  // Handle ?item=... or ?skill=... deep links from Roadmap, Profile ROI cards, or Skill DAG
  useEffect(() => {
    if (requestedItemId) {
      setSelectedItemId(requestedItemId);
      setOutcomeMode("none");
      return;
    }
    const items = planToday?.plan?.items ?? [];
    if (requestedSkillId) {
      const inPlan = items.find((i) => i.subskills.includes(requestedSkillId));
      if (inPlan) {
        setSelectedItemId(inPlan.item_id);
        setOutcomeMode("none");
        return;
      }
      const inCatalog = catalog?.items.find((i) => i.subskills.includes(requestedSkillId));
      if (inCatalog) {
        setSelectedItemId(inCatalog.id);
        setOutcomeMode("none");
        return;
      }
    }
    if (items.length === 0) return;
    setSelectedItemId((prev) => {
      if (prev) return prev;
      return items.find((i) => !i.completed)?.item_id ?? items[0]?.item_id ?? null;
    });
  }, [requestedItemId, requestedSkillId, planToday, catalog]);

  const plan = planToday?.plan ?? null;
  const activeCatalogItem = selectedItemId ? catalogItemMap.get(selectedItemId) : undefined;
  const activeCoreCsCard = useMemo(
    () =>
      selectedItemId ? (catalog?.coreCsCards.find((c) => c.id === selectedItemId) ?? null) : null,
    [catalog, selectedItemId],
  );
  const activeSqlDrill = useMemo(
    () =>
      selectedItemId ? (catalog?.sqlDrills.find((d) => d.id === selectedItemId) ?? null) : null,
    [catalog, selectedItemId],
  );
  const activePlanItem = useMemo(
    () => plan?.items.find((i) => i.item_id === selectedItemId) ?? null,
    [plan, selectedItemId],
  );

  const editorLang: EditorLanguage =
    customLang ??
    (activeCatalogItem?.domain === "sql" ? "sql" : (me?.profile.target_language ?? "python"));
  const scratchpad = selectedItemId ? (scratchpads[selectedItemId] ?? "") : "";

  const selectItem = useCallback((id: string) => {
    setSelectedItemId(id);
    setOutcomeMode("none");
    setHintsUsed(0);
    setSelectedTags([]);
    setMatchedExternalAc(null);
    setShowStudyAnswer(false);
  }, []);

  const selectNextUnfinished = useCallback(
    (justCompletedId?: string) => {
      const items = plan?.items ?? [];
      const next = items.find((it) => !it.completed && it.item_id !== justCompletedId);
      if (next) selectItem(next.item_id);
    },
    [plan, selectItem],
  );

  const runLeetCodeSync = useCallback(
    async (silent = false) => {
      const username = me?.profile.leetcode_username;
      if (!username) {
        if (!silent) {
          pushToast({
            title: "Add your LeetCode username in Settings",
            description: "Connect your profile to detect accepted submissions automatically.",
            tone: "info",
          });
        }
        return;
      }
      const res = await apiFetch<{
        unavailable?: boolean;
        reason?: string;
        newlySynced?: SyncedItemDto[];
      }>("/api/leetcode/sync", { method: "POST", body: { username } });

      if (!res.ok || !res.data || res.data.unavailable) {
        if (!silent) {
          pushToast({
            title: "Sync unavailable",
            description: res.data?.reason ?? "Could not reach LeetCode right now.",
            tone: "error",
          });
        }
        return;
      }

      const synced = res.data.newlySynced ?? [];
      if (synced.length > 0) {
        setRecentSynced(synced);
        const match = synced.find(
          (s) =>
            s.matchedItemId === selectedItemId ||
            s.matchedItemId === openedExternalRef.current?.itemId,
        );
        if (match) {
          setMatchedExternalAc(match);
          pushToast({ title: `Detected solve: ${match.title}`, tone: "success" });
        } else if (!silent) {
          pushToast({ title: `Synced ${synced.length} new submission(s)`, tone: "success" });
        }
        void refreshPlan();
      } else if (!silent) {
        pushToast({ title: "Already up to date", tone: "info" });
      }
    },
    [me?.profile.leetcode_username, pushToast, refreshPlan, selectedItemId],
  );

  useEffect(() => {
    function handleReturn() {
      if (document.visibilityState !== "visible") return;
      if (!openedExternalRef.current || !me?.profile.leetcode_username) return;
      const now = Date.now();
      if (now - openedExternalRef.current.openedAt < 10_000) return;
      if (now - lastAutoSyncRef.current < 30_000) return;
      lastAutoSyncRef.current = now;
      void runLeetCodeSync(true);
    }
    window.addEventListener("focus", handleReturn);
    document.addEventListener("visibilitychange", handleReturn);
    return () => {
      window.removeEventListener("focus", handleReturn);
      document.removeEventListener("visibilitychange", handleReturn);
    };
  }, [me?.profile.leetcode_username, runLeetCodeSync]);

  async function handleSaveAttempt(isSolved: boolean, overrideTier?: "T2" | "T3"): Promise<void> {
    if (!selectedItemId) return;
    const submittedTier =
      overrideTier ??
      (matchedExternalAc && matchedExternalAc.matchedItemId === selectedItemId && timerSession
        ? "T2"
        : "T3");

    setBusy(true);
    const activeTimerId = timerSession?.id;
    if (timerSession && timerSession.completedAt === null) {
      await apiFetch("/api/timer/phase", {
        method: "POST",
        body: {
          sessionId: timerSession.id,
          itemId: selectedItemId,
          action: "complete",
          clientTimestampMs: Date.now(),
          clientEventId: makeClientEventId("timer-complete-auto"),
        },
      });
    }

    if (isSolved) optimisticCompletePlanItem(selectedItemId);

    const res = await apiFetch<AttemptFeedbackPayload>("/api/attempts", {
      method: "POST",
      body: {
        clientEventId: makeClientEventId("att"),
        itemId: selectedItemId,
        tier: submittedTier,
        solved: isSolved,
        hintsUsed: isSolved ? hintsUsed : 0,
        timed: Boolean(activeTimerId),
        ...(activeTimerId ? { timerSessionId: activeTimerId } : {}),
        ...(timerMs > 0 ? { elapsedMinutes: Math.max(0.5, timerMs / 60_000) } : {}),
        patternCorrect: isSolved ? true : !selectedTags.includes("wrong_pattern"),
        failureTags: isSolved ? [] : selectedTags,
        isProbeAttempt: activePlanItem?.badge === "VERIFY-PROBE",
      },
    });
    setBusy(false);

    if (!res.ok || !res.data) {
      pushToast({
        title: "Could not save attempt",
        description: res.error ?? "Please try again.",
        tone: "error",
      });
      void refreshPlan();
      return;
    }

    const fb = res.data.feedback;
    const primaryDelta = fb?.skillDeltas[0];
    const badges: string[] = [];
    let title = isSolved ? "Logged solve" : "Scheduled for follow-up";
    if (primaryDelta) {
      const eloDiff = primaryDelta.eloAfter - primaryDelta.eloBefore;
      const sign = eloDiff >= 0 ? "+" : "";
      badges.push(`Elo ${sign}${eloDiff}`);
      const mAfter = Math.round(primaryDelta.masteryAfter * 100);
      const skillTitle = skillNameMap.get(primaryDelta.subskillId) ?? "Skill";
      badges.push(`${skillTitle} ${mAfter}%`);
      if (primaryDelta.newlyConfirmed) title = `Mastered: ${skillTitle}`;
    }
    const nextRevLabel = formatNextReview(fb?.nextReviewDays ?? null);
    if (nextRevLabel) badges.push(nextRevLabel);

    const hasNext = Boolean(
      plan?.items.find((it) => !it.completed && it.item_id !== selectedItemId),
    );

    pushToast({
      title,
      tone: isSolved ? "reward" : "info",
      badges,
      ...(isSolved && hasNext
        ? {
            action: {
              label: "Next problem",
              onClick: () => selectNextUnfinished(selectedItemId),
            },
          }
        : {}),
    });

    setOutcomeMode("none");
    setHintsUsed(0);
    setSelectedTags([]);
    setMatchedExternalAc(null);
    openedExternalRef.current = null;
    void refreshPlan();
  }

  async function handleTagSyncedFailure(item: SyncedItemDto, tag: string): Promise<void> {
    if (!item.matchedItemId) return;
    const res = await apiFetch("/api/attempts", {
      method: "POST",
      body: {
        clientEventId: makeClientEventId(`sync-tag-${item.submissionId}`),
        itemId: item.matchedItemId,
        tier: "T3",
        solved: false,
        hintsUsed: 1,
        timed: false,
        patternCorrect: tag !== "wrong_pattern",
        failureTags: [tag],
      },
    });
    if (res.ok) {
      pushToast({ title: `Saved: ${formatFailureTag(tag, true)}`, tone: "success" });
      setRecentSynced((prev) => prev.filter((s) => s.submissionId !== item.submissionId));
      void refreshPlan();
    }
  }

  async function handleFlagItem(itemId: string): Promise<void> {
    optimisticFlagItem(itemId);
    const res = await apiFetch("/api/content/flag", {
      method: "POST",
      body: { itemId, reason: "Flagged from Today workspace" },
    });
    if (res.ok) {
      pushToast({ title: "Removed from queue", tone: "info" });
      void refreshPlan();
    } else {
      pushToast({ title: res.error ?? "Could not remove item", tone: "error" });
    }
  }

  async function handlePullForward(): Promise<void> {
    setOverflowOpen(false);
    setBusy(true);
    const res = await apiFetch<{ pulledItems: unknown[]; alreadyApplied: boolean }>(
      "/api/plan/pull-forward",
      { method: "POST", body: { clientEventId: makeClientEventId("pull") } },
    );
    setBusy(false);
    if (!res.ok || !res.data) {
      pushToast({ title: res.error ?? "Could not add extra practice", tone: "error" });
      return;
    }
    pushToast({
      title: res.data.alreadyApplied
        ? "Extra practice already added today"
        : `Added ${res.data.pulledItems.length} problem(s)`,
      tone: res.data.alreadyApplied ? "info" : "success",
    });
    void refreshPlan();
  }

  async function handleCloseDay(): Promise<void> {
    setOverflowOpen(false);
    setBusy(true);
    const res = await apiFetch<{ alreadyClosed: boolean }>("/api/plan/close-day", {
      method: "POST",
      body: { clientEventId: makeClientEventId("close") },
    });
    setBusy(false);
    if (!res.ok || !res.data) {
      pushToast({ title: res.error ?? "Could not wrap up day", tone: "error" });
      return;
    }
    pushToast({
      title: res.data.alreadyClosed
        ? "Already wrapped up today"
        : "Wrapped up — tomorrow's plan is ready",
      tone: "success",
    });
    void refreshPlan();
  }

  function handleFormSubmit(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    if (outcomeMode === "solved") void handleSaveAttempt(true);
    else if (outcomeMode === "stuck") void handleSaveAttempt(false);
  }

  if (authLoading || (!planToday && planLoading)) {
    return <WorkspaceSkeleton />;
  }

  const allItems = plan?.items ?? [];
  const completedCount = allItems.filter((i) => i.completed).length;
  const remainingMinutes = allItems
    .filter((i) => !i.completed)
    .reduce((sum, i) => sum + i.expected_minutes, 0);
  const progressPct =
    allItems.length > 0 ? Math.round((completedCount / allItems.length) * 100) : 0;
  const summary = planToday?.summary;

  const activePrimarySubskillId =
    activeCatalogItem?.subskills[0] ?? activePlanItem?.subskills[0] ?? "";
  const activePrimarySkillName = skillNameMap.get(activePrimarySubskillId) ?? "Core Practice";
  const activeRecentFailure = activePrimarySubskillId
    ? planToday?.recentFailuresBySkill?.[activePrimarySubskillId]
    : undefined;
  const coachingNote = explainPlanItemReason({
    badge: activePlanItem?.badge ?? "CORE",
    skillName: activePrimarySkillName,
    recentFailureTag: activeRecentFailure?.tag ?? null,
    recentFailureDays: activeRecentFailure?.daysAgo ?? null,
  });

  const activePlaybook = getPatternPlaybook(activePrimarySubskillId);
  const activeNode = catalog?.dagNodes.find((n) => n.id === activePrimarySubskillId);
  const prereqNames = (activeNode?.prerequisites ?? []).map((id) => skillNameMap.get(id) ?? id);
  const promoteWrapUp = progressPct >= 80 && !plan?.closed;

  const requestedSkillItems = requestedSkillId
    ? (catalog?.items.filter((i) => i.subskills.includes(requestedSkillId)).slice(0, 4) ?? [])
    : [];

  return (
    <div className="space-y-5">
      {/* Slim 48px Top Bar with 2px full-bleed progress line */}
      <div className="relative h-12 flex items-center justify-between gap-4 border-b border-hairline pb-1">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h1 className="text-xl font-semibold tracking-tight m-0 text-ink shrink-0">
            Day {summary?.dayNumber ?? plan?.day_number ?? 1} of{" "}
            {summary?.sprintDays ?? me?.profile.sprint_days ?? 15}
          </h1>
          <span className="text-xs text-muted font-mono-tabular truncate">
            {completedCount}/{allItems.length} done
            {remainingMinutes > 0 ? ` · ~${remainingMinutes}m left` : ""}
            {summary && summary.streakDays > 0 ? ` · ${summary.streakDays}d streak` : ""}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {promoteWrapUp && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCloseDay()}
              className="cadence-btn-primary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
            >
              <CalendarCheck size={13} strokeWidth={1.75} />
              Wrap Up Day
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void runLeetCodeSync(false)}
            aria-label="Sync LeetCode"
            title="Sync LeetCode"
            className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-subtle bg-transparent border-0 cursor-pointer transition-colors"
          >
            <RefreshCw size={15} strokeWidth={1.75} />
          </button>

          <div className="relative" ref={overflowRef}>
            <button
              type="button"
              aria-label="More actions"
              aria-expanded={overflowOpen}
              onClick={() => setOverflowOpen((v) => !v)}
              className="p-1.5 rounded-md text-muted hover:text-ink hover:bg-subtle bg-transparent border-0 cursor-pointer transition-colors"
            >
              <MoreHorizontal size={16} strokeWidth={1.75} />
            </button>
            {overflowOpen && (
              <div
                role="menu"
                className="cadence-card-elevated absolute right-0 top-9 w-48 p-1 space-y-0.5 z-30"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handlePullForward()}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-xs text-ink hover:bg-subtle bg-transparent border-0 cursor-pointer text-left"
                >
                  <FastForward size={13} className="text-muted" />
                  Add extra practice
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleCloseDay()}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-xs text-ink hover:bg-subtle bg-transparent border-0 cursor-pointer text-left"
                >
                  <CalendarCheck size={13} className="text-muted" />
                  Wrap up today
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 2px Progress Line along bottom edge */}
        <div className="absolute bottom-[-1px] left-0 right-0 h-[2px] bg-transparent">
          <div
            className={`h-full transition-[width] duration-300 ${
              progressPct >= 100 ? "bg-confirmed" : "bg-brand"
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Focused Skill Deep-Link Banner (from Profile ROI cards or Skill DAG) */}
      {requestedSkillId && (
        <div className="cadence-surface-panel px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="cadence-badge cadence-badge-brand">Focused skill</span>
            <span className="font-semibold text-ink">
              {skillNameMap.get(requestedSkillId) ?? requestedSkillId}
            </span>
            {requestedSkillItems.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pl-1">
                {requestedSkillItems.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    aria-pressed={selectedItemId === it.id}
                    onClick={() => selectItem(it.id)}
                    className="cadence-pill text-xs py-0.5 px-2.5"
                  >
                    {it.title}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => router.replace("/today")}
            aria-label="Clear focused skill"
            className="p-1 rounded text-muted hover:text-ink hover:bg-subtle bg-transparent border-0 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Inline detected LeetCode AC prompt */}
      {matchedExternalAc && (
        <div className="cadence-surface-panel flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs">
          <span className="inline-flex items-center gap-2 text-ink">
            <span className="cadence-dot bg-confirmed" />
            Detected accepted solve for <strong>{matchedExternalAc.title}</strong>
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSaveAttempt(true, timerSession ? "T2" : "T3")}
            className="cadence-btn-primary px-3 py-1 text-xs"
          >
            Log solve
          </button>
        </div>
      )}

      {/* Subtle quick-tag bar for newly synced solves */}
      {recentSynced.length > 0 && (
        <div className="cadence-surface-panel flex flex-wrap items-center gap-2 px-3.5 py-2 text-xs">
          <span className="text-muted">Quick-tag synced solve:</span>
          {recentSynced.slice(0, 1).map((s) => (
            <div key={s.submissionId} className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-ink">{s.title}</span>
              {(["wrong_pattern", "implementation_bug", "tle_complexity"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => void handleTagSyncedFailure(s, t)}
                  className="cadence-pill text-xs py-0.5 px-2"
                >
                  {formatFailureTag(t, true)}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* Main Split Focus Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Flat Borderless Queue */}
        <section className="lg:col-span-5" aria-label="Today's queue">
          {!plan || allItems.length === 0 ? (
            <div className="cadence-card py-12 px-6 text-center space-y-3">
              <div className="text-sm font-semibold text-ink">Nothing queued for today</div>
              <p className="text-xs text-muted m-0">
                Add extra practice or run the diagnostic to build your queue.
              </p>
              <div className="flex justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handlePullForward()}
                  className="cadence-btn-primary px-3.5 py-1.5 text-xs"
                >
                  Add extra practice
                </button>
                <Link
                  href="/onboarding"
                  className="cadence-btn-secondary px-3.5 py-1.5 text-xs no-underline inline-flex items-center"
                >
                  Diagnostic
                </Link>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {BLOCK_ORDER.map((blockKey) => {
                const items = plan.items.filter((i) => i.block === blockKey);
                if (items.length === 0) return null;
                return (
                  <div key={blockKey}>
                    <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted px-2 pb-1.5 m-0">
                      {formatBlockTitle(blockKey)}
                    </h2>
                    <ul className="list-none m-0 p-0 divide-y divide-hairline border-t border-b border-hairline">
                      {items.map((item) => {
                        const meta = catalogItemMap.get(item.item_id);
                        const isSelected = selectedItemId === item.item_id;
                        const skillId = meta?.subskills[0] ?? item.subskills[0] ?? "";
                        const skillName = skillNameMap.get(skillId) ?? "General";
                        const dotClass = item.completed
                          ? "bg-confirmed"
                          : item.badge === "VERIFY-PROBE" || item.badge === "REMEDIAL"
                            ? "bg-provisional"
                            : "bg-hairline-strong";

                        return (
                          <li
                            key={item.item_id}
                            className={`group flex items-center gap-1 transition-colors ${
                              isSelected
                                ? "border-l-2 border-l-accent bg-surface"
                                : "border-l-2 border-l-transparent hover:bg-surface"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => selectItem(item.item_id)}
                              className="flex-1 min-w-0 flex items-center gap-2.5 py-2.5 pl-2.5 pr-1 text-left bg-transparent border-0 cursor-pointer"
                            >
                              {item.completed ? (
                                <CheckCircle2
                                  size={15}
                                  strokeWidth={2}
                                  className="shrink-0 text-confirmed"
                                />
                              ) : (
                                <Circle
                                  size={15}
                                  strokeWidth={1.6}
                                  className="shrink-0 text-muted"
                                />
                              )}
                              <div className="min-w-0 flex-1">
                                <div
                                  className={`text-sm truncate ${
                                    item.completed
                                      ? "line-through text-muted"
                                      : isSelected
                                        ? "font-semibold text-ink"
                                        : "font-medium text-ink"
                                  }`}
                                >
                                  {meta?.title ?? item.item_id}
                                </div>
                                <div className="flex items-center gap-1.5 text-[11px] text-muted">
                                  <span className={`cadence-dot ${dotClass}`} />
                                  <span className="truncate">{skillName}</span>
                                </div>
                              </div>
                              <span className="text-xs font-mono-tabular text-muted shrink-0 pr-1">
                                {item.expected_minutes}m
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleFlagItem(item.item_id)}
                              title="Remove from queue"
                              aria-label={`Remove ${meta?.title ?? item.item_id}`}
                              className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 mr-1 rounded text-muted hover:text-ink hover:bg-subtle bg-transparent border-0 cursor-pointer transition-opacity"
                            >
                              <Flag size={13} strokeWidth={1.75} />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Single Cohesive Right Focus Surface */}
        <section className="lg:col-span-7" aria-label="Active focus pane">
          {selectedItemId ? (
            activeCoreCsCard ? (
              /* Core CS Concept Study & Recall Card */
              <div className="cadence-card overflow-hidden">
                <div className="p-5 space-y-4 border-b border-hairline">
                  <div className="flex items-center justify-between gap-2 text-xs text-muted">
                    <span className="inline-flex items-center gap-2">
                      <span
                        className={`cadence-dot ${
                          activePlanItem?.completed ? "bg-confirmed" : "bg-brand"
                        }`}
                      />
                      <span>{activePrimarySkillName}</span>
                    </span>
                    <span className="cadence-badge cadence-badge-neutral">
                      <BookOpen size={12} strokeWidth={1.75} />
                      Concept Recall
                    </span>
                  </div>

                  <h2 className="text-lg font-semibold tracking-tight m-0 leading-snug text-ink">
                    {activeCoreCsCard.prompt}
                  </h2>

                  <p className="text-sm text-muted m-0 leading-relaxed">{coachingNote}</p>

                  {!showStudyAnswer ? (
                    <button
                      type="button"
                      onClick={() => setShowStudyAnswer(true)}
                      className="cadence-btn-secondary px-4 py-2 text-xs inline-flex items-center gap-1.5"
                    >
                      <BookOpen size={14} strokeWidth={1.75} />
                      Reveal Study Answer &amp; Key Points
                    </button>
                  ) : (
                    <div className="cadence-surface-panel p-4 space-y-3">
                      <div className="text-xs font-semibold uppercase tracking-wider text-muted">
                        Study Notes
                      </div>
                      <p className="text-sm text-ink m-0 leading-relaxed">
                        {activeCoreCsCard.answer}
                      </p>
                      {activeCoreCsCard.key_points.length > 0 && (
                        <ul className="m-0 pl-4 space-y-1 text-xs text-muted">
                          {activeCoreCsCard.key_points.map((kp, i) => (
                            <li key={i}>{kp}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>

                <div className="px-5 py-3.5 bg-surface flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSaveAttempt(true)}
                      className="cadence-btn-primary px-4 py-1.5 text-xs inline-flex items-center gap-1.5"
                    >
                      <CheckCircle2 size={14} strokeWidth={2} />
                      {busy ? "Saving..." : "Got It"}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSaveAttempt(false)}
                      className="cadence-btn-secondary px-3.5 py-1.5 text-xs"
                    >
                      Need Review
                    </button>
                  </div>
                  {activePlanItem?.completed && (
                    <button
                      type="button"
                      onClick={() => selectNextUnfinished(selectedItemId)}
                      className="cadence-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1"
                    >
                      Next item
                      <ArrowRight size={13} />
                    </button>
                  )}
                </div>
              </div>
            ) : activeSqlDrill ? (
              /* Inline SQL Sandbox Drill */
              <div className="space-y-3">
                <div className="cadence-card p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs text-muted">
                    <span className="cadence-dot bg-brand" />
                    <span>{activePrimarySkillName} · Interactive SQL Sandbox</span>
                  </div>
                  <p className="text-xs text-muted m-0">{coachingNote}</p>
                </div>
                <SqlDrillRunner
                  drill={activeSqlDrill}
                  onAttemptLogged={() => {
                    optimisticCompletePlanItem(selectedItemId);
                    pushToast({
                      title: "SQL drill completed",
                      tone: "reward",
                      action: {
                        label: "Next item",
                        onClick: () => selectNextUnfinished(selectedItemId),
                      },
                    });
                    void refreshPlan();
                  }}
                  onFlagged={() => {
                    void handleFlagItem(selectedItemId);
                  }}
                />
              </div>
            ) : (
              /* Upgraded DSA Focus Workbench with Pattern Playbook + In-App IDE */
              <div className="cadence-card overflow-hidden">
                {/* Top Header + CTA + Inline Timer */}
                <div className="p-5 space-y-4 border-b border-hairline">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                        <span
                          className={`cadence-dot ${
                            activePlanItem?.completed ? "bg-confirmed" : "bg-brand"
                          }`}
                        />
                        <span className="font-medium text-ink">{activePrimarySkillName}</span>
                        {activeCatalogItem && (
                          <span className="font-mono-tabular text-[11px] text-muted">
                            · ~{activeCatalogItem.par_minutes}m target
                          </span>
                        )}
                        {developerMode &&
                          activeCatalogItem?.url &&
                          activeCatalogItem.verified_at === null && (
                            <span
                              title="External link not yet live-checked"
                              className="inline-flex"
                            >
                              <ShieldAlert size={12} strokeWidth={1.75} />
                            </span>
                          )}
                      </div>
                      <h2 className="text-lg font-semibold tracking-tight m-0 text-ink">
                        {activeCatalogItem?.title ?? selectedItemId}
                      </h2>
                      <p className="text-sm text-muted m-0 leading-relaxed">{coachingNote}</p>
                    </div>

                    {activeCatalogItem?.url && (
                      <a
                        href={activeCatalogItem.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          openedExternalRef.current = {
                            itemId: selectedItemId,
                            title: activeCatalogItem.title,
                            openedAt: Date.now(),
                          };
                        }}
                        className="cadence-btn-primary px-3.5 py-2 text-xs no-underline inline-flex items-center gap-1.5 shrink-0"
                      >
                        Open Problem
                        <ExternalLink size={13} strokeWidth={1.75} />
                      </a>
                    )}
                  </div>

                  <div className="pt-3 border-t border-hairline">
                    <PhaseTimer
                      key={selectedItemId}
                      itemId={selectedItemId}
                      onSessionUpdate={(sess, totalMs) => {
                        setTimerSession(sess);
                        setTimerMs(totalMs);
                      }}
                    />
                  </div>
                </div>

                {/* Inner Workbench Tabs: Pattern Playbook vs Code Workspace */}
                <div className="cadence-tablist px-3 bg-surface" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={dsaTab === "playbook"}
                    onClick={() => setDsaTab("playbook")}
                    className="cadence-tab"
                  >
                    <Lightbulb size={14} strokeWidth={1.75} />
                    Pattern Playbook
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={dsaTab === "editor"}
                    onClick={() => setDsaTab("editor")}
                    className="cadence-tab"
                  >
                    <Code2 size={14} strokeWidth={1.75} />
                    Code Workspace
                  </button>
                </div>

                {dsaTab === "playbook" ? (
                  <div className="p-5 space-y-4 border-b border-hairline text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-sm text-ink">
                        {activePlaybook.patternName}
                      </div>
                      <span className="cadence-badge cadence-badge-neutral font-mono-tabular">
                        {activePlaybook.complexity}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="cadence-surface-panel p-3 space-y-1">
                        <div className="font-semibold text-ink">When to reach for it</div>
                        <p className="text-muted m-0 leading-relaxed">{activePlaybook.whenToUse}</p>
                      </div>
                      <div className="cadence-surface-panel p-3 space-y-1">
                        <div className="font-semibold text-ink">Core invariant</div>
                        <p className="text-muted m-0 leading-relaxed">{activePlaybook.invariant}</p>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="font-semibold text-ink">Reference skeleton</div>
                      <pre className="m-0 p-3.5 rounded-lg border border-hairline bg-surface font-mono-tabular text-xs overflow-x-auto text-ink leading-relaxed">
                        {activePlaybook.template}
                      </pre>
                    </div>

                    <div className="space-y-1.5">
                      <div className="font-semibold text-ink inline-flex items-center gap-1.5">
                        <AlertTriangle size={13} className="text-provisional" />
                        Common interview traps
                      </div>
                      <ul className="m-0 pl-4 space-y-1 text-muted">
                        {activePlaybook.traps.map((trap, i) => (
                          <li key={i}>{trap}</li>
                        ))}
                      </ul>
                    </div>

                    {prereqNames.length > 0 && (
                      <div className="pt-2 border-t border-hairline flex flex-wrap items-center gap-1.5">
                        <span className="text-muted font-medium">Builds on:</span>
                        {prereqNames.map((p) => (
                          <span key={p} className="cadence-badge cadence-badge-neutral">
                            {p}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-5 border-b border-hairline space-y-3">
                    <CodeEditor
                      value={scratchpad}
                      language={editorLang}
                      onLanguageChange={(nextLang) => setCustomLang(nextLang)}
                      onReset={() =>
                        setScratchpads((prev) => ({
                          ...prev,
                          [selectedItemId]: activePlaybook.template,
                        }))
                      }
                      onChange={(nextVal) =>
                        setScratchpads((prev) => ({ ...prev, [selectedItemId]: nextVal }))
                      }
                      ariaLabel="Problem code workspace"
                      minHeight={240}
                    />
                  </div>
                )}

                {/* Bottom: 1-row sticky completion bar */}
                <form onSubmit={handleFormSubmit} className="px-5 py-3.5 bg-surface space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2" role="group" aria-label="Mark outcome">
                      <button
                        type="button"
                        aria-pressed={outcomeMode === "solved"}
                        onClick={() => setOutcomeMode((m) => (m === "solved" ? "none" : "solved"))}
                        className="cadence-pill cadence-pill-confirmed text-xs py-1.5 px-3"
                      >
                        <CheckCircle2 size={14} strokeWidth={2} />
                        Solved
                      </button>
                      <button
                        type="button"
                        aria-pressed={outcomeMode === "stuck"}
                        onClick={() => setOutcomeMode((m) => (m === "stuck" ? "none" : "stuck"))}
                        className="cadence-pill cadence-pill-weak text-xs py-1.5 px-3"
                      >
                        Got Stuck
                      </button>
                    </div>

                    {activePlanItem?.completed && outcomeMode === "none" && (
                      <button
                        type="button"
                        onClick={() => selectNextUnfinished(selectedItemId)}
                        className="cadence-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1"
                      >
                        Next problem
                        <ArrowRight size={13} />
                      </button>
                    )}
                  </div>

                  {outcomeMode === "solved" && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-hairline">
                      <div
                        className="flex items-center gap-1.5"
                        role="group"
                        aria-label="Hints used"
                      >
                        {(
                          [
                            { val: 0, label: "Clean" },
                            { val: 1, label: "1 hint" },
                            { val: 2, label: "2+ hints" },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.val}
                            type="button"
                            aria-pressed={hintsUsed === opt.val}
                            onClick={() => setHintsUsed(opt.val)}
                            className="cadence-pill text-xs py-1 px-2.5"
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="cadence-btn-primary px-4 py-1.5 text-xs"
                      >
                        {busy ? "Saving..." : "Save"}
                      </button>
                    </div>
                  )}

                  {outcomeMode === "stuck" && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-hairline">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {QUICK_FAILURE_TAGS.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            aria-pressed={selectedTags.includes(tag)}
                            onClick={() =>
                              setSelectedTags((prev) =>
                                prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
                              )
                            }
                            className="cadence-pill text-xs py-1 px-2.5"
                          >
                            {formatFailureTag(tag, true)}
                          </button>
                        ))}
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="cadence-btn-primary px-4 py-1.5 text-xs"
                      >
                        {busy ? "Saving..." : "Save"}
                      </button>
                    </div>
                  )}
                </form>

                {developerMode && (
                  <div className="px-5 py-2.5 border-t border-hairline text-[11px] font-mono-tabular text-muted flex flex-wrap gap-3">
                    <span>id={selectedItemId}</span>
                    <span>
                      elo=
                      {activeCatalogItem?.difficulty_elo ?? activePlanItem?.difficulty_elo ?? 1400}
                    </span>
                    <span>
                      skills=
                      {(activeCatalogItem?.subskills ?? activePlanItem?.subskills ?? []).join(",")}
                    </span>
                  </div>
                )}
              </div>
            )
          ) : (
            <div className="cadence-card py-12 text-center text-sm text-muted">
              Select a problem from your queue.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default function TodayPage() {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <TodayWorkspace />
    </Suspense>
  );
}
