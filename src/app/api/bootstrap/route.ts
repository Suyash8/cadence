// src/app/api/bootstrap/route.ts — Single-Roundtrip, Zero-Transaction Read (< 35ms P95)
// BUG-10: Returns entitlementSummary, tier-scoped catalogVersion, and pre-projected todayPlan.
import { eq } from "drizzle-orm";
import { getLocalDateKey } from "@/domain/engine";
import { getUserEntitlement } from "@/infrastructure/billing/entitlement-service";
import { userEngineStateV3, users } from "@/infrastructure/db/schema";
import { authedJsonResponse, requireAuth } from "../_lib/http";
import { resolveAppContext } from "../_lib/runtime";
import { ServerTiming } from "../_lib/timing";

const CATALOG_VERSION_BASE = "v4.1.0-dag120";

export async function GET(req: Request): Promise<Response> {
  const timing = new ServerTiming();
  const endSession = timing.start("session");
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  endSession();
  if (!auth.ok) return timing.apply(auth.response);

  const userId = auth.session.userId;
  const endPreflight = timing.start("preflight");

  const [entitlement, userRows] = await Promise.all([
    getUserEntitlement(ctx.db.orm, userId),
    ctx.db.orm
      .select({
        id: users.id,
        email: users.email,
        target_language: users.targetLanguage,
        track_id: users.trackId,
        loop_profile_id: users.loopProfileId,
        sprint_days: users.sprintDays,
        sprint_daily_minutes: users.sprintDailyMinutes,
        maintenance_daily_minutes: users.maintenanceDailyMinutes,
        timezone: users.timezone,
        rollover_hour: users.rolloverHour,
        leetcode_username: users.leetcodeUsername,
        onboarding_completed: users.onboardingCompleted,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
  ]);
  const userRow = userRows[0];
  endPreflight();

  // Fast-path for pre-onboarding users: return a defined empty state immediately without touching v3 blobs
  if (!userRow?.onboarding_completed) {
    return authedJsonResponse(auth, {
      userId,
      email: userRow?.email ?? null,
      csrfToken: auth.session.csrfToken,
      profile: userRow ?? null,
      plan: null,
      reason: "onboarding_incomplete",
      entitlementSummary: {
        tier: entitlement.tier,
        aiUsed: entitlement.aiGenerationsUsed,
        aiLimit: entitlement.aiGenerationsLimit,
        drillsToday: entitlement.drillsToday,
      },
      stateVersion: 1,
      skillBlobBase64: null,
      mlWeightsBase64: null,
      learningProfile: {
        startingFloorBand: 2,
        explanationDepth: "step_by_step",
        targetCompanyCode: 0,
      },
      dashboard: {
        streakDays: 0,
        confirmedCount: 0,
        overallMasteryPct: 0,
        todayPlan: null,
        reason: "onboarding_incomplete",
        recentFailures: {},
      },
      catalogVersion: `${CATALOG_VERSION_BASE}:${entitlement.tier}`,
    });
  }

  let stateRow: {
    stateVersion: number;
    skillBlob3840b: Buffer | Uint8Array | null;
    mlWeightsBlob: Buffer | Uint8Array | null;
    streakDays: number;
    confirmedCount: number;
    overallMasteryBp: number;
    startingFloorBand: number;
    explanationDepth: number;
    targetCompanyCode: number;
    todayPlanCompact: unknown;
    recentFailuresTop8: unknown;
  } | null = null;

  const endState = timing.start("state");
  try {
    const rows = await ctx.db.orm
      .select()
      .from(userEngineStateV3)
      .where(eq(userEngineStateV3.userId, userId))
      .limit(1);
    stateRow = rows[0] ?? null;
  } catch {
    // Graceful fallback if 0004 migration has not yet run on an older DB
    stateRow = null;
  }
  endState();

  const currentLocalDate = getLocalDateKey(
    ctx.clock.nowMs(),
    userRow.timezone ?? "UTC",
    userRow.rollover_hour ?? 4,
  );
  const projectedTodayPlan =
    stateRow?.todayPlanCompact &&
    typeof stateRow.todayPlanCompact === "object" &&
    "localDate" in (stateRow.todayPlanCompact as Record<string, unknown>) &&
    (stateRow.todayPlanCompact as { localDate?: unknown }).localDate === currentLocalDate
      ? stateRow.todayPlanCompact
      : null;

  return timing.apply(
    authedJsonResponse(auth, {
      userId,
      email: userRow?.email ?? null,
      csrfToken: auth.session.csrfToken,
      profile: userRow ?? null,
      entitlementSummary: {
        tier: entitlement.tier,
        aiUsed: entitlement.aiGenerationsUsed,
        aiLimit: entitlement.aiGenerationsLimit,
        drillsToday: entitlement.drillsToday,
      },
      stateVersion: stateRow?.stateVersion ?? 1,
      skillBlobBase64: stateRow?.skillBlob3840b
        ? Buffer.from(stateRow.skillBlob3840b).toString("base64")
        : null,
      mlWeightsBase64: stateRow?.mlWeightsBlob
        ? Buffer.from(stateRow.mlWeightsBlob).toString("base64")
        : null,
      learningProfile: {
        startingFloorBand: stateRow?.startingFloorBand ?? 2,
        explanationDepth: stateRow?.explanationDepth === 0 ? "concise" : "step_by_step",
        targetCompanyCode: stateRow?.targetCompanyCode ?? 0,
      },
      dashboard: {
        streakDays: stateRow?.streakDays ?? 0,
        confirmedCount: stateRow?.confirmedCount ?? 0,
        overallMasteryPct: Math.round((stateRow?.overallMasteryBp ?? 0) / 100),
        todayPlan: projectedTodayPlan,
        recentFailures: stateRow?.recentFailuresTop8 ?? {},
      },
      catalogVersion: `${CATALOG_VERSION_BASE}:${entitlement.tier}`,
    }),
  );
}
