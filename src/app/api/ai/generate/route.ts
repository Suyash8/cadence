// src/app/api/ai/generate/route.ts
// BUG-05, BUG-07, BUG-08: Real Gemini 2.5 Flash structured JSON generation + 1-retry Zod auto-repair,
// atomic monthly quota reservation/refund, workspace DB persistence, and zero free-bypass preview on 402.
import { eq } from "drizzle-orm";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { compileChoppedFreePrompt } from "@/domain/engine/chopped-free-prompt";
import { canAccessFeature } from "@/domain/engine/entitlements";
import { createAiProvider, type AiProvider } from "@/infrastructure/ai/provider";
import {
  getUserEntitlement,
  refundAiQuota,
  tryConsumeAiQuota,
} from "@/infrastructure/billing/entitlement-service";
import { userContentEdges, userContentItems, userContentNodes } from "@/infrastructure/db/schema";
import { ContentBundleV2Schema } from "@/lib/schemas/content-v3";
import {
  assembleStatement,
  buildFactsBlock,
  checkDrillSelfConsistency,
  deriveDrillFacts,
} from "@/domain/engine/drill-facts";
import { executeDsaServerJudge, resolveJudgeBackend } from "@/infrastructure/sandbox/server-judge";
import { authedJsonResponse, parseJsonBody, requireAuth } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const GenerateBodySchema = z
  .object({
    mode: z
      .enum(["drill_pack", "mistake_autopsy", "jd_sprint", "chopped_free"])
      .default("drill_pack"),
    topicName: z.string().trim().min(2).max(120),
    targetLanguage: z.enum(["python", "cpp", "java", "go"]).default("python"),
    difficultyLabel: z.enum(["easy", "medium", "hard"]).default("medium"),
    subskillId: z.string().trim().max(80).optional(),
    userCode: z.string().max(12_000).optional(),
    jobDescription: z.string().trim().min(40).max(8000).optional(),
  })
  .strict();

const GeneratedDrillSchema = z.object({
  title: z.string().min(3).max(200),
  prompt: z.string().min(20).max(8000),
  hints: z.array(z.string().min(3).max(1200)).min(1).max(5),
  archetype: z.string().min(2).max(80).default("ai_generated"),
  difficulty_elo: z.number().int().min(800).max(2400).default(1400),
  par_minutes: z.number().int().min(5).max(90).default(20),
  complexity_target: z
    .object({
      time: z.string().min(1).max(200),
      space: z.string().min(1).max(200),
    })
    .default({ time: "O(n)", space: "O(n)" }),
  test_cases: z
    .array(
      z.object({
        id: z.string().min(1),
        input_json: z.string().min(1),
        expected_json: z.string().min(1),
        is_sample: z.boolean().default(true),
        failure_diagnosis: z.string().min(4).max(200).optional(),
      }),
    )
    .min(1),
  // Generation-only, stripped at the response boundary and never part of the bundle: the entry
  // function and a solution the generator claims passes its own cases. Only asked for when a judge
  // is configured; without one there is nothing to execute them with.
  entry_fn: z.string().min(1).max(64).optional(),
  reference_solution: z.string().min(10).max(20_000).optional(),
  // Company Sprint only: what to prioritise this week. Accepts plain strings or {reason}.
  plan_hints: z
    .array(z.union([z.string().min(8).max(240), z.object({ reason: z.string().min(8).max(240) })]))
    .max(6)
    .optional(),
});

async function callAiStructured(
  provider: AiProvider,
  systemPrompt: string,
  userPrompt: string,
): Promise<{ ok: boolean; parsed?: z.infer<typeof GeneratedDrillSchema>; rawText?: string }> {
  const res = await provider.generate({
    systemPrompt,
    userPrompt,
    jsonMode: true,
    temperature: 0.35,
    timeoutMs: 25_000,
  });
  if (!res.ok || !res.text) return { ok: false };
  try {
    const rawObj = JSON.parse(res.text);
    const validated = GeneratedDrillSchema.safeParse(rawObj);
    if (validated.success) return { ok: true, parsed: validated.data, rawText: res.text };
    return { ok: false, rawText: res.text };
  } catch {
    return { ok: false, rawText: res.text };
  }
}

/**
 * Layer 3 of the generation gate: run the generator's own reference solution against the drill's
 * own cases. Only reachable where a judge backend exists; with none configured the caller skips it
 * entirely rather than pretending to check. Returns the failure summary, or null when the solution
 * passes (or when the model returned nothing to run).
 */
async function judgeReferenceSolution(
  candidate: {
    entry_fn?: string | undefined;
    reference_solution?: string | undefined;
    test_cases: ReadonlyArray<{ id: string; input_json: string; expected_json: string }>;
  },
  facts: ReturnType<typeof deriveDrillFacts>,
  language: "python" | "cpp" | "java" | "go",
): Promise<string | null> {
  const entryFn = candidate.entry_fn?.trim();
  const code = candidate.reference_solution;
  if (!entryFn || !code || facts.runnableCases.length === 0) return null;

  const spec = { entry_fn: entryFn, time_limit_ms: 4000 };

  // A named case can describe positional arguments (the names are labels for them) or one object
  // argument. Try the positional reading first, then the object reading, so a drill is only called
  // inconsistent when its own solution fails both.
  const readings: Array<Array<{ name: string; args: unknown[]; expected: unknown }>> = [
    facts.runnableCases.map((c) => ({
      name: c.id,
      args: c.named ? Object.values(c.named) : c.args,
      expected: c.expected,
    })),
  ];
  if (facts.runnableCases.some((c) => c.named)) {
    readings.push(
      facts.runnableCases.map((c) => ({
        name: c.id,
        args: c.named ? [c.named] : c.args,
        expected: c.expected,
      })),
    );
  }

  let lastFailure: string | null = null;
  for (const testCases of readings) {
    const result = await executeDsaServerJudge({ language, code, spec, testCases });
    if (result.verdict === "PASS" || result.verdict === "UNCONFIGURED") return null;
    lastFailure =
      result.failureSummary ?? `The reference solution failed its own cases (${result.verdict}).`;
  }

  return `The generator's reference solution does not pass its own test cases: ${lastFailure}`;
}

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req, GenerateBodySchema);
  if (!parsed.ok) return parsed.response;

  const body = parsed.data;
  const mode = body.mode ?? "drill_pack";
  const targetLanguage = body.targetLanguage ?? "python";
  const difficultyLabel = body.difficultyLabel ?? "medium";
  const entitlement = await getUserEntitlement(ctx.db.orm, auth.session.userId);

  // Chopped Free Prompt mode for Starter users (atomic 2/month UTC cap, zero IP leakage)
  if (mode === "chopped_free") {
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
          feature: "direct_ai_generation",
          message:
            "You have used your 2 monthly Starter study prompts. Pro includes 40 generated drills a month.",
          upgradeUrl: "/pricing",
        },
        { status: 402 },
      );
    }

    const prompt = compileChoppedFreePrompt({
      topicName: body.topicName,
      targetLanguage,
      difficultyLabel,
    });

    return authedJsonResponse(auth, {
      mode: "chopped_free",
      tier: entitlement.tier,
      prompt,
      remainingThisMonth: Math.max(0, entitlement.choppedPromptsLimit - quota.usedAfter),
    });
  }

  // Direct 1-Click AI Generation requires Pro (or Elite for JD-to-DAG Sprint)
  const requiredFeature =
    body.mode === "jd_sprint"
      ? "jd_to_dag_sprint"
      : body.mode === "mistake_autopsy"
        ? "ai_mistake_autopsy"
        : "direct_ai_generation";

  if (!canAccessFeature(entitlement.tier, requiredFeature)) {
    // BUG-07: Never leak choppedPromptPreview for free on 402
    return NextResponse.json(
      {
        code: "ENTITLEMENT_REQUIRED",
        requiredTier: body.mode === "jd_sprint" ? "elite" : "pro",
        feature: requiredFeature,
        message:
          body.mode === "jd_sprint"
            ? "Company sprints are included in Elite, 150 generated drills a month."
            : body.mode === "mistake_autopsy"
              ? "Mistake autopsies are included in Pro, 40 a month, and Elite, 150 a month."
              : "Generated drills are included in Pro, 40 a month, and Elite, 150 a month.",
        upgradeUrl: "/pricing",
      },
      { status: 402 },
    );
  }

  // BUG-07 & BUG-08: Atomic monthly quota reservation before LLM call
  const aiProvider = createAiProvider();
  if (!aiProvider) {
    return NextResponse.json(
      {
        code: "AI_NOT_CONFIGURED",
        error: "Generation is not set up on this deployment. No quota was used.",
      },
      { status: 503 },
    );
  }

  if (body.mode === "jd_sprint" && !body.jobDescription) {
    return NextResponse.json(
      {
        code: "JD_REQUIRED",
        message:
          "A company sprint needs a job description of at least 40 characters. No quota was used.",
      },
      { status: 400 },
    );
  }

  const slug = body.topicName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
  const itemId = `ai-${slug || "drill"}-${Date.now().toString(36)}`;

  // Resolve target skill against effective DAG BEFORE charging monthly quota.
  const [userNodes, userEdges] = await Promise.all([
    ctx.db.orm
      .select()
      .from(userContentNodes)
      .where(eq(userContentNodes.userId, auth.session.userId)),
    ctx.db.orm
      .select()
      .from(userContentEdges)
      .where(eq(userContentEdges.userId, auth.session.userId)),
  ]);
  const effectiveDag = ctx.catalog.buildEffectiveDag(userNodes, userEdges);
  let resolvedSubskillId: string | null = null;
  if (body.subskillId) {
    const exact = effectiveDag.nodes.find((n) => n.id === body.subskillId);
    if (exact) resolvedSubskillId = exact.id;
  } else {
    const needle = body.topicName.trim().toLowerCase();
    const match =
      effectiveDag.nodes.find((n) => n.id.toLowerCase() === needle) ??
      effectiveDag.nodes.find((n) => n.name.toLowerCase() === needle) ??
      effectiveDag.nodes.find((n) => n.aliases.some((a) => a.toLowerCase() === needle));
    if (match) resolvedSubskillId = match.id;
  }
  if (!resolvedSubskillId) {
    return NextResponse.json(
      {
        code: "SKILL_REQUIRED",
        message: "Choose the skill this drill belongs to. No quota was used.",
      },
      { status: 400 },
    );
  }
  const subskillId = resolvedSubskillId;
  const skillNameForPrompt =
    effectiveDag.nodes.find((n) => n.id === subskillId)?.name ?? body.topicName;

  const quota = await tryConsumeAiQuota(
    ctx.db.orm,
    auth.session.userId,
    "direct",
    entitlement.aiGenerationsLimit,
  );
  if (!quota.allowed) {
    return NextResponse.json(
      {
        code: "QUOTA_EXCEEDED",
        requiredTier: "elite",
        feature: requiredFeature,
        message: `You have used all ${entitlement.aiGenerationsLimit} generated drills this month.`,
        upgradeUrl: "/pricing",
      },
      { status: 402 },
    );
  }

  const judgeBackend = resolveJudgeBackend();
  // url only exists for the piston and remote_http backends; the wasm backend runs in-process and
  // has none by design, so requiring one would skip the reference-solution check on the only
  // backend a host-less deployment can have.
  const judgeConfigured = judgeBackend.backend !== "disabled";
  const sysPrompt =
    'You are Cadence Labs interview curriculum generator. Return ONLY valid JSON matching {"title": string, "prompt": string, "hints": string[], "archetype": string, "difficulty_elo": integer, "par_minutes": integer, "complexity_target": {"time": string, "space": string}, "test_cases": [{"id": string, "input_json": string, "expected_json": string, "is_sample": boolean}]}. Include at least 2 worked test_cases, keep each hint under 300 characters, keep the title under 90 characters, keep par_minutes between 10 and 45, and keep complexity_target.time / space concise (e.g. "O(n log n)").' +
    (body.mode === "mistake_autopsy"
      ? " Honesty rule: never state, quote, or invent learner code, a submission, a LeetCode problem number, or an attempt unless the learner code is quoted verbatim in the input. When no learner code is supplied, say in the prompt that no code was submitted and reason only from the stated miss."
      : "") +
    (body.mode === "jd_sprint"
      ? ' Also return "plan_hints": an array of 2 to 4 short strings (each under 200 characters) naming what to prioritise this week, ordered most important first.'
      : "") +
    // Only asked for when there is something to run them with. Both fields stay inside this route:
    // they are stripped before the bundle is built and never reach the client.
    (judgeConfigured
      ? ' Also return "entry_fn": the name of the function your test cases call, and "reference_solution": a complete solution that defines that function and passes every test case you returned.'
      : "");
  const truncatedCode = body.userCode ? body.userCode.slice(0, 8000) : "";
  const userPrompt =
    body.mode === "mistake_autopsy"
      ? truncatedCode
        ? `Create a mistake autopsy & targeted fix drill for topic "${body.topicName}" (${difficultyLabel}, ${targetLanguage}). The learner submitted the code below and it failed. Diagnose the actual defect in THIS code and design a drill that fixes that defect.\n\nLearner code:\n${truncatedCode}`
        : `Create a mistake autopsy & targeted fix drill for topic "${body.topicName}" (${difficultyLabel}, ${targetLanguage}). No learner code was submitted: this miss is a recall gap the learner hit while self-testing on that topic. Do not invent code, a submission, a problem number, or an attempt, and do not describe "their solution". State plainly in the drill prompt that no code was submitted, and reason only from the topic and the recall gap.`
      : body.mode === "jd_sprint"
        ? `Given this target role "${body.topicName}" and job description below, design a focused 30-day technical interview sprint plan and one flagship coding drill (${difficultyLabel}, ${targetLanguage}). Include 2 worked examples, key architecture trade-offs, and 2 concise progressive hints (each under 250 characters). Keep complexity_target.time and space short (e.g. "O(n log n)").\n\nJob description:\n${body.jobDescription ?? ""}`
        : `Create one self-contained ${difficultyLabel} coding drill on "${body.topicName}" (${subskillId}) in ${targetLanguage} with 2 worked examples, constraints, and 2 concise progressive hints.`;

  let llmRes = await callAiStructured(aiProvider, sysPrompt, userPrompt);
  // 1 automatic Zod repair retry without double-charging quota
  if (!llmRes.ok && llmRes.rawText) {
    llmRes = await callAiStructured(
      aiProvider,
      sysPrompt,
      `Repair this invalid JSON to strictly match the required schema:\n${llmRes.rawText.slice(0, 4000)}`,
    );
  }
  if (!llmRes.ok || !llmRes.parsed) {
    await refundAiQuota(ctx.db.orm, auth.session.userId, "direct");
    return NextResponse.json(
      { error: "AI generation upstream failed. Your monthly quota was refunded." },
      { status: 502 },
    );
  }
  let candidate = llmRes.parsed;
  const generatedVia = `${aiProvider.name}:${aiProvider.model}`;

  // A generated drill has to agree with itself before the learner sees it. The statement is checked
  // against the cases it will be graded on, and where a judge exists the generator's own reference
  // solution is run against those cases. One regeneration with the problems quoted, then an honest
  // refusal with the quota refunded: an inconsistent drill is never shown.
  const inspect = async (
    data: typeof candidate,
  ): Promise<{ facts: ReturnType<typeof deriveDrillFacts>; issues: string[] }> => {
    const facts = deriveDrillFacts(data.test_cases);
    const issues = checkDrillSelfConsistency({
      statement: data.prompt,
      testCases: data.test_cases,
      facts,
    });
    if (judgeConfigured) {
      const failure = await judgeReferenceSolution(data, facts, targetLanguage);
      if (failure) issues.push(failure);
    }
    return { facts, issues };
  };

  let { facts, issues: consistencyIssues } = await inspect(candidate);
  if (consistencyIssues.length > 0) {
    const repairPrompt = [
      "Rewrite this drill so that it agrees with itself. Fix every problem below and keep the JSON shape identical:",
      ...consistencyIssues.map((issue) => `- ${issue}`),
      "",
      "Current output:",
      JSON.stringify(candidate).slice(0, 6000),
    ].join("\n");
    const retry = await callAiStructured(aiProvider, sysPrompt, repairPrompt);
    if (retry.ok && retry.parsed) {
      candidate = retry.parsed;
      ({ facts, issues: consistencyIssues } = await inspect(candidate));
    }
  }

  if (consistencyIssues.length > 0) {
    await refundAiQuota(ctx.db.orm, auth.session.userId, "direct");
    const requestId = req.headers.get("x-request-id")?.trim() || crypto.randomUUID();
    console.error(
      JSON.stringify({
        level: "error",
        requestId,
        path: "/api/ai/generate",
        code: "AI_DRILL_INCONSISTENT",
        issues: consistencyIssues,
        timestamp: new Date().toISOString(),
      }),
    );
    return NextResponse.json(
      {
        code: "AI_DRILL_INCONSISTENT",
        error:
          "The generator produced a drill that contradicts its own test cases. Your monthly quota was refunded.",
        issues: consistencyIssues,
        requestId,
      },
      { status: 502 },
    );
  }

  // Repair the model's fields into the bundle schema's limits instead of discarding a whole
  // generation: one over-long title must never throw away the drill the learner paid for.
  const titleClipped = candidate.title.trim().slice(0, 96);
  const safeTitle =
    titleClipped.length >= 4 ? titleClipped : `${skillNameForPrompt} drill`.slice(0, 96);
  const statementRaw = candidate.prompt.trim();
  // The learner-facing statement is the model's prose without its input definitions, plus the
  // Inputs and Example blocks built from the cases. The parts that must be true come from the
  // cases, so a mislabel in the prose cannot survive into them.
  const safeStatement = assembleStatement(
    statementRaw.length >= 24
      ? statementRaw
      : `${statementRaw} Solve the problem described in the title.`,
    facts,
  ).slice(0, 4000);
  const factsBlock = buildFactsBlock(facts);
  const constraints = [
    ...(factsBlock.constraint ? [factsBlock.constraint] : []),
    `Time target: ${candidate.complexity_target.time}`,
    `Space target: ${candidate.complexity_target.space}`,
  ];
  const safeArchetype = (candidate.archetype.trim() || "ai_generated").slice(0, 64);
  const safeElo = Math.min(2400, Math.max(800, candidate.difficulty_elo));
  const safeParMinutes = Math.min(45, Math.max(5, candidate.par_minutes));

  // Company Sprint promises "2-4 plan_hints + tailored drills", so the bundle always carries
  // 2 to 4 hints: the model's own reasons first, topped up from the chosen skill and role.
  const sprintHintReasons =
    body.mode === "jd_sprint"
      ? [
          ...(candidate.plan_hints ?? [])
            .map((h) => (typeof h === "string" ? h : h.reason).trim())
            .filter((r) => r.length >= 8),
          `Prioritise ${subskillId.replace(/_/g, " ")} this week: it is the flagship drill for the ${body.topicName} role.`,
          "Re-run the flagship drill until it passes with no hints, then re-time it under par.",
        ]
      : [];
  const planHints = sprintHintReasons.slice(0, 4).map((reason, i) => ({
    id: `ph-${slug || "sprint"}-${i + 1}`,
    subskill_id: subskillId,
    priority_multiplier: [1.6, 1.4, 1.25, 1.15][i] ?? 1.1,
    expires_in_days: 30,
    reason: reason.slice(0, 240),
  }));

  const bundleCandidate = {
    bundle_version: 2 as const,
    prompt_id: itemId,
    micro_lessons: [],
    dsa_problems: [
      {
        id: itemId,
        skill_id: subskillId,
        tier: 2,
        archetype: safeArchetype,
        difficulty_elo: safeElo,
        par_minutes: safeParMinutes,
        title: safeTitle,
        statement_md: safeStatement,
        constraints,
        test_cases: candidate.test_cases,
      },
    ],
    sql_drills: [],
    core_cs_cards: [],
    nodes: [],
    plan_hints: planHints,
  };

  const validatedBundle = ContentBundleV2Schema.safeParse(bundleCandidate);
  if (!validatedBundle.success) {
    await refundAiQuota(ctx.db.orm, auth.session.userId, "direct");
    const requestId = req.headers.get("x-request-id")?.trim() || crypto.randomUUID();
    const issues = validatedBundle.error.issues.map(
      (i) => `${i.path.join(".") || "$"}: ${i.message}`,
    );
    console.error(
      JSON.stringify({
        level: "error",
        requestId,
        path: "/api/ai/generate",
        code: "AI_OUTPUT_INVALID",
        issues,
        timestamp: new Date().toISOString(),
      }),
    );
    return NextResponse.json(
      {
        code: "AI_OUTPUT_INVALID",
        error: "The model's output did not pass validation. Your monthly quota was refunded.",
        issues,
        requestId,
      },
      { status: 502 },
    );
  }

  // Persist generated item directly into user's workspace catalog with stable ---HINTS--- separator
  let persisted = false;
  try {
    await ctx.db.orm
      .insert(userContentItems)
      .values({
        userId: auth.session.userId,
        itemId,
        domain: "dsa",
        title: safeTitle,
        url: null,
        subskills: [subskillId],
        archetype: safeArchetype,
        difficultyElo: safeElo,
        parMinutes: safeParMinutes,
        tags: [mode, difficultyLabel, "ai_generated"],
        notes: `${safeStatement}\n\n### Complexity Target\n${constraints.map((c) => `- ${c}`).join("\n")}\n\n---HINTS---\n${candidate.hints.map((h, i) => `${i + 1}. ${h}`).join("\n")}`,
        createdAt: Date.now(),
      })
      .onConflictDoNothing();
    persisted = true;
  } catch {
    // Non-blocking if user_content_items table is unavailable in a test stub
  }

  return authedJsonResponse(auth, {
    ok: true,
    tier: entitlement.tier,
    usedThisMonth: quota.usedAfter,
    limitThisMonth: entitlement.aiGenerationsLimit,
    persistedItemId: persisted ? itemId : null,
    generatedVia,
    mode: body.mode,
    hints: candidate.hints,
    complexity_target: candidate.complexity_target,
    bundle: validatedBundle.data,
  });
}
