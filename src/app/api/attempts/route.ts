import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import type { EvidenceTier } from "@/domain/engine";
import { allowedSubskillsForTier, requiredTierForNodeTier } from "@/domain/engine/entitlements";
import {
  getUserEntitlement,
  refundDailyDrill,
  tryConsumeDailyDrill,
} from "@/infrastructure/billing/entitlement-service";
import { syncAttemptToEngineV3 } from "@/infrastructure/db/engine-v3-sync";
import {
  flaggedItems,
  judgeSubmissions,
  telemetryEvents,
  userContentItems,
} from "@/infrastructure/db/schema";
import {
  formatTodayPlanPayloadFromState,
  persistTodayPlanCompact,
} from "@/infrastructure/db/today-plan-compact";
import {
  authedJsonResponse,
  parseJsonBody,
  requireAuth,
  serverErrorResponse,
  jsonResponse,
} from "../_lib/http";
import { awardDrillXp } from "../_lib/game";
import { isOnFirstDrill } from "../_lib/first-loop";
import { resolveAppContext } from "../_lib/runtime";
import { ServerTiming } from "../_lib/timing";

let cachedDagOrder: {
  key: string;
  orderedNodeIds: string[];
  prerequisitesByNode: Map<string, readonly string[]>;
} | null = null;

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
    subskills: z.array(z.string().min(1).max(200)).min(1).max(20).optional(),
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
    failureTags: z.array(FailureTagSchema).max(20).optional(),
    patternCorrect: z.boolean().nullable().optional(),
    tacticArm: z.string().min(1).nullable().optional(),
    sessionId: z.string().min(1).nullable().optional(),
    sessionElapsedMinutes: z.number().min(0).nullable().optional(),
    isProbeAttempt: z.boolean().optional(),
    // The learner's own rating when it is a miss. It can only ever downgrade a stored PASS to a
    // miss, never upgrade a failed submission to a pass, so it cannot forge evidence.
    selfAssessedMiss: z.boolean().optional(),
    selfGrade: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
  })
  .strict();

async function handlePost(req: Request): Promise<Response> {
  const timing = new ServerTiming();
  const endSession = timing.start("session");
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  endSession();
  if (!auth.ok) return timing.apply(auth.response);

  const parsed = await parseJsonBody(req, LogAttemptBodySchema);
  if (!parsed.ok) return timing.apply(parsed.response);

  const b = parsed.data;
  const endPreflight = timing.start("preflight");

  // Batch idempotency check, entitlement read, and submission/catalog reads in one parallel round-trip
  const [existingRows, userItems, flaggedRows, unconsumed, entitlement] = await Promise.all([
    ctx.db.orm
      .select({ id: telemetryEvents.id })
      .from(telemetryEvents)
      .where(
        and(
          eq(telemetryEvents.userId, auth.session.userId),
          eq(telemetryEvents.clientEventId, b.clientEventId),
        ),
      )
      .limit(1),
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
    getUserEntitlement(ctx.db.orm, auth.session.userId),
  ]);
  const existingDuplicate = existingRows.length > 0;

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
    const effectiveItems = ctx.catalog.buildEffectiveItems(
      userItems,
      flaggedRows.map((f) => f.itemId),
    );
    const attemptedItem = effectiveItems.find((it) => it.id === b.itemId);
    if (!attemptedItem) {
      endPreflight();
      return timing.apply(
        jsonResponse(
          {
            code: "ITEM_NOT_FOUND",
            error: `Item "${b.itemId}" was not found in the effective catalog.`,
          },
          404,
        ),
      );
    }
    // The plan is scoped to the plan tier (0518); the attempt path has to refuse the same items, or
    // a hand-crafted POST records evidence for a drill the learner cannot open. The judge grants a
    // Starter one full loop before gating, so the same grace applies here.
    const allowedNodes = allowedSubskillsForTier(ctx.catalog.dag, entitlement.tier);
    const blockedNode = attemptedItem.subskills.find((s) => !allowedNodes.has(s));
    if (
      blockedNode !== undefined &&
      !(
        entitlement.tier === "starter" &&
        entitlement.drillsToday === 0 &&
        (await isOnFirstDrill(ctx.db.orm, auth.session.userId, b.itemId))
      )
    ) {
      const nodeTier =
        (ctx.catalog.dag.nodes.find((n) => n.id === blockedNode) as { tier?: number } | undefined)
          ?.tier ?? 0;
      endPreflight();
      return timing.apply(
        jsonResponse(
          {
            code: "ENTITLEMENT_REQUIRED",
            requiredTier: requiredTierForNodeTier(nodeTier) ?? "pro",
            message: "This drill is part of the Pro curriculum.",
          },
          402,
        ),
      );
    }

    submission = unconsumed[0];
  }

  // Derive solved, hintsUsed, timed, and evidence tier strictly server-side. A learner who rated
  // the drill a miss (grade 1) records a miss even when the stored submission passed: the rating
  // is the learner's own assessment of recall, and a pass they did not claim must not be written
  // over it. The flag only downgrades, so it can never forge a pass.
  const selfAssessedMiss = b.selfAssessedMiss === true;
  const solved = submission ? submission.verdict === "PASS" && !selfAssessedMiss : false;
  const hintsUsed = submission ? submission.hintsUsed : 0;
  const timed = submission ? submission.timed : false;
  const serverVerified = submission ? submission.verified && !selfAssessedMiss : false;
  const derivedTier: EvidenceTier = !solved || !serverVerified ? "T3" : hintsUsed > 0 ? "T2" : "T1";
  const recorded: "miss" | "verified-pass" | "unverified-pass" = !solved
    ? "miss"
    : serverVerified
      ? "verified-pass"
      : "unverified-pass";

  // A repeat submission for an item whose judged submission is already bound to an earlier attempt
  // (a double click, or a retry after a timeout with a fresh clientEventId) has no new evidence to
  // record. Reading the consumed submission as "no submission" would derive solved=false and write
  // a phantom failure against the learner's skill state.
  if (!existingDuplicate && !submission) {
    const [bound] = await ctx.db.orm
      .select()
      .from(judgeSubmissions)
      .where(
        and(
          eq(judgeSubmissions.userId, auth.session.userId),
          eq(judgeSubmissions.itemId, b.itemId),
          isNotNull(judgeSubmissions.attemptEventId),
        ),
      )
      .orderBy(desc(judgeSubmissions.createdAt))
      .limit(1);
    const priorEventId = bound?.attemptEventId ?? null;
    if (bound && priorEventId) {
      const [priorRow] = await ctx.db.orm
        .select({ payloadJson: telemetryEvents.payloadJson })
        .from(telemetryEvents)
        .where(
          and(
            eq(telemetryEvents.userId, auth.session.userId),
            eq(telemetryEvents.clientEventId, priorEventId),
          ),
        )
        .limit(1);
      const priorAttempt = (
        priorRow?.payloadJson as
          { attempt?: Awaited<ReturnType<typeof ctx.logAttempt.execute>>["attempt"] } | undefined
      )?.attempt;
      if (priorAttempt) {
        const priorTier: EvidenceTier =
          bound.verdict !== "PASS" || !bound.verified ? "T3" : bound.hintsUsed > 0 ? "T2" : "T1";
        const priorRecorded: "miss" | "verified-pass" | "unverified-pass" =
          bound.verdict !== "PASS" ? "miss" : bound.verified ? "verified-pass" : "unverified-pass";
        return timing.apply(
          authedJsonResponse(auth, {
            duplicate: true,
            attempt: priorAttempt,
            decisions: [],
            openedBridgeRequests: [],
            evidenceTier: priorTier,
            recorded: priorRecorded,
          }),
        );
      }
    }
  }

  // Track daily drill usage across every tier; cap at 3/day UTC for Starter only.
  let consumedDailyDrill = false;
  if (!existingDuplicate) {
    const drillLimit = entitlement.tier === "starter" ? 3 : 2_147_483_647;
    const drillQuota = await tryConsumeDailyDrill(
      ctx.db.orm,
      auth.session.userId,
      drillLimit,
      Date.now(),
      { existingRowKnown: entitlement.tier !== "starter" },
    );
    consumedDailyDrill = drillQuota.allowed;
    if (entitlement.tier === "starter" && !drillQuota.allowed) {
      endPreflight();
      return timing.apply(
        jsonResponse(
          {
            code: "DAILY_DRILL_LIMIT",
            requiredTier: "pro",
            resetsAtIso: drillQuota.resetsAtIso,
            message:
              "Starter accounts include 3 logged drills per day. Upgrade to Pro for unlimited daily drills.",
            upgradeUrl: "/pricing",
          },
          402,
        ),
      );
    }
  }
  endPreflight();

  const endPersist = timing.start("persist");

  let result: Awaited<ReturnType<typeof ctx.logAttempt.execute>>;
  try {
    result = await ctx.logAttempt.execute({
      userId: auth.session.userId,
      clientEventId: b.clientEventId,
      itemId: b.itemId,
      tier: derivedTier,
      solved,
      ...(b.selfGrade !== undefined ? { selfGrade: b.selfGrade } : {}),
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
  endPersist();

  let engineV3Sync: {
    synced: boolean;
    stateVersion: number;
    recommendedRetention: number;
    optimalIntervalDays: number;
    das3hPredictedProb: number;
    firePropagatedCount: number;
  } | null = null;

  const { _projectionContext, ...publicResult } = result;

  // XP for real work. Keyed by the attempt's own id, so a replay earns nothing.
  let xpGained = 0;
  if (!result.duplicate && recorded) {
    try {
      xpGained = await awardDrillXp(ctx, auth.session.userId, b.clientEventId, solved);
    } catch (err) {
      console.error("[cadence] drill XP not saved", err instanceof Error ? err.message : err);
    }
  }

  if (!result.duplicate) {
    const endV3Sync = timing.start("v3sync");
    try {
      const cacheKey = `${ctx.catalog.dag.version}:0`;
      if (!cachedDagOrder || cachedDagOrder.key !== cacheKey) {
        const baseNodes = Object.values(ctx.catalog.buildEffectiveDag([], []).nodes);
        cachedDagOrder = {
          key: cacheKey,
          orderedNodeIds: baseNodes.map((n) => n.id),
          prerequisitesByNode: new Map<string, readonly string[]>(
            baseNodes.map((n) => [n.id, n.prerequisites]),
          ),
        };
      }
      engineV3Sync = await syncAttemptToEngineV3(ctx.db.orm, {
        userId: auth.session.userId,
        attempt: result.attempt,
        orderedNodeIds: cachedDagOrder.orderedNodeIds,
        prerequisitesByNode: cachedDagOrder.prerequisitesByNode,
      });
    } catch (err) {
      // Non-blocking, but not silent: the transcript reads this state, so a failure shows up there.
      console.error("[cadence] v3 state sync failed", err instanceof Error ? err.message : err);
      engineV3Sync = null;
    }

    if (_projectionContext) {
      try {
        const nowMs = ctx.clock.nowMs();
        const compact = formatTodayPlanPayloadFromState({
          profile: _projectionContext.profile,
          state: _projectionContext.nextState,
          nowMs,
        });
        await persistTodayPlanCompact(ctx.db.orm, auth.session.userId, compact, nowMs);
      } catch {
        // Non-blocking projection refresh
      }
    }
    endV3Sync();
  }

  return timing.apply(
    authedJsonResponse(auth, {
      ...publicResult,
      evidenceTier: derivedTier,
      recorded,
      xpGained,
      ...(engineV3Sync ? { engineV3: engineV3Sync } : {}),
    }),
  );
}

export async function POST(req: Request): Promise<Response> {
  try {
    return await handlePost(req);
  } catch (err) {
    return serverErrorResponse(req, err, {
      code: "ATTEMPT_LOG_ERROR",
      publicMessage: "Failed to record the attempt.",
    });
  }
}
