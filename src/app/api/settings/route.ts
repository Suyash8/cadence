import { z } from "zod";
import { ENGINE_VERSION } from "@/domain/engine";
import { packSkillStates } from "@/infrastructure/codec/packed-skill-state";
import { userEngineStateV3 } from "@/infrastructure/db/schema";
import { authedJsonResponse, parseJsonBody, requireAuth, serverErrorResponse } from "../_lib/http";
import { resolveAppContext } from "../_lib/runtime";

const SettingsPatchSchema = z
  .object({
    target_language: z.enum(["python", "cpp", "java", "go"]).optional(),
    track_id: z.string().min(1).max(80).optional(),
    loop_profile_id: z.string().min(1).max(80).optional(),
    sprint_days: z.number().int().min(7).max(90).optional(),
    sprint_daily_minutes: z.number().int().min(30).max(480).optional(),
    maintenance_daily_minutes: z.number().int().min(15).max(360).optional(),
    timezone: z.string().min(1).max(80).optional(),
    rollover_hour: z.number().int().min(0).max(23).optional(),
    leetcode_username: z.string().trim().min(1).max(80).nullable().optional(),
    onboarding_completed: z.boolean().optional(),
    explanation_depth: z.enum(["concise", "step_by_step"]).optional(),
    target_company_code: z.number().int().min(0).max(10).optional(),
  })
  .strict();

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export async function GET(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  const profile = await ctx.uow.withTransaction((repos) =>
    repos.userData.getProfile(auth.session.userId),
  );
  if (!profile) {
    return authedJsonResponse(auth, { error: "User profile not found." }, 404);
  }
  return authedJsonResponse(auth, {
    profile,
    availableTracks: Object.values(ctx.catalog.tracks).map((t) => ({ id: t.id, name: t.name })),
    availableLoopProfiles: Object.values(ctx.catalog.loopProfiles).map((lp) => ({
      id: lp.id,
      name: lp.name,
    })),
  });
}

async function handlePatch(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req, SettingsPatchSchema);
  if (!parsed.ok) return parsed.response;

  const p = parsed.data;
  if (p.track_id !== undefined && !ctx.catalog.tracks[p.track_id]) {
    return authedJsonResponse(auth, { error: `Unknown track_id "${p.track_id}".` }, 400);
  }
  if (p.loop_profile_id !== undefined && !ctx.catalog.loopProfiles[p.loop_profile_id]) {
    return authedJsonResponse(
      auth,
      { error: `Unknown loop_profile_id "${p.loop_profile_id}".` },
      400,
    );
  }
  if (p.timezone !== undefined && !isValidTimeZone(p.timezone)) {
    return authedJsonResponse(auth, { error: `Invalid IANA timezone "${p.timezone}".` }, 400);
  }

  // A sprint can be shortened to "ends tomorrow", never ended by accident: the day count already
  // elapsed is a fact, so the new length has to leave at least one day ahead of it.
  if (p.sprint_days !== undefined) {
    const snapshot = await ctx.uow.withTransaction((repos) =>
      repos.snapshot.getSnapshot(auth.session.userId),
    );
    const elapsedDays = snapshot?.sprintDayCounter ?? 0;
    const earliestAllowed = Math.max(7, elapsedDays + 1);
    if (p.sprint_days < earliestAllowed) {
      return authedJsonResponse(
        auth,
        {
          code: "SPRINT_DAYS_TOO_LOW",
          error: `You are on sprint day ${Math.max(1, elapsedDays)}. The shortest sprint that still has a day ahead of it is ${earliestAllowed} days.`,
          elapsedDays,
          earliestAllowed,
        },
        400,
      );
    }
  }

  const nowMs = ctx.clock.nowMs();
  const updated = await ctx.uow.withTransaction(
    async (repos) => {
      const previous = await repos.userData.getProfile(auth.session.userId);
      if (!previous) return null;

      const nextProfile = await repos.userData.updateSettings(
        auth.session.userId,
        {
          ...(p.target_language !== undefined ? { target_language: p.target_language } : {}),
          ...(p.track_id !== undefined ? { track_id: p.track_id } : {}),
          ...(p.loop_profile_id !== undefined ? { loop_profile_id: p.loop_profile_id } : {}),
          ...(p.sprint_days !== undefined ? { sprint_days: p.sprint_days } : {}),
          ...(p.sprint_daily_minutes !== undefined
            ? { sprint_daily_minutes: p.sprint_daily_minutes }
            : {}),
          ...(p.maintenance_daily_minutes !== undefined
            ? { maintenance_daily_minutes: p.maintenance_daily_minutes }
            : {}),
          ...(p.timezone !== undefined ? { timezone: p.timezone } : {}),
          ...(p.rollover_hour !== undefined ? { rollover_hour: p.rollover_hour } : {}),
          ...(p.leetcode_username !== undefined ? { leetcode_username: p.leetcode_username } : {}),
          ...(p.onboarding_completed !== undefined
            ? { onboarding_completed: p.onboarding_completed }
            : {}),
        },
        nowMs,
      );

      if (nextProfile) {
        await repos.telemetry.appendEvent(auth.session.userId, {
          id: ctx.idGen.nextId(),
          clientEventId: `config_updated:${ctx.idGen.nextId()}`,
          eventType: "config_updated",
          payloadJson: {
            previous_config: {
              track_id: previous.track_id,
              sprint_days: previous.sprint_days,
              sprint_daily_minutes: previous.sprint_daily_minutes,
              maintenance_daily_minutes: previous.maintenance_daily_minutes,
              timezone: previous.timezone,
              rollover_hour: previous.rollover_hour,
              target_language: previous.target_language,
            },
            config: {
              track_id: nextProfile.track_id,
              sprint_days: nextProfile.sprint_days,
              sprint_daily_minutes: nextProfile.sprint_daily_minutes,
              maintenance_daily_minutes: nextProfile.maintenance_daily_minutes,
              timezone: nextProfile.timezone,
              rollover_hour: nextProfile.rollover_hour,
              target_language: nextProfile.target_language,
            },
          },
          engineVersion: ENGINE_VERSION,
          occurredAt: nowMs,
          recordedAt: nowMs,
        });
      }

      return nextProfile;
    },
    { lockUserId: auth.session.userId },
  );

  if (!updated) {
    return authedJsonResponse(auth, { error: "User profile not found." }, 404);
  }

  // Persist Learning Profile fields into user_engine_state_v3 (CNT-P1-04)
  if (p.explanation_depth !== undefined || p.target_company_code !== undefined) {
    const depthCode = p.explanation_depth === "concise" ? 0 : 1;
    const companyCode = p.target_company_code ?? 0;
    try {
      await ctx.db.orm
        .insert(userEngineStateV3)
        .values({
          userId: auth.session.userId,
          stateVersion: 1,
          skillBlob3840b: Buffer.from(packSkillStates([])),
          mlWeightsBlob: Buffer.alloc(548),
          explanationDepth: depthCode,
          targetCompanyCode: companyCode,
          todayPlanCompact: {},
          recentFailuresTop8: {},
          updatedAt: nowMs,
        })
        .onConflictDoUpdate({
          target: userEngineStateV3.userId,
          set: {
            ...(p.explanation_depth !== undefined ? { explanationDepth: depthCode } : {}),
            ...(p.target_company_code !== undefined ? { targetCompanyCode: companyCode } : {}),
            updatedAt: nowMs,
          },
        });
    } catch {
      // Non-fatal if 0004 migration has not run yet
    }
  }

  // A setting that shapes the plan must show up on today's plan, not tomorrow's.
  if (p.sprint_days !== undefined) {
    try {
      await ctx.ensureTodayPlan.rebuildToday({ userId: auth.session.userId });
    } catch {
      // The setting is saved; a stale plan for the rest of today is the old behaviour, not a loss.
    }
  }

  return authedJsonResponse(auth, { profile: updated });
}

export async function PATCH(req: Request): Promise<Response> {
  try {
    return await handlePatch(req);
  } catch (err) {
    return serverErrorResponse(req, err, {
      code: "SETTINGS_UPDATE_ERROR",
      publicMessage: "Failed to save your settings.",
    });
  }
}
