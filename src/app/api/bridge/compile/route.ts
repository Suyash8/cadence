import { NextResponse } from "next/server";
import { z } from "zod";
import { compileChoppedFreePrompt } from "@/domain/engine/chopped-free-prompt";
import { buildApiRateLimitKey } from "@/infrastructure/auth/rate-limiter";
import {
  getUserEntitlement,
  tryConsumeAiQuota,
} from "@/infrastructure/billing/entitlement-service";
import {
  authedJsonResponse,
  enforceApiRateLimit,
  parseJsonBody,
  requireAuth,
} from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const CompileBridgeBodySchema = z
  .object({
    trigger: z
      .enum([
        "LOW_INVENTORY",
        "MATERIAL_EXHAUSTED",
        "LEVEL_BELOW_FLOOR",
        "ANOMALOUS_PROFILE",
        "UNCOVERED_TOPIC",
      ])
      .optional(),
    scope: z.string().min(1).max(200).optional(),
    topicQuery: z.string().min(1).max(200).optional(),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const limited = await enforceApiRateLimit(
    ctx,
    buildApiRateLimitKey("bridge_compile", auth.session.userId),
    30,
  );
  if (limited) return limited;

  const parsed = await parseJsonBody(req, CompileBridgeBodySchema);
  if (!parsed.ok) return parsed.response;

  // BUG-06: Gate legacy /api/bridge/compile so Starter users cannot extract proprietary system prompts
  const entitlement = await getUserEntitlement(ctx.db.orm, auth.session.userId);
  if (entitlement.tier === "starter") {
    const quota = await tryConsumeAiQuota(
      ctx.db.orm,
      auth.session.userId,
      "chopped",
      entitlement.choppedPromptsLimit,
    );
    if (!quota.allowed) {
      return NextResponse.json(
        {
          code: "ENTITLEMENT_REQUIRED",
          requiredTier: "pro",
          message:
            "You have used your 2 monthly Starter study prompts. Upgrade to Pro for full AI Bridge & 40 Direct AI generations/month.",
          upgradeUrl: "/pricing",
        },
        { status: 402 },
      );
    }
    const nowMs = ctx.clock.nowMs();
    const promptId = `chopped_${nowMs}`;
    try {
      await ctx.uow.withTransaction(async (repos) => {
        await repos.bridge.upsertRequest(auth.session.userId, {
          prompt_id: promptId,
          trigger: parsed.data.trigger ?? "UNCOVERED_TOPIC",
          scope: parsed.data.topicQuery ?? parsed.data.scope ?? "Core DSA",
          status: "open",
          created_at: nowMs,
          expires_at: nowMs + 7 * 86_400_000,
          dismissed_at: null,
        });
      });
    } catch {
      // Non-blocking
    }
    const prompt = compileChoppedFreePrompt({
      topicName: parsed.data.topicQuery ?? parsed.data.scope ?? "Core DSA",
      targetLanguage: "python",
      difficultyLabel: "medium",
    });
    return authedJsonResponse(auth, {
      request: { prompt_id: promptId },
      promptId,
      mode: "chopped_free",
      prompt,
      remainingThisMonth: Math.max(0, entitlement.choppedPromptsLimit - quota.usedAfter),
    });
  }

  try {
    const b = parsed.data;
    const compiled = await ctx.compileBridgePrompt.compile({
      userId: auth.session.userId,
      ...(b.trigger !== undefined ? { trigger: b.trigger } : {}),
      ...(b.scope !== undefined ? { scope: b.scope } : {}),
      ...(b.topicQuery !== undefined ? { topicQuery: b.topicQuery } : {}),
    });
    return authedJsonResponse(auth, compiled);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    const isClientError =
      msg.includes("Unknown") || msg.includes("Invalid") || msg.includes("required");
    if (isClientError) {
      return authedJsonResponse(auth, { error: msg }, 400);
    }
    console.error("bridge/compile failed:", err);
    return authedJsonResponse(auth, { error: "Internal server error." }, 500);
  }
}
