import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getUserEntitlement,
  refundDailyDrill,
  tryConsumeDailyDrill,
} from "@/infrastructure/billing/entitlement-service";
import { syncAttemptToEngineV3 } from "@/infrastructure/db/engine-v3-sync";
import { telemetryEvents } from "@/infrastructure/db/schema";
import { authedJsonResponse, parseJsonBody, requireAuth } from "../_lib/http";
import { resolveAppContext } from "../_lib/runtime";

const FailureTagSchema = z.enum([
  "wrong_pattern",
  "implementation_bug",
  "off_by_one",
  "pointer_null",
  "edge_case_overflow",
  "tle_complexity",
  "sql_join_logic",
  "concept_gap",
  "careless_read",
  "timeout",
]);

const LogAttemptBodySchema = z
  .object({
    clientEventId: z.string().min(1).max(200),
    itemId: z.string().min(1).max(200),
    subskills: z.array(z.string().min(1)).min(1).optional(),
    archetype: z.string().min(1).optional(),
    difficultyElo: z.number().int().min(800).max(2400).optional(),
    parMinutes: z.number().positive().max(240).optional(),
    tier: z.enum(["T1", "T2", "T3", "T4"]),
    solved: z.boolean(),
    hintsUsed: z.number().int().min(0).max(10),
    elapsedMinutes: z.number().min(0).max(360).optional(),
    timerSessionId: z.string().min(1).optional(),
    timed: z.boolean(),
    isMcq: z.boolean().optional(),
    responseTimeMs: z.number().int().min(0).nullable().optional(),
    medianResponseTimeMs: z.number().int().min(0).nullable().optional(),
    confidence: z
      .union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)])
      .nullable()
      .optional(),
    failureTags: z.array(FailureTagSchema).optional(),
    patternCorrect: z.boolean().nullable().optional(),
    tacticArm: z.string().min(1).nullable().optional(),
    sessionId: z.string().min(1).nullable().optional(),
    sessionElapsedMinutes: z.number().min(0).nullable().optional(),
    isProbeAttempt: z.boolean().optional(),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req, LogAttemptBodySchema);
  if (!parsed.ok) return parsed.response;

  const b = parsed.data;

  // Check idempotency BEFORE consuming Starter daily drill quota so retries never burn quota
  const existingRows = await ctx.db.orm
    .select({ id: telemetryEvents.id })
    .from(telemetryEvents)
    .where(and(eq(telemetryEvents.userId, auth.session.userId), eq(telemetryEvents.clientEventId, b.clientEventId)))
    .limit(1);
  const existingDuplicate = existingRows.length > 0;

  // Enforce Starter 3 drills/day UTC cap atomically on server (only for fresh attempts)
  let consumedStarterDrill = false;
  if (!existingDuplicate) {
    const entitlement = await getUserEntitlement(ctx.db.orm, auth.session.userId);
    if (entitlement.tier === "starter") {
      const drillQuota = await tryConsumeDailyDrill(ctx.db.orm, auth.session.userId, 3);
      consumedStarterDrill = drillQuota.allowed;
      if (!drillQuota.allowed) {
        return NextResponse.json(
          {
            code: "DAILY_DRILL_LIMIT",
            requiredTier: "pro",
            resetsAtIso: drillQuota.resetsAtIso,
            message:
              "Starter accounts include 3 logged drills per UTC day. Upgrade to Pro for unlimited daily drills.",
            upgradeUrl: "/pricing",
          },
          { status: 402 },
        );
      }
    }
  }
  let result: Awaited<ReturnType<typeof ctx.logAttempt.execute>>;
  try {
    result = await ctx.logAttempt.execute({
    userId: auth.session.userId,
    clientEventId: b.clientEventId,
    itemId: b.itemId,
    tier: b.tier,
    solved: b.solved,
    hintsUsed: b.hintsUsed,
    timed: b.timed,
    ...(b.subskills !== undefined ? { subskills: b.subskills } : {}),
    ...(b.archetype !== undefined ? { archetype: b.archetype } : {}),
    ...(b.difficultyElo !== undefined ? { difficultyElo: b.difficultyElo } : {}),
    ...(b.parMinutes !== undefined ? { parMinutes: b.parMinutes } : {}),
    ...(b.elapsedMinutes !== undefined ? { elapsedMinutes: b.elapsedMinutes } : {}),
    ...(b.timerSessionId !== undefined ? { timerSessionId: b.timerSessionId } : {}),
    ...(b.isMcq !== undefined ? { isMcq: b.isMcq } : {}),
    ...(b.responseTimeMs !== undefined ? { responseTimeMs: b.responseTimeMs } : {}),
    ...(b.medianResponseTimeMs !== undefined
      ? { medianResponseTimeMs: b.medianResponseTimeMs }
      : {}),
    ...(b.confidence !== undefined ? { confidence: b.confidence } : {}),
    ...(b.failureTags !== undefined ? { failureTags: b.failureTags } : {}),
    ...(b.patternCorrect !== undefined ? { patternCorrect: b.patternCorrect } : {}),
    ...(b.tacticArm !== undefined ? { tacticArm: b.tacticArm } : {}),
    ...(b.sessionId !== undefined ? { sessionId: b.sessionId } : {}),
    ...(b.sessionElapsedMinutes !== undefined
      ? { sessionElapsedMinutes: b.sessionElapsedMinutes }
      : {}),
    ...(b.isProbeAttempt !== undefined ? { isProbeAttempt: b.isProbeAttempt } : {}),
    });
  } catch (err) {
    if (consumedStarterDrill) {
      await refundDailyDrill(ctx.db.orm, auth.session.userId);
    }
    throw err;
  }

  let engineV3Sync: {
    synced: boolean;
    stateVersion: number;
    recommendedRetention: number;
    optimalIntervalDays: number;
    das3hPredictedProb: number;
    firePropagatedCount: number;
  } | null = null;

  if (!result.duplicate) {
    try {
      const baseNodes = Object.values(ctx.catalog.buildEffectiveDag([], []).nodes);
      const orderedNodeIds = baseNodes.map((n) => n.id);
      const prerequisitesByNode = new Map<string, readonly string[]>(
        baseNodes.map((n) => [n.id, n.prerequisites]),
      );
      engineV3Sync = await syncAttemptToEngineV3(ctx.db.orm, {
        userId: auth.session.userId,
        attempt: result.attempt,
        orderedNodeIds,
        prerequisitesByNode,
      });
    } catch {
      // Non-blocking fallback when 0004 CQRS migration is not yet applied
      engineV3Sync = null;
    }
  }

  return authedJsonResponse(auth, {
    ...result,
    ...(engineV3Sync ? { engineV3: engineV3Sync } : {}),
  });
}
