// src/infrastructure/db/today-plan-compact.ts
// Shared projection helper for persisting todayPlanCompact whenever a plan actually mutates.
import { packSkillStates } from "@/infrastructure/codec/packed-skill-state";
import type { ContentCatalogPort, UnitOfWork, UserProfileRecord } from "@/application";
import { loadUserEngineStateTx } from "@/application/state-helpers";
import { MS_PER_DAY, getLocalDateKey, type EngineState } from "@/domain/engine";
import { computeMeasurementSummary } from "@/lib/ux/measurement";
import type { DrizzleDb } from "./client";
import { userEngineStateV3 } from "./schema";

export interface TodayPlanCompactPayload {
  localDate: string;
  plan: ReturnType<typeof Object> | null;
  reason?: string;
  plans: unknown[];
  cards: Record<string, unknown>;
  carryOver: unknown[];
  probeQueue: unknown[];
  bridgeRequests: unknown[];
  summary: {
    sprintDays: number;
    dayNumber: number;
    /** Last local date whose plan still had phase "sprint"; null while the sprint is running. */
    sprintEndDate: string | null;
    /** Daily minutes the plan uses once the sprint is over, so copy can name the new target. */
    maintenanceDailyMinutes: number;
    streakDays: number;
    overallMasteryPct: number | null;
    assessedSkillCount: number;
    confirmedCount: number;
    totalSkills: number;
    /**
     * Distinct subskills this sprint has planned so far, today's plan included. The client used
     * to walk all 30 days of plan history to count this on every boot; the days are already in
     * hand here.
     */
    plannedSkillCount: number;
  };
  recentFailuresBySkill: Record<string, { tag: string; daysAgo: number }>;
}

export function formatTodayPlanPayloadFromState(params: {
  profile: UserProfileRecord;
  state: EngineState;
  nowMs: number;
  requestedDate?: string;
  planDaysLimit?: number;
}): TodayPlanCompactPayload {
  const { profile, state, nowMs, requestedDate, planDaysLimit = 30 } = params;

  const localDate =
    requestedDate ?? getLocalDateKey(nowMs, profile.timezone, profile.rollover_hour);
  const rawPlan = Object.hasOwn(state.plan_days, localDate) ? state.plan_days[localDate]! : null;
  const plan = rawPlan
    ? {
        ...rawPlan,
        items: [...rawPlan.items].sort((a, b) => a.position - b.position),
      }
    : null;
  const sortedPlans = Object.values(state.plan_days)
    .sort((a, b) => a.local_date.localeCompare(b.local_date))
    .map((p) => ({
      ...p,
      items: [...p.items].sort((a, b) => a.position - b.position),
    }));

  const skills = Object.values(state.skills);
  const measurement = computeMeasurementSummary(skills);
  const totalSkills = measurement.totalSkills;
  const confirmedCount = skills.filter((s) => s.verification_state === "CONFIRMED").length;
  const overallMasteryPct = measurement.meanAssessedMasteryPct;

  let streakDays = 0;
  const activeDates = new Set(
    sortedPlans
      .filter((p) => p.items.some((it) => it.completed) || p.completed_minutes > 0)
      .map((p) => p.local_date),
  );
  const cursor = new Date(`${localDate}T12:00:00Z`);
  if (!activeDates.has(localDate)) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  for (let i = 0; i < 365; i += 1) {
    const key = cursor.toISOString().slice(0, 10);
    if (!activeDates.has(key)) break;
    streakDays += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  const recentFailuresBySkill: Record<string, { tag: string; daysAgo: number }> = {};
  for (let i = state.attempts.length - 1; i >= 0; i -= 1) {
    const att = state.attempts[i];
    if (!att || att.solved || att.failure_tags.length === 0) continue;
    const daysAgo = Math.max(0, Math.floor((nowMs - att.occurred_at) / MS_PER_DAY));
    const tag = att.failure_tags[0]!;
    for (const subId of att.subskills) {
      if (!recentFailuresBySkill[subId]) {
        recentFailuresBySkill[subId] = { tag, daysAgo };
      }
    }
  }

  const plannedSkills = new Set<string>();
  for (const p of sortedPlans) {
    for (const it of p.items) {
      for (const sub of it.subskills) plannedSkills.add(sub);
    }
  }
  const plannedSkillCount =
    plannedSkills.size || Math.min(23, Math.max(totalSkills, sortedPlans.length));

  const limitedPlans =
    sortedPlans.length > planDaysLimit ? sortedPlans.slice(-planDaysLimit) : sortedPlans;

  // The sprint is over once the day's plan is no longer in the sprint phase. The engine never
  // records the transition itself, so the last plan that still said "sprint" is the end date.
  const todayPlanPhase = plan?.phase ?? sortedPlans.at(-1)?.phase ?? "sprint";
  const lastSprintDate = sortedPlans.filter((p) => p.phase === "sprint").at(-1)?.local_date ?? null;
  const sprintEndDate = todayPlanPhase === "maintenance" ? lastSprintDate : null;

  return {
    localDate,
    plan,
    ...(plan === null ? { reason: "no_plan_for_date" } : {}),
    plans: limitedPlans,
    cards: Object.fromEntries(
      Object.entries(state.cards).map(([id, c]) => [
        id,
        {
          stability: c.stability,
          difficulty: c.difficulty,
          reps: c.reps,
          lapses: c.lapses,
          due_ms: c.due_ms,
          scheduled_days: c.scheduled_days,
          state: c.state,
        },
      ]),
    ),
    carryOver: state.carry_over_items,
    probeQueue: state.probe_queue.filter((p) => !p.completed),
    bridgeRequests: state.bridge_requests.filter((b) => b.status === "open"),
    summary: {
      sprintDays: profile.sprint_days,
      dayNumber: plan?.day_number ?? Math.max(1, sortedPlans.length),
      sprintEndDate,
      maintenanceDailyMinutes: profile.maintenance_daily_minutes,
      streakDays,
      overallMasteryPct,
      assessedSkillCount: measurement.assessedSkillCount,
      confirmedCount,
      totalSkills,
      plannedSkillCount,
    },
    recentFailuresBySkill,
  };
}

export async function buildTodayPlanPayload(params: {
  uow: UnitOfWork;
  catalog: ContentCatalogPort;
  userId: string;
  nowMs: number;
  requestedDate?: string;
  planDaysLimit?: number;
  includeEvents?: boolean;
}): Promise<TodayPlanCompactPayload> {
  const {
    uow,
    catalog,
    userId,
    nowMs,
    requestedDate,
    planDaysLimit = 30,
    includeEvents = false,
  } = params;

  const { profile, state } = await uow.withTransaction(async (repos) => {
    const [userNodes, userEdges] = await Promise.all([
      repos.userContent.listNodes(userId),
      repos.userContent.listEdges(userId),
    ]);
    const builtDag = catalog.buildEffectiveDag(userNodes, userEdges);
    return loadUserEngineStateTx(userId, repos, builtDag, {
      includeDecisions: false,
      includeEvents,
      // recentFailuresBySkill comes from the attempt events, so this read needs them even when
      // the caller skipped the rest of the event tail.
      includeAttemptEvents: true,
    });
  });

  return formatTodayPlanPayloadFromState({
    profile,
    state,
    nowMs,
    ...(requestedDate !== undefined ? { requestedDate } : {}),
    planDaysLimit,
  });
}

export async function persistTodayPlanCompact(
  orm: DrizzleDb,
  userId: string,
  payload: TodayPlanCompactPayload,
  nowMs: number,
): Promise<void> {
  try {
    const projection = {
      todayPlanCompact: payload as unknown as Record<string, unknown>,
      streakDays: payload.summary.streakDays,
      confirmedCount: payload.summary.confirmedCount,
      overallMasteryBp: (payload.summary.overallMasteryPct ?? 0) * 100,
      updatedAt: nowMs,
    };
    // Upsert, not update: a user whose v3 row was never created (onboarding completed without the
    // set_floor step) would otherwise have every projection write silently affect zero rows, and
    // /api/bootstrap would keep serving todayPlan: null for a day that has a plan.
    await orm
      .insert(userEngineStateV3)
      .values({
        userId,
        stateVersion: 1,
        skillBlob3840b: Buffer.from(packSkillStates([])),
        mlWeightsBlob: Buffer.alloc(548),
        todayPlanCompact: projection.todayPlanCompact,
        recentFailuresTop8: {},
        streakDays: projection.streakDays,
        confirmedCount: projection.confirmedCount,
        overallMasteryBp: projection.overallMasteryBp,
        updatedAt: nowMs,
      })
      .onConflictDoUpdate({
        target: userEngineStateV3.userId,
        set: projection,
      });
  } catch {
    // Non-blocking: the projection is a cache in front of the plan rows.
  }
}
