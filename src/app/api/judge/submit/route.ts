// src/app/api/judge/submit/route.ts — Server-side code & SQL judge + submission recorder.
// Executes all public + hidden cases server-side and NEVER returns expected values, args, or hidden case bodies.
import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { canAccessNodeTier, requiredTierForNodeTier } from "@/domain/engine/entitlements";
import { buildApiRateLimitKey } from "@/infrastructure/auth/rate-limiter";
import { getUserEntitlement } from "@/infrastructure/billing/entitlement-service";
import { judgeSubmissions, timerSessions } from "@/infrastructure/db/schema";
import {
  executeDsaServerJudge,
  executeSqlServerJudge,
  type ServerJudgeSpec,
  type ServerJudgeTestCase,
  resolveJudgeBackend,
} from "@/infrastructure/sandbox/server-judge";
import {
  authedJsonResponse,
  enforceApiRateLimit,
  parseJsonBody,
  requireAuth,
} from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const JudgeSubmitSchema = z
  .object({
    itemId: z.string().min(1).max(200),
    language: z.enum(["python", "cpp", "java", "go", "sql", "core_cs"]),
    code: z.string().max(65_536),
    hintsUsed: z.number().int().min(0).max(10).optional(),
    timerSessionId: z.string().min(1).max(200).optional(),
    selfReportedPassed: z.boolean().optional(),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req, JudgeSubmitSchema);
  if (!parsed.ok) return parsed.response;

  const { itemId, language, code, hintsUsed = 0, timerSessionId, selfReportedPassed } = parsed.data;

  // The tight limit protects code execution. A self-rating runs no code, and sharing the bucket
  // meant a fast review session hit the cap and had ratings recorded as misses.
  const selfRating =
    language === "core_cs" ||
    (selfReportedPassed !== undefined && resolveJudgeBackend().backend === "disabled");
  const limited = await enforceApiRateLimit(
    ctx,
    buildApiRateLimitKey(selfRating ? "self_rating" : "judge_submit", auth.session.userId),
    selfRating ? 300 : 30,
  );
  if (limited) return limited;

  // Validate timerSessionId ownership on server to determine `timed`
  let timed = false;
  let validTimerSessionId: string | null = null;
  if (timerSessionId) {
    const rows = await ctx.db.orm
      .select({ id: timerSessions.id })
      .from(timerSessions)
      .where(
        and(eq(timerSessions.id, timerSessionId), eq(timerSessions.userId, auth.session.userId)),
      )
      .limit(1);
    if (rows.length > 0) {
      timed = true;
      validTimerSessionId = timerSessionId;
    }
  }

  const codeSha256 = crypto.createHash("sha256").update(code).digest("hex");
  const nowMs = ctx.clock.nowMs();

  // 1. SQL drill server-side verification (ephemeral PGlite)
  if (language === "sql") {
    const drill = ctx.catalog.sqlDrills.find((d) => d.id === itemId);
    if (!drill) {
      return NextResponse.json({ error: "SQL drill not found." }, { status: 404 });
    }
    const result = await executeSqlServerJudge({
      schemaSql: drill.schema_sql,
      seedSql: drill.seed_sql,
      expectedRows: drill.expected_rows,
      expectedColumns: drill.expected_columns,
      orderSensitive: drill.order_sensitive,
      userSql: code,
    });

    await ctx.db.orm.insert(judgeSubmissions).values({
      id: ctx.idGen.nextId(),
      userId: auth.session.userId,
      itemId,
      language: "sql",
      verdict: result.verdict,
      passedCases: result.passedCases,
      totalCases: result.totalCases,
      runtimeMs: result.runtimeMs,
      hintsUsed,
      timed,
      timerSessionId: validTimerSessionId,
      codeSha256,
      verified: result.verified,
      failureSummary: result.failureSummary,
      attemptEventId: null,
      createdAt: nowMs,
    });

    return authedJsonResponse(auth, {
      verdict: result.verdict,
      passedCases: result.passedCases,
      totalCases: result.totalCases,
      runtimeMs: result.runtimeMs,
      failureSummary: result.failureSummary,
    });
  }

  // 2. Core CS flashcard recall submission (always unverified -> T3, never T1)
  if (language === "core_cs") {
    const card = ctx.catalog.coreCsCards.find((c) => c.id === itemId);
    if (!card) {
      // Allow user-imported cards as well
      const userCards = await ctx.uow.withTransaction((repos) =>
        repos.userContent.listCards(auth.session.userId),
      );
      if (!userCards.some((c) => c.cardId === itemId)) {
        return NextResponse.json({ error: "Core CS card not found." }, { status: 404 });
      }
    }
    const passed = Boolean(selfReportedPassed);
    const verdict = passed ? "PASS" : "WA";

    await ctx.db.orm.insert(judgeSubmissions).values({
      id: ctx.idGen.nextId(),
      userId: auth.session.userId,
      itemId,
      language: "core_cs",
      verdict,
      passedCases: passed ? 1 : 0,
      totalCases: 1,
      runtimeMs: 0,
      hintsUsed,
      timed,
      timerSessionId: validTimerSessionId,
      codeSha256,
      verified: false,
      failureSummary: passed ? null : "Self-assessed recall miss.",
      attemptEventId: null,
      createdAt: nowMs,
    });

    return authedJsonResponse(auth, {
      verdict,
      passedCases: passed ? 1 : 0,
      totalCases: 1,
      runtimeMs: 0,
      failureSummary: passed ? null : "Self-assessed recall miss.",
    });
  }

  // 3. DSA problem server-side judging
  const dsa = ctx.catalog.dsaProblems.find((p) => p.id === itemId);
  if (!dsa) {
    return NextResponse.json({ error: "DSA problem not found." }, { status: 404 });
  }

  // Entitlement check for DSA node tier
  const entitlement = await getUserEntitlement(ctx.db.orm, auth.session.userId);
  const { userNodes, userEdges } = await ctx.uow.withTransaction(async (repos) => {
    const [nodes, edges] = await Promise.all([
      repos.userContent.listNodes(auth.session.userId),
      repos.userContent.listEdges(auth.session.userId),
    ]);
    return { userNodes: nodes, userEdges: edges };
  });

  const effectiveDag = ctx.catalog.buildEffectiveDag(userNodes, userEdges);
  const nodeList = effectiveDag.nodes;
  const nodeById = new Map(nodeList.map((n) => [n.id, n]));
  const depthMemo = new Map<string, number>();
  const getDepth = (id: string, seen = new Set<string>()): number => {
    if (depthMemo.has(id)) return depthMemo.get(id)!;
    if (seen.has(id)) return 0;
    seen.add(id);
    const node = nodeById.get(id);
    if (!node || node.prerequisites.length === 0) {
      depthMemo.set(id, 0);
      return 0;
    }
    const d = Math.min(
      5,
      1 + Math.max(...node.prerequisites.map((p: string) => getDepth(p, seen))),
    );
    depthMemo.set(id, d);
    return d;
  };

  let tier1PreviewCount = 0;
  let primaryAllowed = false;
  let primaryRequiredTier: "pro" | "elite" | null = null;
  const primarySubskill = dsa.subskills[0];

  for (const node of nodeList) {
    const explicitTier = (node as unknown as { tier?: number }).tier;
    const tier = typeof explicitTier === "number" ? explicitTier : getDepth(node.id);
    const isPreview = tier === 1 && tier1PreviewCount < 10;
    if (tier === 1) tier1PreviewCount++;
    if (node.id === primarySubskill) {
      primaryAllowed = canAccessNodeTier(entitlement.tier, tier, isPreview);
      primaryRequiredTier = primaryAllowed ? null : requiredTierForNodeTier(tier, isPreview);
      break;
    }
  }

  // P1-5: Never fire the tier paywall inside a Starter user's very first drill;
  // let them complete one full loop before gating deeper tiers.
  const isFirstDrillGrace = entitlement.tier === "starter" && entitlement.drillsToday === 0;
  if (!primaryAllowed && !isFirstDrillGrace) {
    return NextResponse.json(
      {
        code: "ENTITLEMENT_REQUIRED",
        requiredTier: primaryRequiredTier ?? "pro",
        message: "Server judging is included in Pro and Elite.",
      },
      { status: 402 },
    );
  }

  const raw = dsa as unknown as {
    judge_spec?: ServerJudgeSpec;
    test_cases?: ServerJudgeTestCase[];
  };

  if (!raw.judge_spec || !Array.isArray(raw.test_cases) || raw.test_cases.length === 0) {
    return NextResponse.json(
      { error: "Automated test harness not available for this item." },
      { status: 404 },
    );
  }

  const result = await executeDsaServerJudge({
    language,
    code,
    spec: raw.judge_spec,
    testCases: raw.test_cases,
  });

  if (result.verdict === "UNCONFIGURED" && result.unsupportedLanguage) {
    // The judge works, it just cannot run this language. Nothing is recorded: a refusal is not a
    // submission, and it must not be stored as a miss the learner never made.
    return NextResponse.json(
      {
        code: "SANDBOX_LANGUAGE_UNSUPPORTED",
        error: result.failureSummary ?? "This deployment cannot run that language.",
        languages: ["python", "sql"],
      },
      { status: 503 },
    );
  }

  if (result.verdict === "UNCONFIGURED") {
    // No code sandbox on this deployment. A plain submit cannot be judged, so it stays a hard
    // refusal: nothing is ever recorded as a pass that nobody ran. But the learner can still be
    // asked for their own assessment, and that has to be recorded somewhere or /api/attempts
    // reads the missing submission as a miss they never made. So a self-assessment is stored as
    // an unverified submission - the same shape the Core CS recall path already uses - and it can
    // only ever be T3 evidence, never a verified pass.
    if (selfReportedPassed === undefined) {
      return NextResponse.json(
        {
          code: "SANDBOX_NOT_CONFIGURED",
          error: "Server judging is not set up on this deployment.",
        },
        { status: 503 },
      );
    }
    const selfVerdict = selfReportedPassed ? "PASS" : "WA";
    await ctx.db.orm.insert(judgeSubmissions).values({
      id: ctx.idGen.nextId(),
      userId: auth.session.userId,
      itemId,
      language,
      verdict: selfVerdict,
      passedCases: selfReportedPassed ? 1 : 0,
      totalCases: 1,
      runtimeMs: 0,
      hintsUsed,
      timed,
      timerSessionId: validTimerSessionId,
      codeSha256,
      verified: false,
      failureSummary: selfReportedPassed
        ? "Self-assessed. No code was run or verified on this deployment."
        : "Self-assessed miss. No code was run on this deployment.",
      attemptEventId: null,
      createdAt: nowMs,
    });
    return authedJsonResponse(auth, {
      verdict: selfVerdict,
      passedCases: selfReportedPassed ? 1 : 0,
      totalCases: 1,
      runtimeMs: 0,
      failureSummary: selfReportedPassed
        ? "Self-assessed. No code was run or verified on this deployment."
        : "Self-assessed miss.",
      selfAssessed: true,
      verified: false,
    });
  }

  await ctx.db.orm.insert(judgeSubmissions).values({
    id: ctx.idGen.nextId(),
    userId: auth.session.userId,
    itemId,
    language,
    verdict: result.verdict,
    passedCases: result.passedCases,
    totalCases: result.totalCases,
    runtimeMs: result.runtimeMs,
    hintsUsed,
    timed,
    timerSessionId: validTimerSessionId,
    codeSha256,
    verified: result.verified,
    failureSummary: result.failureSummary,
    attemptEventId: null,
    createdAt: nowMs,
  });

  return authedJsonResponse(auth, {
    verdict: result.verdict,
    passedCases: result.passedCases,
    totalCases: result.totalCases,
    runtimeMs: result.runtimeMs,
    failureSummary: result.failureSummary,
  });
}
