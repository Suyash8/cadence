import { eq } from "drizzle-orm";
import { loadUserEngineStateTx } from "@/application";
import { MS_PER_DAY, getLocalDateKey } from "@/domain/engine";
import { FSRS6_DEFAULT_WEIGHTS, fsrs6Retrievability } from "@/domain/engine/fsrs6";
import { lookupSspMmcRetention, solveSspMmcPolicy } from "@/domain/engine/ssp-mmc";
import {
  PACKED_BLOB_BYTES,
  unpackSkillStates,
} from "@/infrastructure/codec/packed-skill-state";
import { resolveSkillSlotIndex } from "@/infrastructure/db/engine-v3-sync";
import { userEngineStateV3, users } from "@/infrastructure/db/schema";
import { computeMeasurementSummary } from "@/lib/ux/measurement";
import { authedJsonResponse, requireAuth } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const LOCAL_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const POLICY_SOLVE_TIMEOUT_MS = 1500;
let cachedPolicy: ReturnType<typeof solveSspMmcPolicy> | null = null;

async function getOrSolvePolicyWithTimeout(
  timeoutMs = POLICY_SOLVE_TIMEOUT_MS,
): Promise<
  | { ok: true; policy: ReturnType<typeof solveSspMmcPolicy> }
  | { ok: false; code: "POLICY_SOLVE_TIMEOUT" }
> {
  if (cachedPolicy) {
    return { ok: true, policy: cachedPolicy };
  }
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve({ ok: false, code: "POLICY_SOLVE_TIMEOUT" });
      }
    }, timeoutMs);

    setImmediate(() => {
      try {
        const solved = solveSspMmcPolicy(FSRS6_DEFAULT_WEIGHTS, 28, 4.0, 9.5);
        cachedPolicy = solved;
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve({ ok: true, policy: solved });
        }
      } catch {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve({ ok: false, code: "POLICY_SOLVE_TIMEOUT" });
        }
      }
    });
  });
}

export async function GET(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  const nowMs = ctx.clock.nowMs();
  const url = new URL(req.url);
  const requestedDate = url.searchParams.get("localDate");
  if (requestedDate !== null && !LOCAL_DATE_REGEX.test(requestedDate)) {
    return authedJsonResponse(
      auth,
      { error: "Invalid localDate format. Expected YYYY-MM-DD." },
      400,
    );
  }
  const rawLimit = Number(url.searchParams.get("planDaysLimit") ?? "30");
  const planDaysLimit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(365, Math.floor(rawLimit)))
    : 30;

  // Fast-path for pre-onboarding users: return a defined empty state immediately without
  // loading full engine state or running SSP-MMC policy solve (prevents workspace hangs).
  const [userMeta] = await ctx.db.orm
    .select({
      onboardingCompleted: users.onboardingCompleted,
      timezone: users.timezone,
      rolloverHour: users.rolloverHour,
      sprintDays: users.sprintDays,
    })
    .from(users)
    .where(eq(users.id, auth.session.userId))
    .limit(1);

  if (!userMeta || !userMeta.onboardingCompleted) {
    const localDate =
      requestedDate ??
      getLocalDateKey(nowMs, userMeta?.timezone ?? "UTC", userMeta?.rolloverHour ?? 4);
    return authedJsonResponse(auth, {
      localDate,
      plan: null,
      reason: "onboarding_incomplete",
      plans: [],
      carryOver: [],
      probeQueue: [],
      bridgeRequests: [],
      summary: {
        sprintDays: userMeta?.sprintDays ?? 15,
        dayNumber: 0,
        streakDays: 0,
        overallMasteryPct: null,
        assessedSkillCount: 0,
        confirmedCount: 0,
        totalSkills: ctx.catalog.dag.nodes.length,
      },
      recentFailuresBySkill: {},
    });
  }

  const { dag, profile, state } = await ctx.uow.withTransaction(async (repos) => {
    const [userNodes, userEdges] = await Promise.all([
      repos.userContent.listNodes(auth.session.userId),
      repos.userContent.listEdges(auth.session.userId),
    ]);
    const builtDag = ctx.catalog.buildEffectiveDag(userNodes, userEdges);
    const loaded = await loadUserEngineStateTx(auth.session.userId, repos, builtDag);
    return { dag: builtDag, profile: loaded.profile, state: loaded.state };
  });

  const localDate =
    requestedDate ?? getLocalDateKey(nowMs, profile.timezone, profile.rollover_hour);
  const plan = Object.hasOwn(state.plan_days, localDate) ? state.plan_days[localDate]! : null;
  const sortedPlans = Object.values(state.plan_days).sort((a, b) =>
    a.local_date.localeCompare(b.local_date),
  );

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

  // Re-rank incomplete items using FSRS-6 + SSP-MMC urgency under a hard timeout
  // (Executed OUTSIDE withTransaction so PGlite never deadlocks on ctx.db.orm!)
  let enrichedPlan = plan;
  let policyWarning: "POLICY_SOLVE_TIMEOUT" | null = null;
  try {
    const [v3Row] = await ctx.db.orm
      .select()
      .from(userEngineStateV3)
      .where(eq(userEngineStateV3.userId, auth.session.userId))
      .limit(1);
    if (plan && v3Row?.skillBlob3840b && v3Row.skillBlob3840b.byteLength >= PACKED_BLOB_BYTES) {
      const policyRes = await getOrSolvePolicyWithTimeout();
      if (policyRes.ok) {
        const nodes = unpackSkillStates(new Uint8Array(v3Row.skillBlob3840b));
        const orderedIds = dag.nodes.map((n) => n.id);
        const nowMin = Math.floor(nowMs / 60_000);
        const urgencyOf = (subskillId: string): number => {
          const slot = resolveSkillSlotIndex(subskillId, orderedIds);
          const st = nodes[slot];
          if (!st || st.reps === 0) return 0.5;
          const elapsedDays = Math.max(0, (nowMin - st.lastEpochMin) / 1440);
          const rNow = fsrs6Retrievability(elapsedDays, st.fsrsS, FSRS6_DEFAULT_WEIGHTS);
          const rTarget = lookupSspMmcRetention(policyRes.policy, st.fsrsD, st.fsrsS);
          return rTarget - rNow;
        };
        const sortedItems = [...plan.items].sort((a, b) => {
          if (a.completed !== b.completed) return a.completed ? 1 : -1;
          const ua = a.subskills[0] ? urgencyOf(a.subskills[0]) : 0;
          const ub = b.subskills[0] ? urgencyOf(b.subskills[0]) : 0;
          return ub - ua;
        });
        enrichedPlan = { ...plan, items: sortedItems };
      } else {
        policyWarning = policyRes.code;
      }
    }
  } catch {
    // Non-blocking fallback: serve un-reranked plan
  }

  const payload = {
    localDate,
    plan: enrichedPlan,
    ...(enrichedPlan === null ? { reason: "no_plan_for_date" } : {}),
    ...(policyWarning ? { policyWarning } : {}),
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
      dayNumber: enrichedPlan?.day_number ?? Math.max(1, sortedPlans.length),
      streakDays,
      overallMasteryPct,
      assessedSkillCount: measurement.assessedSkillCount,
      confirmedCount,
      totalSkills,
    },
    recentFailuresBySkill,
  };

  try {
    await ctx.db.orm
      .update(userEngineStateV3)
      .set({
        todayPlanCompact: payload as unknown as Record<string, unknown>,
        streakDays,
        confirmedCount,
        overallMasteryBp: (overallMasteryPct ?? 0) * 100,
        updatedAt: nowMs,
      })
      .where(eq(userEngineStateV3.userId, auth.session.userId));
  } catch {
    // Non-blocking if v3 row not yet created
  }

  return authedJsonResponse(auth, payload);
}
