import { eq } from "drizzle-orm";
import { capPlanPayload } from "../../_lib/cap-plan";
import { getUserEntitlement } from "@/infrastructure/billing/entitlement-service";
import { getLocalDateKey } from "@/domain/engine";
import { users } from "@/infrastructure/db/schema";
import { buildTodayPlanPayload } from "@/infrastructure/db/today-plan-compact";
import { authedJsonResponse, requireAuth, serverErrorResponse } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";
import { ServerTiming } from "../../_lib/timing";

const LOCAL_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

async function handleGet(req: Request): Promise<Response> {
  const timing = new ServerTiming();
  const endSession = timing.start("session");
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  endSession();
  if (!auth.ok) return timing.apply(auth.response);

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
      maintenanceDailyMinutes: users.maintenanceDailyMinutes,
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
        sprintEndDate: null,
        maintenanceDailyMinutes: userMeta?.maintenanceDailyMinutes ?? 60,
        streakDays: 0,
        overallMasteryPct: null,
        assessedSkillCount: 0,
        confirmedCount: 0,
        totalSkills: ctx.catalog.dag.nodes.length,
        plannedSkillCount: 0,
      },
      recentFailuresBySkill: {},
    });
  }

  // A plan is only ever built at onboarding and inside close-day, and nothing in the client closes
  // a day, so without this the workspace runs out of plan one day after signup. Only the current
  // day is built on read: asking for a specific date stays a pure read of history.
  if (requestedDate === null) {
    await ctx.ensureTodayPlan.execute({ userId: auth.session.userId });
  }

  const endState = timing.start("state");
  const payload = await buildTodayPlanPayload({
    uow: ctx.uow,
    catalog: ctx.catalog,
    userId: auth.session.userId,
    nowMs,
    ...(requestedDate !== null ? { requestedDate } : {}),
    planDaysLimit,
    includeEvents: false,
  });
  endState();

  const entitlement = await getUserEntitlement(ctx.db.orm, auth.session.userId, nowMs);
  return timing.apply(
    authedJsonResponse(auth, capPlanPayload(payload, entitlement.tier, entitlement.drillsToday)),
  );
}

export async function GET(req: Request): Promise<Response> {
  try {
    return await handleGet(req);
  } catch (err) {
    return serverErrorResponse(req, err, {
      code: "PLAN_TODAY_ERROR",
      publicMessage: "Failed to load today's plan.",
    });
  }
}
