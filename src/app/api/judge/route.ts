// src/app/api/judge/route.ts — Public test case metadata for local practice debugging ONLY.
// Hidden test cases and their expected values NEVER leave the server.
import { z } from "zod";
import { resolveNodeAccess } from "@/domain/engine/entitlements";
import { buildApiRateLimitKey } from "@/infrastructure/auth/rate-limiter";
import { getUserEntitlement } from "@/infrastructure/billing/entitlement-service";
import {
  authedJsonResponse,
  enforceApiRateLimit,
  parseJsonBody,
  requireAuth,
  jsonResponse,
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
    return jsonResponse({ error: "DSA problem not found." }, 404);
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
  const access = resolveNodeAccess(nodeList, entitlement.tier).get(dsa.subskills[0] ?? "");
  const primaryAllowed = access !== undefined && !access.locked;
  const primaryRequiredTier = access?.requiredTier ?? null;

  if (!primaryAllowed) {
    return jsonResponse(
      {
        code: "ENTITLEMENT_REQUIRED",
        requiredTier: primaryRequiredTier ?? "pro",
        message: "Server judging is included in Pro and Elite.",
      },
      402,
    );
  }

  if (!dsa.judge_spec || !Array.isArray(dsa.test_cases) || dsa.test_cases.length === 0) {
    return jsonResponse({ error: "Automated test harness not available for this item." }, 404);
  }

  // Strictly strip all hidden cases at the serialization boundary.
  // Hidden expected values and hidden args never leave the server.
  const publicCases = dsa.test_cases
    .filter((tc) => tc.visibility !== "hidden")
    .map((tc) => ({
      name: tc.name,
      ...(tc.input !== undefined ? { input: tc.input } : {}),
      ...(tc.args !== undefined ? { args: tc.args } : {}),
      visibility: "public" as const,
    }));

  const hiddenCaseCount = dsa.test_cases.filter((tc) => tc.visibility === "hidden").length;

  return authedJsonResponse(auth, {
    itemId: dsa.id,
    judge_spec: dsa.judge_spec,
    test_cases: publicCases,
    hiddenCaseCount,
  });
}
