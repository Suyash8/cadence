import { loadUserEngineStateTx } from "@/application";
import { MS_PER_DAY, getLocalDateKey } from "@/domain/engine";
import { authedJsonResponse, requireAuth } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const LOCAL_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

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

    return authedJsonResponse(auth, {
      localDate,
      plan,
      plans: limitedPlans,
      carryOver: state.carry_over_items,
      probeQueue: state.probe_queue.filter((p) => !p.completed),
      bridgeRequests: state.bridge_requests.filter((b) => b.status === "open"),
      summary: {
        sprintDays: profile.sprint_days,
        dayNumber: plan?.day_number ?? Math.max(1, sortedPlans.length),
        streakDays,
        overallMasteryPct,
        confirmedCount,
        totalSkills,
      },
      recentFailuresBySkill,
    });
  });
}
