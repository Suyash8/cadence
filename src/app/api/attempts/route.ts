import { and, desc, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import type { EvidenceTier } from "@/domain/engine";
import {
  getUserEntitlement,
  refundDailyDrill,
  tryConsumeDailyDrill,
} from "@/infrastructure/billing/entitlement-service";
import { syncAttemptToEngineV3 } from "@/infrastructure/db/engine-v3-sync";
import { flaggedItems, judgeSubmissions, telemetryEvents, userContentItems } from "@/infrastructure/db/schema";
import { buildTodayPlanPayload, persistTodayPlanCompact } from "@/infrastructure/db/today-plan-compact";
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

// Client may NOT submit solved, hintsUsed, timed, or tier — all are derived server-side
// from the stored judge_submissions record for this user + item.
const LogAttemptBodySchema = z
  .object({
    clientEventId: z.string().min(1).max(200),
    itemId: z.string().min(1).max(200),
    subskills: z.array(z.string().min(1)).min(1).optional(),
    archetype: z.string().min(1).optional(),
    difficultyElo: z.number().int().min(800).max(2400).optional(),
    parMinutes: z.number().positive().max(240).optional(),
    elapsedMinutes: z.number().min(0).max(360).optional(),
    timerSessionId: z.string().min(1).optional(),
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

  // Resolve the server-side submission record for this (user, item).
  // For fresh attempts, reject nonexistent catalog items (404), and allow recording a miss
  // when no submission row exists (solved/hintsUsed/timed/verified stay strictly server-derived).
  let submission: typeof judgeSubmissions.$inferSelect | undefined;
  if (existingDuplicate) {
    const linked = await ctx.db.orm
      .select()
      .from(judgeSubmissions)
      .where(
        and(
          eq(judgeSubmissions.userId, auth.session.userId),
          eq(judgeSubmissions.attemptEventId, b.clientEventId),
        ),
      )
      .limit(1);
    submission = linked[0];
  } else {
    const [userItems, flaggedRows, unconsumed] = await Promise.all([
      ctx.db.orm
        .select()
        .from(userContentItems)
        .where(eq(userContentItems.userId, auth.session.userId)),
      ctx.db.orm
        .select({ itemId: flaggedItems.itemId })
        .from(flaggedItems)
        .where(eq(flaggedItems.userId, auth.session.userId)),
      ctx.db.orm
        .select()
        .from(judgeSubmissions)
        .where(
          and(
            eq(judgeSubmissions.userId, auth.session.userId),
            eq(judgeSubmissions.itemId, b.itemId),
            isNull(judgeSubmissions.attemptEventId),
          ),
        )
        .orderBy(desc(judgeSubmissions.createdAt))
        .limit(1),
    ]);
    const effectiveItems = ctx.catalog.buildEffectiveItems(
      userItems,
      flaggedRows.map((f) => f.itemId),
    );
    if (!effectiveItems.some((it) => it.id === b.itemId)) {
      return NextResponse.json(
        {
          code: "ITEM_NOT_FOUND",
          error: `Item "${b.itemId}" was not found in the effective catalog.`,
        },
        { status: 404 },
      );
    }
    submission = unconsumed[0];
  }

  // Derive solved, hintsUsed, timed, and evidence tier strictly server-side
  const solved = submission ? submission.verdict === "PASS" : false;
  const hintsUsed = submission ? submission.hintsUsed : 0;
  const timed = submission ? submission.timed : false;
  const serverVerified = submission ? submission.verified : false;
  const derivedTier: EvidenceTier =
    !solved || !serverVerified ? "T3" : hintsUsed > 0 ? "T2" : "T1";
  const recorded: "miss" | "verified-pass" | "unverified-pass" = !solved
    ? "miss"
    : serverVerified
      ? "verified-pass"
      : "unverified-pass";

  // Track daily drill usage across every tier; cap at 3/day UTC for Starter only.
  let consumedDailyDrill = false;
  if (!existingDuplicate) {
    const entitlement = await getUserEntitlement(ctx.db.orm, auth.session.userId);
    const drillLimit = entitlement.tier === "starter" ? 3 : 2_147_483_647;
    const drillQuota = await tryConsumeDailyDrill(ctx.db.orm, auth.session.userId, drillLimit);
    consumedDailyDrill = drillQuota.allowed;
    if (entitlement.tier === "starter" && !drillQuota.allowed) {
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

  let result: Awaited<ReturnType<typeof ctx.logAttempt.execute>>;
  try {
    result = await ctx.logAttempt.execute({
      userId: auth.session.userId,
      clientEventId: b.clientEventId,
      itemId: b.itemId,
      tier: derivedTier,
      solved,
      hintsUsed,
      timed,
      serverVerified,
      ...(b.subskills !== undefined ? { subskills: b.subskills } : {}),
      ...(b.archetype !== undefined ? { archetype: b.archetype } : {}),
      ...(b.difficultyElo !== undefined ? { difficultyElo: b.difficultyElo } : {}),
      ...(b.parMinutes !== undefined ? { parMinutes: b.parMinutes } : {}),
      ...(b.elapsedMinutes !== undefined ? { elapsedMinutes: b.elapsedMinutes } : {}),
      ...(submission?.timerSessionId
        ? { timerSessionId: submission.timerSessionId }
        : b.timerSessionId !== undefined
          ? { timerSessionId: b.timerSessionId }
          : {}),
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
    if (consumedDailyDrill) {
      await refundDailyDrill(ctx.db.orm, auth.session.userId);
    }
    throw err;
  }

  // Bind submission record permanently to this attempt event so it cannot be replayed
  if (!result.duplicate && submission) {
    await ctx.db.orm
      .update(judgeSubmissions)
      .set({ attemptEventId: b.clientEventId })
      .where(eq(judgeSubmissions.id, submission.id));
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

    try {
      const compact = await buildTodayPlanPayload({
        uow: ctx.uow,
        catalog: ctx.catalog,
        userId: auth.session.userId,
        nowMs: ctx.clock.nowMs(),
        includeEvents: false,
      });
      await persistTodayPlanCompact(ctx.db.orm, auth.session.userId, compact, ctx.clock.nowMs());
    } catch {
      // Non-blocking projection refresh
    }
  }

  return authedJsonResponse(auth, {
    ...result,
    evidenceTier: derivedTier,
    recorded,
    ...(engineV3Sync ? { engineV3: engineV3Sync } : {}),
  });
}
