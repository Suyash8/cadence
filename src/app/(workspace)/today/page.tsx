"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { apiFetch, makeClientEventId } from "../../_components/api-client";
import { AppShell, type AuthMeResponse } from "../../_components/AppShell";
import { CodeEditor, type EditorLanguage } from "../../_components/CodeEditor";
import { PhaseTimer, type TimerSessionDto } from "../../_components/PhaseTimer";

interface PlanItemDto {
  item_id: string;
  subskills: string[];
  block: "recall" | "core" | "verify_remedial" | "timed_stretch";
  badge: "CORE" | "REMEDIAL" | "VERIFY-PROBE" | "FAST-TRACK" | "CARRIED-OVER" | "FSRS-DUE";
  expected_minutes: number;
  difficulty_elo: number;
  priority_value: number;
  mandatory: boolean;
  completed: boolean;
  is_hard_prereq: boolean;
}

interface PlanDayDto {
  local_date: string;
  day_number: number;
  phase: "sprint" | "maintenance";
  planned_minutes: number;
  completed_minutes: number;
  throttle_percent: number;
  is_recovery_day: boolean;
  blocks: Record<"recall" | "core" | "verify_remedial" | "timed_stretch", number>;
  items: PlanItemDto[];
  closed: boolean;
  slipped: boolean;
  pull_forward_count: number;
}

interface PlanTodayResponse {
  localDate: string;
  plan: PlanDayDto | null;
  carryOver: PlanItemDto[];
  probeQueue: Array<{ id: string; target_subskill_id: string; reason: string }>;
  bridgeRequests: Array<{ prompt_id: string; trigger: string; scope: string }>;
}

interface CatalogItemDto {
  id: string;
  domain: "dsa" | "sql" | "core_cs";
  subskills: string[];
  archetype: string;
  difficulty_elo: number;
  par_minutes?: number;
  title: string;
  url: string | null;
  verified_at: string | null;
}

interface SyncedItemDto {
  submissionId: string;
  slug: string;
  itemId: string;
  title: string;
  subskills: string[];
  tier: "T1" | "T2" | "T3" | "T4";
}

const FAILURE_TAGS = [
  "wrong_pattern",
  "implementation_bug",
  "off_by_one",
  "pointer_null",
  "edge_case_overflow",
  "tle_complexity",
  "sql_join_logic",
  "concept_gap",
  "careless_read",
  "timeout",
] as const;

const BLOCK_ORDER: ReadonlyArray<{
  key: "recall" | "core" | "verify_remedial" | "timed_stretch";
  title: string;
}> = [
  { key: "recall", title: "Recall Block (FSRS Due)" },
  { key: "core", title: "Core Block" },
  { key: "verify_remedial", title: "Verify & Remedial Block" },
  { key: "timed_stretch", title: "Timed Stretch Block" },
];

function TodayContent({ me }: { me: AuthMeResponse }) {
  const [planData, setPlanData] = useState<PlanTodayResponse | null>(null);
  const [catalogMap, setCatalogMap] = useState<Map<string, CatalogItemDto>>(new Map());
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [scratchpads, setScratchpads] = useState<Record<string, string>>({});
  const scratchpad = selectedItemId ? (scratchpads[selectedItemId] ?? "") : "";

  // Server-backed timer state
  const [timerSession, setTimerSession] = useState<TimerSessionDto | null>(null);
  const [timerMs, setTimerMs] = useState(0);

  // Attempt form state
  const [solved, setSolved] = useState(true);
  const [hintsUsed, setHintsUsed] = useState<0 | 1 | 2 | 3>(0);
  const [tier, setTier] = useState<"T1" | "T2" | "T3">("T3");
  const [confidence, setConfidence] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [patternCorrect, setPatternCorrect] = useState<boolean>(true);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);

  // LeetCode sync state
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [newlySynced, setNewlySynced] = useState<SyncedItemDto[]>([]);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadWorkspace = useCallback(async () => {
    const [planRes, catRes] = await Promise.all([
      apiFetch<PlanTodayResponse>("/api/plan/today"),
      apiFetch<{ items: CatalogItemDto[] }>("/api/catalog"),
    ]);

    if (catRes.ok && catRes.data) {
      const m = new Map<string, CatalogItemDto>();
      for (const it of catRes.data.items) {
        m.set(it.id, it);
      }
      setCatalogMap(m);
    }

    if (planRes.ok && planRes.data) {
      setPlanData(planRes.data);
      const firstUnfinished =
        planRes.data.plan?.items.find((i) => !i.completed)?.item_id ??
        planRes.data.plan?.items[0]?.item_id ??
        null;
      setSelectedItemId((prev) => prev ?? firstUnfinished);
    } else {
      setError(planRes.error ?? "Failed to load today plan.");
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const activeCatalogItem = selectedItemId ? catalogMap.get(selectedItemId) : undefined;
  const activePlanItem = useMemo(
    () => planData?.plan?.items.find((i) => i.item_id === selectedItemId) ?? null,
    [planData, selectedItemId],
  );

  const editorLang: EditorLanguage =
    activeCatalogItem?.domain === "sql" ? "sql" : me.profile.target_language;

  async function handleLogAttempt(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!selectedItemId) return;
    setBusy(true);
    setError(null);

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

    const res = await apiFetch("/api/attempts", {
      method: "POST",
      body: {
        clientEventId: makeClientEventId("att"),
        itemId: selectedItemId,
        tier,
        solved,
        hintsUsed,
        timed: Boolean(activeTimerId),
        ...(activeTimerId ? { timerSessionId: activeTimerId } : {}),
        ...(timerMs > 0 ? { elapsedMinutes: Math.max(0.5, timerMs / 60_000) } : {}),
        confidence,
        patternCorrect: solved ? true : patternCorrect,
        failureTags: solved ? [] : selectedTags,
        isProbeAttempt: activePlanItem?.badge === "VERIFY-PROBE",
      },
    });

    setBusy(false);
    if (!res.ok) {
      setError(res.error ?? "Failed to log attempt.");
      return;
    }

    setStatusNotice(
      `Logged ${solved ? "SOLVED" : "FAILED"} attempt for ${selectedItemId} (${tier}).`,
    );
    setSelectedTags([]);
    await loadWorkspace();
  }

  async function handleSyncLeetCode(): Promise<void> {
    setBusy(true);
    setSyncNotice(null);
    const res = await apiFetch<{
      synced: boolean;
      unavailable: boolean;
      reason?: string;
      newlySynced: SyncedItemDto[];
      skippedDuplicates: number;
    }>("/api/leetcode/sync", { method: "POST", body: {} });
    setBusy(false);

    if (!res.ok || !res.data) {
      setSyncNotice(res.error ?? "Sync failed.");
      return;
    }
    if (res.data.unavailable) {
      setSyncNotice(`SYNC UNAVAILABLE: ${res.data.reason ?? "upstream error"}`);
      return;
    }
    setNewlySynced(res.data.newlySynced);
    setSyncNotice(
      res.data.reason
        ? res.data.reason
        : `Synced ${res.data.newlySynced.length} new AC item(s), ${res.data.skippedDuplicates} duplicate(s) skipped.`,
    );
    await loadWorkspace();
  }

  async function handleTagSyncedFailure(item: SyncedItemDto, tag: string): Promise<void> {
    const res = await apiFetch("/api/attempts", {
      method: "POST",
      body: {
        clientEventId: makeClientEventId("lc-tag"),
        itemId: item.itemId,
        tier: item.tier,
        solved: false,
        hintsUsed: 1,
        timed: item.tier === "T2",
        failureTags: [tag],
        tacticArm: "post_sync_inline_tag",
      },
    });
    if (res.ok) {
      setStatusNotice(`Tagged ${item.slug} with failure tag "${tag}".`);
      await loadWorkspace();
    }
  }

  async function handlePullForward(): Promise<void> {
    setBusy(true);
    const res = await apiFetch<{ alreadyPulled: boolean; pulledItems: PlanItemDto[] }>(
      "/api/plan/pull-forward",
      { method: "POST", body: {} },
    );
    setBusy(false);
    if (!res.ok || !res.data) {
      setError(res.error ?? "Pull forward failed.");
      return;
    }
    setStatusNotice(
      res.data.pulledItems.length > 0
        ? `Fast-track pulled ${res.data.pulledItems.length} item(s).`
        : "Fast-track threshold (3 consecutive clean solves <= 0.70x par) not reached yet.",
    );
    await loadWorkspace();
  }

  async function handleCloseDay(): Promise<void> {
    setBusy(true);
    const res = await apiFetch<{
      alreadyClosed: boolean;
      localDate: string;
      closedPlan: PlanDayDto | null;
    }>("/api/plan/close-day", { method: "POST", body: {} });
    setBusy(false);
    if (!res.ok || !res.data) {
      setError(res.error ?? "Close Day failed.");
      return;
    }
    setStatusNotice(
      res.data.closedPlan?.slipped
        ? `Closed ${res.data.localDate}: SLIPPED (unfinished mandatory items carried forward).`
        : `Closed ${res.data.localDate}: COMPLETE.`,
    );
    await loadWorkspace();
  }

  async function handleFlagItem(itemId: string): Promise<void> {
    const res = await apiFetch("/api/content/flag", {
      method: "POST",
      body: { itemId, reason: "Flagged from Today workspace for content review" },
    });
    if (res.ok) {
      setStatusNotice(`Flagged ${itemId}; excluded from future recommendation draws.`);
      await loadWorkspace();
    }
  }

  function toggleTag(tag: string): void {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  }

  const plan = planData?.plan ?? null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold m-0">Today</h1>
          <p
            className="text-xs font-mono-tabular m-0 mt-0.5"
            style={{ color: "var(--text-muted)" }}
          >
            {planData?.localDate ?? "..."} ·{" "}
            {plan
              ? `Day ${plan.day_number} (${plan.phase.toUpperCase()}) · ${plan.completed_minutes}/${plan.planned_minutes}m · throttle -${plan.throttle_percent}%`
              : "No daily plan synthesized yet"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleSyncLeetCode}
            className="px-3 py-1.5 text-xs font-medium rounded border cursor-pointer"
            style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-surface)" }}
          >
            Sync LeetCode
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handlePullForward}
            className="px-3 py-1.5 text-xs font-medium rounded border cursor-pointer"
            style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-surface)" }}
          >
            Pull Forward
          </button>
          <button
            type="button"
            disabled={busy || Boolean(plan?.closed)}
            onClick={handleCloseDay}
            className="px-3 py-1.5 text-xs font-semibold rounded cursor-pointer"
            style={{ backgroundColor: "var(--brand-fill)", color: "var(--brand-fill-ink)" }}
          >
            {plan?.closed ? "Day Closed" : "Close Day"}
          </button>
        </div>
      </div>

      {planData && (planData.probeQueue.length > 0 || planData.bridgeRequests.length > 0) && (
        <div
          className="cadence-card p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{ borderColor: "var(--status-provisional)" }}
        >
          <div>
            <span className="font-semibold" style={{ color: "var(--status-provisional)" }}>
              ENGINE ALERT:
            </span>{" "}
            {planData.probeQueue.length} verification probe(s) queued ·{" "}
            {planData.bridgeRequests.length} open Prompt-Bridge request(s).
          </div>
          <Link
            href="/bridge"
            className="underline font-medium"
            style={{ color: "var(--accent-text)" }}
          >
            Open Content & Prompt-Bridge Hub
          </Link>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="cadence-card p-3 text-xs"
          style={{ color: "var(--status-weak)" }}
        >
          {error}
        </div>
      )}

      {statusNotice && (
        <div
          role="status"
          aria-live="polite"
          className="cadence-card p-3 text-xs font-mono-tabular"
        >
          {statusNotice}
        </div>
      )}

      {syncNotice && (
        <div className="cadence-card p-3 text-xs space-y-2" aria-live="polite">
          <div className="font-mono-tabular">{syncNotice}</div>
          {newlySynced.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-medium">1-Click Inline Failure Tagger:</div>
              {newlySynced.map((s) => (
                <div key={s.submissionId} className="flex flex-wrap items-center gap-2">
                  <span className="font-mono-tabular">
                    {s.title} ({s.tier})
                  </span>
                  {(["wrong_pattern", "implementation_bug", "tle_complexity"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => handleTagSyncedFailure(s, t)}
                      className="px-2 py-0.5 text-xs rounded border cursor-pointer"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      +{t}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-5 space-y-3" aria-label="Today scheduled blocks">
          {!plan ? (
            <div className="cadence-card p-4 text-sm space-y-2">
              <p className="m-0">No active plan found for today.</p>
              <Link
                href="/onboarding"
                className="text-xs underline"
                style={{ color: "var(--accent-text)" }}
              >
                Run diagnostic synthesis
              </Link>
            </div>
          ) : (
            BLOCK_ORDER.map(({ key, title }) => {
              const items = plan.items.filter((i) => i.block === key);
              const budget = plan.blocks[key] ?? 0;
              return (
                <div key={key} className="cadence-card p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <h2 className="text-xs font-semibold uppercase tracking-wide m-0">{title}</h2>
                    <span className="font-mono-tabular" style={{ color: "var(--text-muted)" }}>
                      budget {budget}m
                    </span>
                  </div>

                  {items.length === 0 ? (
                    <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
                      No items assigned in this block.
                    </p>
                  ) : (
                    <ul className="space-y-1.5 list-none m-0 p-0">
                      {items.map((item) => {
                        const meta = catalogMap.get(item.item_id);
                        const isSelected = selectedItemId === item.item_id;
                        return (
                          <li key={item.item_id}>
                            <button
                              type="button"
                              onClick={() => setSelectedItemId(item.item_id)}
                              className="w-full text-left p-2 rounded border cursor-pointer space-y-1"
                              style={{
                                borderColor: isSelected
                                  ? "var(--accent-text)"
                                  : "var(--border-subtle)",
                                backgroundColor: isSelected
                                  ? "var(--bg-canvas)"
                                  : "var(--bg-surface)",
                              }}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-medium truncate">
                                  {meta?.title ?? item.item_id}
                                </span>
                                <span
                                  className="text-xs font-mono-tabular shrink-0"
                                  style={{
                                    color: item.completed
                                      ? "var(--status-confirmed)"
                                      : "var(--text-muted)",
                                  }}
                                >
                                  {item.completed ? "DONE" : `${item.expected_minutes}m`}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono-tabular">
                                <span
                                  className="px-1.5 py-0.5 rounded border"
                                  style={{ borderColor: "var(--border-subtle)" }}
                                >
                                  {item.badge}
                                </span>
                                <span style={{ color: "var(--text-muted)" }}>
                                  Elo {item.difficulty_elo}
                                </span>
                                {meta?.url && meta.verified_at === null && (
                                  <span style={{ color: "var(--status-provisional)" }}>
                                    UNVERIFIED LINK
                                  </span>
                                )}
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })
          )}
        </section>

        <section className="lg:col-span-7 space-y-4" aria-label="Active workspace">
          {selectedItemId ? (
            <>
              <div className="cadence-card p-4 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold m-0">
                      {activeCatalogItem?.title ?? selectedItemId}
                    </h2>
                    <div
                      className="text-xs font-mono-tabular mt-1"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {selectedItemId} ·{" "}
                      {(activeCatalogItem?.subskills ?? activePlanItem?.subskills ?? []).join(", ")}{" "}
                      · Elo{" "}
                      {activeCatalogItem?.difficulty_elo ?? activePlanItem?.difficulty_elo ?? 1400}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {activeCatalogItem?.url && (
                      <a
                        href={activeCatalogItem.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 text-xs rounded border no-underline"
                        style={{ borderColor: "var(--border-subtle)", color: "var(--accent-text)" }}
                      >
                        Open Problem {activeCatalogItem.verified_at === null ? "(unverified)" : ""}
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => handleFlagItem(selectedItemId)}
                      className="px-2.5 py-1 text-xs rounded border cursor-pointer"
                      style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}
                    >
                      Flag item
                    </button>
                  </div>
                </div>
              </div>

              <PhaseTimer
                key={selectedItemId}
                itemId={selectedItemId}
                onSessionUpdate={(sess, totalMs) => {
                  setTimerSession(sess);
                  setTimerMs(totalMs);
                }}
              />

              <CodeEditor
                value={scratchpad}
                language={editorLang}
                onChange={(nextVal) =>
                  setScratchpads((prev) => ({ ...prev, [selectedItemId]: nextVal }))
                }
                ariaLabel="Problem scratchpad editor"
              />

              <form onSubmit={handleLogAttempt} className="cadence-card p-4 space-y-3">
                <h3 className="text-sm font-semibold m-0">Log Attempt Telemetry</h3>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <label htmlFor="att-outcome" className="block mb-1 font-medium">
                      Outcome
                    </label>
                    <select
                      id="att-outcome"
                      value={solved ? "solved" : "failed"}
                      onChange={(e) => setSolved(e.target.value === "solved")}
                      className="w-full px-2 py-1.5 rounded border"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-ink)",
                      }}
                    >
                      <option value="solved">Solved</option>
                      <option value="failed">Failed / Abandoned</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="att-hints" className="block mb-1 font-medium">
                      Hints Used
                    </label>
                    <select
                      id="att-hints"
                      value={hintsUsed}
                      onChange={(e) => setHintsUsed(Number(e.target.value) as 0 | 1 | 2 | 3)}
                      className="w-full px-2 py-1.5 rounded border font-mono-tabular"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-ink)",
                      }}
                    >
                      <option value={0}>0 (clean)</option>
                      <option value={1}>1</option>
                      <option value={2}>2</option>
                      <option value={3}>3+</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="att-tier" className="block mb-1 font-medium">
                      Evidence Tier
                    </label>
                    <select
                      id="att-tier"
                      value={tier}
                      onChange={(e) => setTier(e.target.value as "T1" | "T2" | "T3")}
                      className="w-full px-2 py-1.5 rounded border font-mono-tabular"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-ink)",
                      }}
                    >
                      <option value="T1">T1 (sandbox timed)</option>
                      <option value="T2">T2 (sync + timer)</option>
                      <option value="T3">T3 (manual/self)</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="att-conf" className="block mb-1 font-medium">
                      Confidence (1–5)
                    </label>
                    <select
                      id="att-conf"
                      value={confidence}
                      onChange={(e) => setConfidence(Number(e.target.value) as 1 | 2 | 3 | 4 | 5)}
                      className="w-full px-2 py-1.5 rounded border font-mono-tabular"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-ink)",
                      }}
                    >
                      {[1, 2, 3, 4, 5].map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {!solved && (
                  <div
                    className="space-y-2 border-t pt-2.5"
                    style={{ borderColor: "var(--border-subtle)" }}
                  >
                    <label className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={patternCorrect}
                        onChange={(e) => setPatternCorrect(e.target.checked)}
                      />
                      Pattern identified correctly (implementation/complexity failure)
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {FAILURE_TAGS.map((tag) => {
                        const active = selectedTags.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => toggleTag(tag)}
                            aria-pressed={active}
                            className="px-2 py-0.5 text-xs rounded border font-mono-tabular cursor-pointer"
                            style={{
                              borderColor: active ? "var(--accent-text)" : "var(--border-subtle)",
                              backgroundColor: active ? "var(--bg-canvas)" : "var(--bg-surface)",
                            }}
                          >
                            {tag}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-1.5 text-xs font-semibold rounded cursor-pointer"
                  style={{ backgroundColor: "var(--brand-fill)", color: "var(--brand-fill-ink)" }}
                >
                  {busy ? "Recording..." : "Submit Attempt"}
                </button>
              </form>
            </>
          ) : (
            <div className="cadence-card p-6 text-sm" style={{ color: "var(--text-muted)" }}>
              Select any scheduled item on the left to open the phase timer, editor, and attempt
              logger.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default function TodayPage() {
  return <AppShell>{(me) => <TodayContent me={me} />}</AppShell>;
}
