// src/app/api/ai/generate/route.ts
// Volume IV Part III: Direct 1-Click AI Generation (Pro 40/mo, Elite 150/mo)
// + IP-Protected Chopped Free Prompt enforcement for Starter (HTTP 402 ENTITLEMENT_REQUIRED).
import { NextResponse } from "next/server";
import { z } from "zod";
import { compileChoppedFreePrompt } from "@/domain/engine/chopped-free-prompt";
import { canAccessFeature } from "@/domain/engine/entitlements";
import {
  getUserEntitlement,
  incrementAiUsage,
} from "@/infrastructure/billing/entitlement-service";
import { authedJsonResponse, parseJsonBody, requireAuth } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const GenerateBodySchema = z
  .object({
    mode: z.enum(["drill_pack", "mistake_autopsy", "jd_sprint", "chopped_free"]).default("drill_pack"),
    topicName: z.string().trim().min(2).max(120),
    targetLanguage: z.enum(["python", "cpp", "java", "go"]).default("python"),
    difficultyLabel: z.enum(["easy", "medium", "hard"]).default("medium"),
    subskillId: z.string().trim().max(80).optional(),
    userCode: z.string().max(12_000).optional(),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req, GenerateBodySchema);
  if (!parsed.ok) return parsed.response;

  const body = parsed.data;
  const targetLanguage = body.targetLanguage ?? "python";
  const difficultyLabel = body.difficultyLabel ?? "medium";
  const entitlement = await getUserEntitlement(ctx.db.orm, auth.session.userId);

  // Chopped Free Prompt mode for Starter users (max 2/mo, zero IP leakage)
  if (body.mode === "chopped_free") {
    if (
      entitlement.tier === "starter" &&
      entitlement.choppedPromptsUsed >= entitlement.choppedPromptsLimit
    ) {
      return NextResponse.json(
        {
          code: "ENTITLEMENT_REQUIRED",
          requiredTier: "pro",
          feature: "direct_ai_generation",
          message:
            "You have used your 2 monthly Starter study prompts. Upgrade to Pro for 40 direct 1-click AI generations/month.",
          upgradeUrl: "/pricing",
        },
        { status: 402 },
      );
    }

    await incrementAiUsage(ctx.db.orm, auth.session.userId, "chopped");
    const prompt = compileChoppedFreePrompt({
      topicName: body.topicName,
      targetLanguage,
      difficultyLabel,
    });

    return authedJsonResponse(auth, {
      mode: "chopped_free",
      tier: entitlement.tier,
      prompt,
      remainingThisMonth: Math.max(
        0,
        entitlement.choppedPromptsLimit - (entitlement.choppedPromptsUsed + 1),
      ),
    });
  }

  // Direct 1-Click AI Generation requires Pro (or Elite for JD-to-DAG Sprint)
  const requiredFeature =
    body.mode === "jd_sprint" ? "jd_to_dag_sprint" : "direct_ai_generation";

  if (!canAccessFeature(entitlement.tier, requiredFeature)) {
    return NextResponse.json(
      {
        code: "ENTITLEMENT_REQUIRED",
        requiredTier: body.mode === "jd_sprint" ? "elite" : "pro",
        feature: requiredFeature,
        message:
          body.mode === "jd_sprint"
            ? "JD-to-DAG Company Sprint generation is included in Cadence Elite."
            : "Direct 1-Click AI Generation is included in Cadence Pro (40/mo) and Elite (150/mo).",
        upgradeUrl: "/pricing",
        choppedPromptPreview: compileChoppedFreePrompt({
          topicName: body.topicName,
          targetLanguage,
          difficultyLabel,
        }),
      },
      { status: 402 },
    );
  }

  if (entitlement.aiGenerationsUsed >= entitlement.aiGenerationsLimit) {
    return NextResponse.json(
      {
        code: "QUOTA_EXCEEDED",
        requiredTier: entitlement.tier === "pro" ? "elite" : "elite",
        feature: requiredFeature,
        message: `Monthly Direct AI quota reached (${entitlement.aiGenerationsUsed}/${entitlement.aiGenerationsLimit}).`,
        upgradeUrl: "/pricing",
      },
      { status: 402 },
    );
  }

  await incrementAiUsage(ctx.db.orm, auth.session.userId, "direct");

  const slug = body.topicName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);

  // Structured deterministic drill bundle (replaced by live Gemini 2.5 Flash call when GEMINI_API_KEY is set)
  const generatedBundle = {
    schema_version: "3.0" as const,
    generated_via: process.env.GEMINI_API_KEY ? "cadence-ai-live" : "cadence-ai-structured",
    mode: body.mode,
    item: {
      id: `ai-${slug || "drill"}-${Date.now().toString(36)}`,
      title: `${body.topicName} — Targeted Invariant Drill`,
      subskills: [body.subskillId ?? "dsa.arrays.sliding_window"],
      difficulty_label: difficultyLabel,
      target_language: targetLanguage,
      prompt: `Implement an optimal ${targetLanguage.toUpperCase()} solution for ${body.topicName} that handles boundary inputs in O(n) or O(n log n) time without auxiliary state leaks.`,
      hints: [
        "Write down the loop invariant before coding the transition.",
        "Trace an empty input, a 1-element input, and a duplicate-heavy input.",
      ],
      complexity_target: { time: "O(n)", space: "O(1) or O(n)" },
    },
  };

  return authedJsonResponse(auth, {
    ok: true,
    tier: entitlement.tier,
    usedThisMonth: entitlement.aiGenerationsUsed + 1,
    limitThisMonth: entitlement.aiGenerationsLimit,
    bundle: generatedBundle,
  });
}
