// src/app/api/judge/route.ts — Public test case metadata for local practice debugging ONLY.
// Hidden test cases and their expected values NEVER leave the server.
import { NextResponse } from "next/server";
import { z } from "zod";
import { canAccessNodeTier, requiredTierForNodeTier } from "@/domain/engine/entitlements";
import { buildApiRateLimitKey } from "@/infrastructure/auth/rate-limiter";
import { getUserEntitlement } from "@/infrastructure/billing/entitlement-service";
import {
  authedJsonResponse,
  enforceApiRateLimit,
  parseJsonBody,
  requireAuth,
} from "../_lib/http";
import { resolveAppContext } from "../_lib/runtime";

const JudgeFetchSchema = z.object({
  itemId: z.string().min(1).max(200),
});

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const limited = await enforceApiRateLimit(
    ctx,
    buildApiRateLimitKey("judge_fetch", auth.session.userId),
    60,
  );
  if (limited) return limited;

  const parsed = await parseJsonBody(req, JudgeFetchSchema);
  if (!parsed.ok) return parsed.response;

  const dsa = ctx.catalog.dsaProblems.find((p) => p.id === parsed.data.itemId);
  if (!dsa) {
    return NextResponse.json({ error: "DSA problem not found." }, { status: 404 });
  }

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

  if (!primaryAllowed) {
    return NextResponse.json(
      {
        code: "ENTITLEMENT_REQUIRED",
        requiredTier: primaryRequiredTier ?? "pro",
        message: "Upgrade to unlock full automated judging for this tier.",
      },
      { status: 402 },
    );
  }

  const raw = dsa as unknown as {
    judge_spec?: { entry_fn: string; comparator?: string };
    test_cases?: Array<{
      name: string;
      args?: unknown[];
      input?: string;
      expected: unknown;
      visibility?: "public" | "hidden";
    }>;
  };

  if (!raw.judge_spec || !Array.isArray(raw.test_cases) || raw.test_cases.length === 0) {
    return NextResponse.json(
      { error: "Automated test harness not available for this item." },
      { status: 404 },
    );
  }

  // Strictly strip all hidden cases at the serialization boundary.
  // Hidden expected values and hidden args never leave the server.
  const publicCases = raw.test_cases
    .filter((tc) => tc.visibility !== "hidden")
    .map((tc) => ({
      name: tc.name,
      ...(tc.input !== undefined ? { input: tc.input } : {}),
      ...(tc.args !== undefined ? { args: tc.args } : {}),
      visibility: "public" as const,
    }));

  const hiddenCaseCount = raw.test_cases.filter((tc) => tc.visibility === "hidden").length;

  return authedJsonResponse(auth, {
    itemId: dsa.id,
    judge_spec: raw.judge_spec,
    test_cases: publicCases,
    hiddenCaseCount,
  });
}
