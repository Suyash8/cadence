// src/infrastructure/db/today-plan-compact.ts
// Shared projection helper for persisting todayPlanCompact whenever a plan actually mutates.
import { eq } from "drizzle-orm";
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
    streakDays: number;
    overallMasteryPct: number | null;
    assessedSkillCount: number;
    confirmedCount: number;
    totalSkills: number;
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

  const limitedPlans =
    sortedPlans.length > planDaysLimit ? sortedPlans.slice(-planDaysLimit) : sortedPlans;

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
      streakDays,
      overallMasteryPct,
      assessedSkillCount: measurement.assessedSkillCount,
      confirmedCount,
      totalSkills,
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
  const { uow, catalog, userId, nowMs, requestedDate, planDaysLimit = 30, includeEvents = false } =
    params;

  const { profile, state } = await uow.withTransaction(async (repos) => {
    const [userNodes, userEdges] = await Promise.all([
      repos.userContent.listNodes(userId),
      repos.userContent.listEdges(userId),
    ]);
    const builtDag = catalog.buildEffectiveDag(userNodes, userEdges);
    return loadUserEngineStateTx(userId, repos, builtDag, {
      includeDecisions: false,
      includeEvents,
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
    await orm
      .update(userEngineStateV3)
      .set({
        todayPlanCompact: payload as unknown as Record<string, unknown>,
        streakDays: payload.summary.streakDays,
        confirmedCount: payload.summary.confirmedCount,
        overallMasteryBp: (payload.summary.overallMasteryPct ?? 0) * 100,
        updatedAt: nowMs,
      })
      .where(eq(userEngineStateV3.userId, userId));
  } catch {
    // Non-blocking if v3 row not yet created
  }
}
