// src/app/api/content/item/route.ts — the per-item half of the catalog.
//
// /api/catalog carries the index; this route carries the one item a learner has selected:
// statement markdown, hints, starter code, judge spec and public test cases. Lock rules are
// the same ones the catalog applies to the index, evaluated through the shared projection so
// the two can never disagree about what a tier may read.
import { getUserEntitlement } from "@/infrastructure/billing/entitlement-service";
import { authedJsonResponse, requireAuth } from "../../_lib/http";
import { buildNodeLockMap, dsaItemContent } from "../../_lib/catalog-projection";
import { resolveAppContext } from "../../_lib/runtime";

export async function GET(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  const itemId = new URL(req.url).searchParams.get("id");
  if (!itemId) {
    return authedJsonResponse(auth, { error: "An item id is required." }, 400);
  }

  const card = ctx.catalog.coreCsCards.find((c) => c.id === itemId);
  if (card) {
    return cached(auth, { id: card.id, answer: card.answer, key_points: card.key_points });
  }

  const content = dsaItemContent(ctx.catalog, itemId);
  if (!content) {
    const own = await ctx.uow.withTransaction((repos) =>
      repos.userContent.listCards(auth.session.userId),
    );
    const mine = own.find((c) => c.cardId === itemId);
    if (mine) return cached(auth, { id: mine.cardId, answer: mine.answer, key_points: [] });
    // SQL drills carry their body in the index.
    return authedJsonResponse(auth, { error: "Unknown item." }, 404);
  }

  const problem = ctx.catalog.dsaProblems.find((p) => p.id === itemId);
  const primarySubskill = problem?.subskills[0];

  if (primarySubskill) {
    const entitlement = await getUserEntitlement(ctx.db.orm, auth.session.userId);
    const [userNodes, userEdges] = await ctx.uow.withTransaction((repos) =>
      Promise.all([
        repos.userContent.listNodes(auth.session.userId),
        repos.userContent.listEdges(auth.session.userId),
      ]),
    );
    const { lockMap } = buildNodeLockMap(ctx.catalog, userNodes, userEdges, entitlement.tier);
    const lock = lockMap.get(primarySubskill);
    if (lock?.locked) {
      return authedJsonResponse(auth, { error: "locked", requiredTier: lock.requiredTier }, 403);
    }
  }

  return cached(auth, content);
}

function cached(auth: Parameters<typeof authedJsonResponse>[0], body: unknown): Response {
  const res = authedJsonResponse(auth, body);
  res.headers.set("Cache-Control", "private, max-age=300");
  return res;
}
