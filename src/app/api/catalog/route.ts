import { authedJsonResponse, requireAuth } from "../_lib/http";
import { resolveAppContext } from "../_lib/runtime";

export async function GET(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  return ctx.uow.withTransaction(async (repos) => {
    const [userNodes, userEdges, userItems, userCards, flaggedRows] = await Promise.all([
      repos.userContent.listNodes(auth.session.userId),
      repos.userContent.listEdges(auth.session.userId),
      repos.userContent.listItems(auth.session.userId),
      repos.userContent.listCards(auth.session.userId),
      repos.userContent.listFlaggedItems(auth.session.userId),
    ]);

    const flaggedIds = new Set(flaggedRows.map((f) => f.itemId));
    const effectiveDag = ctx.catalog.buildEffectiveDag(userNodes, userEdges);
    const verifiedMap = new Map<string, string | null>();
    const platformUrlMap = new Map<string, string>();
    for (const dsa of ctx.catalog.dsaProblems) {
      verifiedMap.set(dsa.id, dsa.verified_at);
      platformUrlMap.set(dsa.id, dsa.url);
    }

    const items = ctx.catalog.buildEffectiveItems(userItems, [...flaggedIds]).map((item) => ({
      ...item,
      verified_at: verifiedMap.get(item.id) ?? null,
      url: item.url ?? platformUrlMap.get(item.id) ?? null,
    }));

    const res = authedJsonResponse(auth, {
      dagNodes: effectiveDag.nodes,
      items,
      sqlDrills: ctx.catalog.sqlDrills.filter((d) => !flaggedIds.has(d.id)),
      coreCsCards: [
        ...ctx.catalog.coreCsCards.filter((c) => !flaggedIds.has(c.id)),
        ...userCards.map((c) => ({
          id: c.cardId,
          subskill_id: c.subskillId,
          language: "any" as const,
          difficulty_elo: 1400,
          prompt: c.prompt,
          answer: c.answer,
          key_points: [],
          tags: ["user-bridge"],
          verified_at: null,
          source: "prompt-bridge",
        })),
      ],
      machineCodingSpecs: ctx.catalog.machineCodingSpecs,
      flaggedItemIds: [...flaggedIds],
      tracks: Object.values(ctx.catalog.tracks),
      loopProfiles: Object.values(ctx.catalog.loopProfiles),
    });
    res.headers.set("Cache-Control", "private, max-age=120, stale-while-revalidate=600");
    return res;
  });
}
