import { eq } from "drizzle-orm";
import { getLocalDateKey } from "@/domain/engine";
import { users } from "@/infrastructure/db/schema";
import { buildTodayPlanPayload } from "@/infrastructure/db/today-plan-compact";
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

  // Fast-path for pre-onboarding users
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

  const payload = await buildTodayPlanPayload({
    uow: ctx.uow,
    catalog: ctx.catalog,
    userId: auth.session.userId,
    nowMs,
    ...(requestedDate !== null ? { requestedDate } : {}),
    planDaysLimit,
    includeEvents: false,
  });

  return authedJsonResponse(auth, payload);
}
