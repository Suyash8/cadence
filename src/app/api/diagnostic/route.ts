import { z } from "zod";
import type { Domain } from "@/domain/engine";
import { FLOOR_PRIORS, type StartingFloorBand } from "@/domain/engine/bald-diagnostic";
import { canAccessNodeTier } from "@/domain/engine/entitlements";
import { buildApiRateLimitKey } from "@/infrastructure/auth/rate-limiter";
import { getUserEntitlement } from "@/infrastructure/billing/entitlement-service";
import { packSkillStates } from "@/infrastructure/codec/packed-skill-state";
import { userEngineStateV3 } from "@/infrastructure/db/schema";
import { authedJsonResponse, enforceApiRateLimit, parseJsonBody, requireAuth, serverErrorResponse } from "../_lib/http";
import { resolveAppContext } from "../_lib/runtime";

const DomainEnum = z.enum(["dsa", "sql", "core_cs"]);

const DiagnosticPostSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("set_floor"),
      starting_floor_band: z.union([
        z.literal(0),
        z.literal(1),
        z.literal(2),
        z.literal(3),
        z.literal(4),
      ]),
      explanation_depth: z.enum(["concise", "step_by_step"]).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("answer_mcq"),
      itemId: z.string().min(1),
      selectedIndex: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
      responseTimeMs: z.number().int().min(0).max(600_000),
      clientEventId: z.string().min(1),
    })
    .strict(),
  z
    .object({
      action: z.literal("submit_probe"),
      probeId: z.string().min(1),
      sourceCode: z.string().max(100_000),
      timerSessionId: z.string().min(1).optional(),
      elapsedMinutes: z.number().min(0).max(120).optional(),
      manualSolved: z.boolean().optional(),
      clientEventId: z.string().min(1),
    })
    .strict(),
  z
    .object({
      action: z.literal("complete"),
      skippedDomains: z.array(DomainEnum).max(3).optional(),
      skipCoding: z.boolean().optional(),
      clientEventId: z.string().min(1),
    })
    .strict(),
]);

export async function GET(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const skippedParam = url.searchParams.get("skippedDomains");
  const skipCoding = url.searchParams.get("skipCoding") === "true";

  const skippedDomains: Domain[] = [];
  if (skippedParam) {
    for (const part of skippedParam.split(",")) {
      const parsed = DomainEnum.safeParse(part.trim());
      if (parsed.success) skippedDomains.push(parsed.data);
    }
  }

  const nextStep = await ctx.runDiagnosticStep.getNextStep(auth.session.userId, {
    skippedDomains,
    skipCoding,
  });
  return authedJsonResponse(auth, nextStep);
}

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req, DiagnosticPostSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const body = parsed.data;
    if (body.action === "set_floor") {
      const band = body.starting_floor_band as StartingFloorBand;
      const prior = FLOOR_PRIORS[band];
      const depthCode = body.explanation_depth === "concise" ? 0 : 1;
      try {
        const nowMs = ctx.clock.nowMs();
        await ctx.db.orm
          .insert(userEngineStateV3)
          .values({
            userId: auth.session.userId,
            stateVersion: 1,
            skillBlob3840b: Buffer.from(packSkillStates([])),
            mlWeightsBlob: Buffer.alloc(548),
            startingFloorBand: band,
            explanationDepth: depthCode,
            todayPlanCompact: {},
            recentFailuresTop8: {},
            updatedAt: nowMs,
          })
          .onConflictDoUpdate({
            target: userEngineStateV3.userId,
            set: {
              startingFloorBand: band,
              explanationDepth: depthCode,
              updatedAt: nowMs,
            },
          });
      } catch {
        // Non-fatal if 0004 migration has not run yet
      }
      return authedJsonResponse(auth, {
        starting_floor_band: band,
        prior,
      });
    }

    if (body.action === "answer_mcq") {
      const result = await ctx.runDiagnosticStep.answerMcq({
        userId: auth.session.userId,
        itemId: body.itemId,
        selectedIndex: body.selectedIndex,
        responseTimeMs: body.responseTimeMs,
        clientEventId: body.clientEventId,
      });
      return authedJsonResponse(auth, result);
    }

    if (body.action === "submit_probe") {
      const limited = await enforceApiRateLimit(
        ctx,
        buildApiRateLimitKey("diagnostic_probe", auth.session.userId),
        20,
      );
      if (limited) return limited;

      const result = await ctx.runDiagnosticStep.submitCodingProbe({
        userId: auth.session.userId,
        probeId: body.probeId,
        sourceCode: body.sourceCode,
        clientEventId: body.clientEventId,
        ...(body.timerSessionId !== undefined ? { timerSessionId: body.timerSessionId } : {}),
        ...(body.elapsedMinutes !== undefined ? { elapsedMinutes: body.elapsedMinutes } : {}),
        ...(body.manualSolved !== undefined ? { manualSolved: body.manualSolved } : {}),
      });
      return authedJsonResponse(auth, result);
    }

    const entitlement = await getUserEntitlement(ctx.db.orm, auth.session.userId);
    const allowedSubskills = new Set<string>();
    let tier1PreviewCount = 0;
    for (const node of ctx.catalog.dag.nodes) {
      const explicitTier = (node as unknown as { tier?: number }).tier;
      const tier = typeof explicitTier === "number" ? explicitTier : 0;
      const isPreview = tier === 1 && tier1PreviewCount < 10;
      if (tier === 1) tier1PreviewCount += 1;
      if (canAccessNodeTier(entitlement.tier, tier, isPreview)) {
        allowedSubskills.add(node.id);
      }
    }

    const result = await ctx.runDiagnosticStep.completeDiagnostic({
      userId: auth.session.userId,
      clientEventId: body.clientEventId,
      allowedSubskills,
      ...(body.skippedDomains !== undefined ? { skippedDomains: body.skippedDomains } : {}),
      ...(body.skipCoding !== undefined ? { skipCoding: body.skipCoding } : {}),
    });
    return authedJsonResponse(auth, result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    const isClientError =
      msg.includes("Unknown") ||
      msg.includes("cooldown") ||
      msg.includes("Invalid") ||
      msg.includes("already");
    if (isClientError) {
      return authedJsonResponse(auth, { error: msg }, 400);
    }
    return serverErrorResponse(req, err, { code: "DIAGNOSTIC_ERROR" });
  }
}
