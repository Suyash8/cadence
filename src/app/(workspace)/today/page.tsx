"use client";

import {
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Code2,
  ExternalLink,
  FastForward,
  Flag,
  Flame,
  Info,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { apiFetch, makeClientEventId } from "../../_components/api-client";
import { CodeEditor, type EditorLanguage } from "../../_components/CodeEditor";
import { PhaseTimer, type TimerSessionDto } from "../../_components/PhaseTimer";
import { WorkspaceSkeleton } from "../../_components/Skeleton";
import { useToast } from "../../_components/ToastProvider";
import {
  FAILURE_TAG_ORDER,
  explainPlanItemReason,
  formatBadgeLabel,
  formatBlockTitle,
  formatFailureTag,
  formatNextReview,
  formatVerificationState,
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

const BLOCK_ORDER: ReadonlyArray<{
  key: "recall" | "core" | "verify_remedial" | "timed_stretch";
}> = [{ key: "recall" }, { key: "core" }, { key: "verify_remedial" }, { key: "timed_stretch" }];

const QUICK_FAILURE_TAGS = FAILURE_TAG_ORDER.slice(0, 7);

function TodayWorkspace() {
  const searchParams = useSearchParams();
  const requestedItemId = searchParams.get("item");
  const {
    me,
    authLoading,
    catalogItemMap,
    skillNameMap,
    planToday,
    planLoading,
    refreshPlan,
    optimisticCompletePlanItem,
    optimisticFlagItem,
  } = useWorkspace();
  const { pushToast } = useToast();

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [scratchpads, setScratchpads] = useState<Record<string, string>>({});
  const [showScratchpad, setShowScratchpad] = useState(false);
  const [showInspector, setShowInspector] = useState(false);

  // Server-backed timer state
  const [timerSession, setTimerSession] = useState<TimerSessionDto | null>(null);
  const [timerMs, setTimerMs] = useState(0);

  // 2-second segmented pill logger state
  const [solved, setSolved] = useState(true);
  const [hintsUsed, setHintsUsed] = useState<0 | 1 | 2 | 3>(0);
  const [confidence, setConfidence] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  // Focus-return LeetCode auto-sync state
  const [matchedExternalAc, setMatchedExternalAc] = useState<SyncedItemDto | null>(null);
  const [recentSynced, setRecentSynced] = useState<SyncedItemDto[]>([]);
  const openedExternalRef = useRef<{ itemId: string; title: string; openedAt: number } | null>(
    null,
  );
  const lastAutoSyncRef = useRef(0);

  // Select initial item or honor ?item=... from Cmd+K
  useEffect(() => {
    if (requestedItemId) {
      setSelectedItemId(requestedItemId);
      return;
    }
    const items = planToday?.plan?.items ?? [];
    if (items.length === 0) return;
    setSelectedItemId((prev) => {
      if (prev) return prev;
      return items.find((i) => !i.completed)?.item_id ?? items[0]?.item_id ?? null;
    });
  }, [requestedItemId, planToday]);

  const plan = planToday?.plan ?? null;
  const activeCatalogItem = selectedItemId ? catalogItemMap.get(selectedItemId) : undefined;
  const activePlanItem = useMemo(
    () => plan?.items.find((i) => i.item_id === selectedItemId) ?? null,
    [plan, selectedItemId],
  );

  const editorLang: EditorLanguage =
    activeCatalogItem?.domain === "sql" ? "sql" : (me?.profile.target_language ?? "python");
  const scratchpad = selectedItemId ? (scratchpads[selectedItemId] ?? "") : "";

  const selectNextUnfinished = useCallback(
    (justCompletedId?: string) => {
      const items = plan?.items ?? [];
      const next = items.find((it) => !it.completed && it.item_id !== justCompletedId);
      if (next) {
        setSelectedItemId(next.item_id);
        setSolved(true);
        setHintsUsed(0);
        setSelectedTags([]);
        setMatchedExternalAc(null);
      }
    },
    [plan],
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
      }>("/api/leetcode/sync", {
        method: "POST",
        body: { username },
      });

      if (!res.ok || !res.data || res.data.unavailable) {
        if (!silent) {
          pushToast({
            title: "LeetCode sync unavailable",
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
          pushToast({
            title: `Detected solve: ${match.title}`,
            description: "Click Log Attempt below to credit your progress and update mastery.",
            tone: "success",
          });
        } else if (!silent) {
          pushToast({
            title: `Synced ${synced.length} new submission(s)`,
            description: "Your recent LeetCode solves have been added.",
            tone: "success",
          });
        }
        void refreshPlan();
      } else if (!silent) {
        pushToast({
          title: "Already up to date",
          description: "No new LeetCode submissions since your last sync.",
          tone: "info",
        });
      }
    },
    [me?.profile.leetcode_username, pushToast, refreshPlan, selectedItemId],
  );

  // Focus-return auto-sync after opening an external LeetCode problem
  useEffect(() => {
    function handleReturn() {
      if (document.visibilityState !== "visible") return;
      if (!openedExternalRef.current) return;
      if (!me?.profile.leetcode_username) return;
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

  async function handleLogAttempt(
    e?: FormEvent<HTMLFormElement>,
    overrideTier?: "T2" | "T3",
    overrideSolved?: boolean,
  ): Promise<void> {
    e?.preventDefault();
    if (!selectedItemId) return;
    const isSolved = overrideSolved ?? solved;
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

    if (isSolved) {
      optimisticCompletePlanItem(selectedItemId);
    }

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
        confidence,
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
    let title = isSolved ? "Nice work — attempt logged" : "Logged for review";
    let description: string | undefined;

    if (primaryDelta) {
      const eloDiff = primaryDelta.eloAfter - primaryDelta.eloBefore;
      const sign = eloDiff >= 0 ? "+" : "";
      badges.push(`Elo ${sign}${eloDiff} (${primaryDelta.eloBefore} → ${primaryDelta.eloAfter})`);
      const mBefore = Math.round(primaryDelta.masteryBefore * 100);
      const mAfter = Math.round(primaryDelta.masteryAfter * 100);
      const skillTitle = skillNameMap.get(primaryDelta.subskillId) ?? "Skill";
      badges.push(`${skillTitle} ${mBefore}% → ${mAfter}%`);
      if (primaryDelta.newlyConfirmed) {
        title = `Skill Mastered: ${skillTitle}`;
      }
    }

    const nextRevLabel = formatNextReview(fb?.nextReviewDays ?? null);
    if (nextRevLabel) {
      badges.push(nextRevLabel);
    }

    if (!isSolved && selectedTags.length > 0) {
      description = `Tagged: ${selectedTags.map((t) => formatFailureTag(t, true)).join(", ")}. We'll schedule a targeted follow-up.`;
    }

    const hasNext = Boolean(
      plan?.items.find((it) => !it.completed && it.item_id !== selectedItemId),
    );

    pushToast({
      title,
      ...(description ? { description } : {}),
      tone: isSolved ? "reward" : "info",
      badges,
      ...(isSolved && hasNext
        ? {
            action: {
              label: "Next Problem",
              onClick: () => selectNextUnfinished(selectedItemId),
            },
          }
        : {}),
    });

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
      pushToast({
        title: `Tagged ${item.title}`,
        description: `Saved "${formatFailureTag(tag)}" to sharpen your next recommendations.`,
        tone: "success",
      });
      setRecentSynced((prev) => prev.filter((s) => s.submissionId !== item.submissionId));
      void refreshPlan();
    } else {
      pushToast({ title: res.error ?? "Could not tag item", tone: "error" });
    }
  }

  async function handleFlagItem(itemId: string): Promise<void> {
    optimisticFlagItem(itemId);
    const res = await apiFetch("/api/content/flag", {
      method: "POST",
      body: { itemId, reason: "Flagged from Today workspace" },
    });
    if (res.ok) {
      pushToast({
        title: "Problem removed from your queue",
        description: "We won't recommend this item again.",
        tone: "info",
      });
      void refreshPlan();
    } else {
      pushToast({ title: res.error ?? "Could not flag item", tone: "error" });
    }
  }

  async function handlePullForward(): Promise<void> {
    setBusy(true);
    const res = await apiFetch<{ pulledItems: unknown[]; alreadyApplied: boolean }>(
      "/api/plan/pull-forward",
      {
        method: "POST",
        body: { clientEventId: makeClientEventId("pull") },
      },
    );
    setBusy(false);
    if (!res.ok || !res.data) {
      pushToast({ title: res.error ?? "Could not pull forward items", tone: "error" });
      return;
    }
    pushToast({
      title: res.data.alreadyApplied
        ? "Extra practice already added today"
        : `Added ${res.data.pulledItems.length} fresh problem(s)`,
      tone: res.data.alreadyApplied ? "info" : "success",
    });
    void refreshPlan();
  }

  async function handleCloseDay(): Promise<void> {
    setBusy(true);
    const res = await apiFetch<{ alreadyClosed: boolean }>("/api/plan/close-day", {
      method: "POST",
      body: { clientEventId: makeClientEventId("close") },
    });
    setBusy(false);
    if (!res.ok || !res.data) {
      pushToast({ title: res.error ?? "Could not wrap up today", tone: "error" });
      return;
    }
    pushToast({
      title: res.data.alreadyClosed
        ? "Today is already wrapped up"
        : "Great session — tomorrow's plan is ready",
      tone: "success",
    });
    void refreshPlan();
  }

  function toggleTag(tag: string): void {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  }

  if (authLoading || (!planToday && planLoading)) {
    return <WorkspaceSkeleton />;
  }

  const allItems = plan?.items ?? [];
  const completedItemsCount = allItems.filter((i) => i.completed).length;
  const remainingMinutes = allItems
    .filter((i) => !i.completed)
    .reduce((sum, i) => sum + i.expected_minutes, 0);
  const progressPct =
    allItems.length > 0 ? Math.round((completedItemsCount / allItems.length) * 100) : 0;
  const summary = planToday?.summary;
  const activePrimarySubskillId =
    activeCatalogItem?.subskills[0] ?? activePlanItem?.subskills[0] ?? "";
  const activePrimarySkillName =
    skillNameMap.get(activePrimarySubskillId) ?? "your target interview track";
  const activeRecentFailure = activePrimarySubskillId
    ? planToday?.recentFailuresBySkill?.[activePrimarySubskillId]
    : undefined;

  const isExternalProblem = Boolean(activeCatalogItem?.url);
  const coachingNote = explainPlanItemReason({
    badge: activePlanItem?.badge ?? "CORE",
    skillName: activePrimarySkillName,
    recentFailureTag: activeRecentFailure?.tag ?? null,
    recentFailureDays: activeRecentFailure?.daysAgo ?? null,
  });

  return (
    <div className="space-y-6">
      {/* Daily Readiness Hero */}
      <section className="cadence-card p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight m-0">
                Day {summary?.dayNumber ?? plan?.day_number ?? 1} of{" "}
                {summary?.sprintDays ?? me?.profile.sprint_days ?? 15}
              </h1>
              {summary && summary.streakDays > 0 && (
                <span
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold"
                  style={{
                    backgroundColor: "var(--provisional-soft)",
                    color: "var(--status-provisional)",
                  }}
                >
                  <Flame size={13} strokeWidth={2} />
                  {summary.streakDays} day streak
                </span>
              )}
              {plan?.is_recovery_day && (
                <span
                  className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium"
                  style={{
                    backgroundColor: "var(--confirmed-soft)",
                    color: "var(--status-confirmed)",
                  }}
                >
                  Light Recovery Day
                </span>
              )}
            </div>
            <p className="text-sm m-0" style={{ color: "var(--text-muted)" }}>
              {summary
                ? `${summary.overallMasteryPct}% overall mastery · ${summary.confirmedCount} of ${summary.totalSkills} skills mastered`
                : "Your personalized daily coaching queue."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void runLeetCodeSync(false)}
              className="cadence-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
            >
              <RefreshCw size={13} strokeWidth={1.75} />
              Sync LeetCode
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePullForward()}
              className="cadence-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
            >
              <FastForward size={13} strokeWidth={1.75} />
              Add Extra
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCloseDay()}
              className="cadence-btn-primary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
            >
              <CalendarCheck size={13} strokeWidth={1.75} />
              Wrap Up Day
            </button>
          </div>
        </div>

        {/* Today's Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium">
              {completedItemsCount} of {allItems.length} completed
            </span>
            <span className="font-mono-tabular" style={{ color: "var(--text-muted)" }}>
              {remainingMinutes > 0 ? `~${remainingMinutes} min left` : "All done for today"}
            </span>
          </div>
          <div className="cadence-progress-track">
            <div
              className="cadence-progress-fill"
              style={{
                width: `${progressPct}%`,
                backgroundColor:
                  progressPct >= 100 ? "var(--status-confirmed)" : "var(--brand-fill)",
              }}
            />
          </div>
        </div>
      </section>

      {/* Coaching Alert (only if probes or AI bridge requests are waiting) */}
      {planToday && planToday.bridgeRequests.length > 0 && (
        <div
          className="cadence-card px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm"
          style={{ backgroundColor: "var(--brand-soft)", borderColor: "var(--brand-fill)" }}
        >
          <span className="inline-flex items-center gap-2">
            <Sparkles size={15} strokeWidth={1.75} style={{ color: "var(--accent-text)" }} />
            <span>
              Want fresh practice problems tailored to your weak spots? Your AI Bridge has{" "}
              <strong>{planToday.bridgeRequests.length}</strong> suggestion(s) ready.
            </span>
          </span>
          <Link
            href="/bridge"
            className="text-xs font-semibold inline-flex items-center gap-1 no-underline"
            style={{ color: "var(--accent-text)" }}
          >
            Open AI Bridge
            <ArrowRight size={13} strokeWidth={1.75} />
          </Link>
        </div>
      )}

      {/* Focus-return detected LeetCode AC prompt */}
      {matchedExternalAc && (
        <div
          className="cadence-card px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
          style={{
            backgroundColor: "var(--confirmed-soft)",
            borderColor: "var(--status-confirmed)",
          }}
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <CheckCircle2 size={16} strokeWidth={2} style={{ color: "var(--status-confirmed)" }} />
            Saw you solved <strong>{matchedExternalAc.title}</strong> on LeetCode — log it now?
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleLogAttempt(undefined, timerSession ? "T2" : "T3", true)}
            className="cadence-btn-primary px-3 py-1.5 text-xs"
          >
            Log Verified Solve
          </button>
        </div>
      )}

      {/* Recent Synced Quick-Tagger */}
      {recentSynced.length > 0 && (
        <div className="cadence-card p-3.5 text-xs space-y-2">
          <div className="font-semibold">
            Recent LeetCode Solves — flag anything that felt shaky:
          </div>
          {recentSynced.map((s) => (
            <div key={s.submissionId} className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{s.title}</span>
              {(["wrong_pattern", "implementation_bug", "tle_complexity"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => void handleTagSyncedFailure(s, t)}
                  className="cadence-pill text-xs py-1 px-2.5"
                >
                  {formatFailureTag(t, true)}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Queue */}
        <section className="lg:col-span-5 space-y-3" aria-label="Today's queue">
          {!plan || allItems.length === 0 ? (
            <div className="cadence-card p-6 text-center space-y-3">
              <CheckCircle2
                size={28}
                strokeWidth={1.5}
                className="mx-auto"
                style={{ color: "var(--text-muted)" }}
              />
              <div className="text-sm font-semibold">No problems queued for today</div>
              <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
                Pull forward extra practice or take a quick diagnostic to personalize your plan.
              </p>
              <div className="flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void handlePullForward()}
                  className="cadence-btn-primary px-3.5 py-2 text-xs"
                >
                  Add Extra Practice
                </button>
                <Link
                  href="/onboarding"
                  className="cadence-btn-secondary px-3.5 py-2 text-xs no-underline inline-flex items-center"
                >
                  Diagnostic
                </Link>
              </div>
            </div>
          ) : (
            BLOCK_ORDER.map(({ key }) => {
              const items = plan.items.filter((i) => i.block === key);
              if (items.length === 0) return null;
              return (
                <div key={key} className="space-y-2">
                  <div className="flex items-center justify-between px-1">
                    <h2
                      className="text-xs font-semibold uppercase tracking-wider m-0"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {formatBlockTitle(key)}
                    </h2>
                    {showInspector && (
                      <span
                        className="text-[11px] font-mono-tabular"
                        style={{ color: "var(--text-muted)" }}
                      >
                        budget {plan.blocks[key] ?? 0}m
                      </span>
                    )}
                  </div>

                  <div className="space-y-2">
                    {items.map((item) => {
                      const meta = catalogItemMap.get(item.item_id);
                      const isSelected = selectedItemId === item.item_id;
                      const skillId = meta?.subskills[0] ?? item.subskills[0] ?? "";
                      const skillName = skillNameMap.get(skillId) ?? "General";
                      const failCtx = planToday?.recentFailuresBySkill?.[skillId];
                      return (
                        <button
                          key={item.item_id}
                          type="button"
                          onClick={() => {
                            setSelectedItemId(item.item_id);
                            setSolved(true);
                            setHintsUsed(0);
                            setSelectedTags([]);
                            setMatchedExternalAc(null);
                          }}
                          className="w-full text-left p-3.5 rounded-[10px] border cursor-pointer transition-colors space-y-1.5"
                          style={{
                            borderColor: isSelected ? "var(--brand-fill)" : "var(--border-subtle)",
                            backgroundColor: isSelected ? "var(--brand-soft)" : "var(--bg-surface)",
                            boxShadow: isSelected ? "var(--shadow-sm)" : "none",
                          }}
                        >
                          <div className="flex items-start gap-2.5">
                            {item.completed ? (
                              <CheckCircle2
                                size={17}
                                strokeWidth={2}
                                className="shrink-0 mt-0.5"
                                style={{ color: "var(--status-confirmed)" }}
                              />
                            ) : (
                              <Circle
                                size={17}
                                strokeWidth={1.75}
                                className="shrink-0 mt-0.5"
                                style={{
                                  color: isSelected ? "var(--accent-text)" : "var(--border-strong)",
                                }}
                              />
                            )}
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`text-sm font-semibold truncate ${item.completed ? "line-through opacity-75" : ""}`}
                                >
                                  {meta?.title ?? item.item_id}
                                </span>
                                <span
                                  className="text-xs font-mono-tabular shrink-0"
                                  style={{ color: "var(--text-muted)" }}
                                >
                                  {item.expected_minutes}m
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                <span style={{ color: "var(--text-muted)" }}>{skillName}</span>
                                <span style={{ color: "var(--border-strong)" }}>·</span>
                                <span
                                  className="font-medium"
                                  style={{
                                    color:
                                      item.badge === "VERIFY-PROBE" || item.badge === "REMEDIAL"
                                        ? "var(--status-provisional)"
                                        : "var(--text-muted)",
                                  }}
                                >
                                  {formatBadgeLabel(item.badge)}
                                </span>
                              </div>
                              {isSelected && failCtx && (
                                <p
                                  className="text-xs m-0 pt-0.5"
                                  style={{ color: "var(--accent-text)" }}
                                >
                                  Recent: {formatFailureTag(failCtx.tag, true)}
                                </p>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </section>

        {/* Right Active Coaching Panel */}
        <section className="lg:col-span-7 space-y-4" aria-label="Active coaching panel">
          {selectedItemId ? (
            <>
              {/* Problem Header + "Why this problem?" */}
              <div className="cadence-card p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="text-xs font-medium px-2 py-0.5 rounded-full"
                        style={{
                          backgroundColor: "var(--bg-subtle)",
                          color: "var(--text-ink)",
                        }}
                      >
                        {activePrimarySkillName}
                      </span>
                      {activePlanItem && (
                        <span
                          className="text-xs font-medium px-2 py-0.5 rounded-full"
                          style={{
                            backgroundColor: "var(--brand-soft)",
                            color: "var(--accent-text)",
                          }}
                        >
                          {formatBadgeLabel(activePlanItem.badge)}
                        </span>
                      )}
                      {activeCatalogItem?.url && activeCatalogItem.verified_at === null && (
                        <span
                          title="External link has not been live-checked yet"
                          className="inline-flex items-center gap-1 text-xs"
                          style={{ color: "var(--text-muted)" }}
                        >
                          <ShieldAlert size={13} strokeWidth={1.75} />
                        </span>
                      )}
                    </div>
                    <h2 className="text-xl font-semibold tracking-tight m-0">
                      {activeCatalogItem?.title ?? selectedItemId}
                    </h2>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isExternalProblem && activeCatalogItem?.url && (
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
                        className="cadence-btn-primary px-3.5 py-2 text-xs no-underline inline-flex items-center gap-1.5"
                      >
                        Open on LeetCode
                        <ExternalLink size={13} strokeWidth={1.75} />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleFlagItem(selectedItemId)}
                      title="Remove this problem from my queue"
                      aria-label="Flag and remove problem"
                      className="cadence-btn-secondary p-2 inline-flex items-center"
                    >
                      <Flag size={14} strokeWidth={1.75} />
                    </button>
                  </div>
                </div>

                {/* 1-sentence coaching note */}
                <div
                  className="rounded-lg px-3.5 py-2.5 text-sm flex items-start gap-2"
                  style={{ backgroundColor: "var(--bg-subtle)" }}
                >
                  <Info
                    size={15}
                    strokeWidth={1.75}
                    className="shrink-0 mt-0.5"
                    style={{ color: "var(--accent-text)" }}
                  />
                  <span>{coachingNote}</span>
                </div>

                {activeCatalogItem?.domain === "sql" && (
                  <Link
                    href="/practice?tab=sql"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold no-underline"
                    style={{ color: "var(--accent-text)" }}
                  >
                    Run this in the instant SQL Sandbox
                    <ArrowRight size={13} strokeWidth={1.75} />
                  </Link>
                )}
              </div>

              {/* Phase Timer */}
              <PhaseTimer
                key={selectedItemId}
                itemId={selectedItemId}
                onSessionUpdate={(sess, totalMs) => {
                  setTimerSession(sess);
                  setTimerMs(totalMs);
                }}
              />

              {/* 2-Second Segmented Pill Logger */}
              <form
                onSubmit={(e) => void handleLogAttempt(e)}
                className="cadence-card p-5 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-semibold m-0">How did it go?</h3>
                  <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                    {activeCatalogItem?.par_minutes
                      ? `Target: ${activeCatalogItem.par_minutes}m`
                      : "Takes 2 seconds"}
                  </span>
                </div>

                {/* Outcome pills */}
                <div className="flex flex-wrap gap-2" role="group" aria-label="Attempt outcome">
                  <button
                    type="button"
                    aria-pressed={solved}
                    onClick={() => setSolved(true)}
                    className="cadence-pill cadence-pill-confirmed flex-1 min-w-36 py-2"
                  >
                    <CheckCircle2 size={15} strokeWidth={2} />
                    Solved it
                  </button>
                  <button
                    type="button"
                    aria-pressed={!solved}
                    onClick={() => setSolved(false)}
                    className="cadence-pill cadence-pill-weak flex-1 min-w-36 py-2"
                  >
                    Need more practice
                  </button>
                </div>

                {/* Hints & Confidence */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {solved && (
                    <div className="space-y-2">
                      <span className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                        Hints used
                      </span>
                      <div className="flex gap-1.5" role="group" aria-label="Hints used">
                        {([0, 1, 2, 3] as const).map((h) => (
                          <button
                            key={h}
                            type="button"
                            aria-pressed={hintsUsed === h}
                            onClick={() => setHintsUsed(h)}
                            className="cadence-pill flex-1 py-1.5 px-2 text-xs"
                          >
                            {h === 3 ? "3+" : h}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <span className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                      Confidence (1 = guessed, 5 = solid)
                    </span>
                    <div className="flex gap-1.5" role="group" aria-label="Confidence level">
                      {([1, 2, 3, 4, 5] as const).map((c) => (
                        <button
                          key={c}
                          type="button"
                          aria-pressed={confidence === c}
                          onClick={() => setConfidence(c)}
                          className="cadence-pill flex-1 py-1.5 px-2 text-xs font-mono-tabular"
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Plain-English failure reason chips */}
                {!solved && (
                  <div className="space-y-2">
                    <span className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                      What tripped you up? (optional)
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_FAILURE_TAGS.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          aria-pressed={selectedTags.includes(tag)}
                          onClick={() => toggleTag(tag)}
                          className="cadence-pill text-xs py-1.5 px-3"
                        >
                          {formatFailureTag(tag, true)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={busy}
                    className="cadence-btn-primary px-5 py-2.5 text-sm inline-flex items-center gap-1.5"
                  >
                    {busy ? "Saving..." : solved ? "Save Solve" : "Save & Schedule Follow-Up"}
                    <ArrowRight size={15} strokeWidth={2} />
                  </button>

                  {activePlanItem?.completed && (
                    <button
                      type="button"
                      onClick={() => selectNextUnfinished(selectedItemId)}
                      className="cadence-btn-secondary px-4 py-2 text-xs inline-flex items-center gap-1"
                    >
                      Next Problem
                      <ArrowRight size={13} strokeWidth={1.75} />
                    </button>
                  )}
                </div>
              </form>

              {/* Collapsible Scratchpad */}
              <div className="cadence-card overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowScratchpad((v) => !v)}
                  className="w-full px-4 py-3 flex items-center justify-between bg-transparent border-0 cursor-pointer text-sm font-medium"
                  style={{ color: "var(--text-ink)" }}
                >
                  <span className="inline-flex items-center gap-2">
                    <Code2 size={15} strokeWidth={1.75} style={{ color: "var(--text-muted)" }} />
                    Notes & Scratchpad
                  </span>
                  {showScratchpad ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                {showScratchpad && (
                  <div className="px-4 pb-4 space-y-2">
                    <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
                      Use this scratchpad to sketch your approach before coding on LeetCode.
                    </p>
                    <CodeEditor
                      value={scratchpad}
                      language={editorLang}
                      onChange={(nextVal) =>
                        setScratchpads((prev) => ({ ...prev, [selectedItemId]: nextVal }))
                      }
                      ariaLabel="Problem scratchpad editor"
                      minHeight={180}
                    />
                  </div>
                )}
              </div>

              {/* Optional Engine Inspector (hidden by default) */}
              <div className="px-1">
                <button
                  type="button"
                  onClick={() => setShowInspector((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs bg-transparent border-0 cursor-pointer p-0"
                  style={{ color: "var(--text-muted)" }}
                >
                  <Wrench size={12} strokeWidth={1.75} />
                  {showInspector ? "Hide engine details" : "Show engine details"}
                </button>
                {showInspector && (
                  <div
                    className="mt-2 cadence-card p-3 text-xs font-mono-tabular space-y-1"
                    style={{ color: "var(--text-muted)" }}
                  >
                    <div>Item ID: {selectedItemId}</div>
                    <div>
                      Sub-skills:{" "}
                      {(activeCatalogItem?.subskills ?? activePlanItem?.subskills ?? []).join(", ")}
                    </div>
                    <div>
                      Estimated difficulty: Elo{" "}
                      {activeCatalogItem?.difficulty_elo ?? activePlanItem?.difficulty_elo ?? 1400}
                    </div>
                    {planToday?.summary && (
                      <div>
                        Mastery status:{" "}
                        {formatVerificationState(
                          activePlanItem?.completed ? "PROVISIONAL" : "UNVERIFIED",
                        )}
                      </div>
                    )}
                    <div>
                      Submission source:{" "}
                      {matchedExternalAc && timerSession
                        ? "LeetCode synced + timer"
                        : "Manual self-log"}
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div
              className="cadence-card p-8 text-center text-sm"
              style={{ color: "var(--text-muted)" }}
            >
              Select a problem from your queue to start practicing.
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
