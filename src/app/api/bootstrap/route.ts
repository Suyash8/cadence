// src/app/api/bootstrap/route.ts — Single-Roundtrip, Zero-Transaction Read (< 35ms P95)
// Replaces 3 sequential client waterfalls (auth/me -> catalog + plan/today) & serialized read transactions.
import { eq } from "drizzle-orm";
import { userEngineStateV3, users } from "@/infrastructure/db/schema";
import { authedJsonResponse, requireAuth } from "../_lib/http";
import { resolveAppContext } from "../_lib/runtime";

const CATALOG_VERSION_HASH = "v3.2.0-dag";

export async function GET(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  const userId = auth.session.userId;

  // Single primary-key lookups with ZERO BEGIN/COMMIT transaction wrapper
  const [userRow] = await ctx.db.orm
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
    .limit(1);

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

  return authedJsonResponse(auth, {
    userId,
    email: userRow?.email ?? null,
    csrfToken: auth.session.csrfToken,
    profile: userRow ?? null,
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
      todayPlan: stateRow?.todayPlanCompact ?? null,
      recentFailures: stateRow?.recentFailuresTop8 ?? {},
    },
    catalogVersion: CATALOG_VERSION_HASH,
  });
}
