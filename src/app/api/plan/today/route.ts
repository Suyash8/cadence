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
import { userEngineStateV3 } from "@/infrastructure/db/schema";
import { authedJsonResponse, requireAuth } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const LOCAL_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
let cachedPolicy: ReturnType<typeof solveSspMmcPolicy> | null = null;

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

  return ctx.uow.withTransaction(async (repos) => {
    const [userNodes, userEdges] = await Promise.all([
      repos.userContent.listNodes(auth.session.userId),
      repos.userContent.listEdges(auth.session.userId),
    ]);
    const dag = ctx.catalog.buildEffectiveDag(userNodes, userEdges);
    const { profile, state } = await loadUserEngineStateTx(auth.session.userId, repos, dag);

    const localDate =
      requestedDate ?? getLocalDateKey(nowMs, profile.timezone, profile.rollover_hour);
    const plan = Object.hasOwn(state.plan_days, localDate) ? state.plan_days[localDate]! : null;
    const sortedPlans = Object.values(state.plan_days).sort((a, b) =>
      a.local_date.localeCompare(b.local_date),
    );

    const skills = Object.values(state.skills);
    const totalSkills = skills.length;
    const confirmedCount = skills.filter((s) => s.verification_state === "CONFIRMED").length;
    const overallMasteryPct =
      totalSkills > 0
        ? Math.round((skills.reduce((sum, s) => sum + s.p_mastery, 0) / totalSkills) * 100)
        : 0;

    // Count consecutive active/completed days ending at localDate (or yesterday)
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

    // BUG-11: Re-rank incomplete items in today's plan using Engine v3 FSRS-6 + SSP-MMC urgency when v3 blob exists
    let enrichedPlan = plan;
    try {
      const [v3Row] = await ctx.db.orm
        .select()
        .from(userEngineStateV3)
        .where(eq(userEngineStateV3.userId, auth.session.userId))
        .limit(1);
      if (plan && v3Row?.skillBlob3840b && v3Row.skillBlob3840b.byteLength >= PACKED_BLOB_BYTES) {
        const nodes = unpackSkillStates(new Uint8Array(v3Row.skillBlob3840b));
        const orderedIds = dag.nodes.map((n) => n.id);
        if (!cachedPolicy) cachedPolicy = solveSspMmcPolicy(FSRS6_DEFAULT_WEIGHTS, 28, 4.0, 9.5);
        const nowMin = Math.floor(nowMs / 60_000);
        const urgencyOf = (subskillId: string): number => {
          const slot = resolveSkillSlotIndex(subskillId, orderedIds);
          const st = nodes[slot];
          if (!st || st.reps === 0) return 0.5;
          const elapsedDays = Math.max(0, (nowMin - st.lastEpochMin) / 1440);
          const rNow = fsrs6Retrievability(elapsedDays, st.fsrsS, FSRS6_DEFAULT_WEIGHTS);
          const rTarget = lookupSspMmcRetention(cachedPolicy!, st.fsrsD, st.fsrsS);
          return rTarget - rNow; // higher = more overdue relative to Bellman optimal R*
        };
        const sortedItems = [...plan.items].sort((a, b) => {
          if (a.completed !== b.completed) return a.completed ? 1 : -1;
          const ua = a.subskills[0] ? urgencyOf(a.subskills[0]) : 0;
          const ub = b.subskills[0] ? urgencyOf(b.subskills[0]) : 0;
          return ub - ua;
        });
        enrichedPlan = { ...plan, items: sortedItems };
      }
    } catch {
      // Non-blocking fallback
    }

    const payload = {
      localDate,
      plan: enrichedPlan,
      plans: limitedPlans,
      carryOver: state.carry_over_items,
      probeQueue: state.probe_queue.filter((p) => !p.completed),
      bridgeRequests: state.bridge_requests.filter((b) => b.status === "open"),
      summary: {
        sprintDays: profile.sprint_days,
        dayNumber: enrichedPlan?.day_number ?? Math.max(1, sortedPlans.length),
        streakDays,
        overallMasteryPct,
        confirmedCount,
        totalSkills,
      },
      recentFailuresBySkill,
    };

    // BUG-10: Project computed plan into user_engine_state_v3.today_plan_compact for 1-RT /api/bootstrap
    try {
      await ctx.db.orm
        .update(userEngineStateV3)
        .set({
          todayPlanCompact: payload as unknown as Record<string, unknown>,
          streakDays,
          confirmedCount,
          overallMasteryBp: overallMasteryPct * 100,
          updatedAt: nowMs,
        })
        .where(eq(userEngineStateV3.userId, auth.session.userId));
    } catch {
      // Non-blocking if v3 row not yet created
    }

    return authedJsonResponse(auth, payload);
  });
}
