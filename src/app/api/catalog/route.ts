import { createHash } from "node:crypto";
import { getUserEntitlement } from "@/infrastructure/billing/entitlement-service";
import { authedJsonResponse, requireAuth } from "../_lib/http";
import {
  buildNodeLockMap,
  projectCatalogItems,
  projectCoreCsCards,
  projectSqlDrills,
} from "../_lib/catalog-projection";
import { resolveAppContext } from "../_lib/runtime";

export async function GET(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  const entitlement = await getUserEntitlement(ctx.db.orm, auth.session.userId);

  return ctx.uow.withTransaction(async (repos) => {
    const [userNodes, userEdges, userItems, userCards, flaggedRows] = await Promise.all([
      repos.userContent.listNodes(auth.session.userId),
      repos.userContent.listEdges(auth.session.userId),
      repos.userContent.listItems(auth.session.userId),
      repos.userContent.listCards(auth.session.userId),
      repos.userContent.listFlaggedItems(auth.session.userId),
    ]);

    const flaggedIds = flaggedRows.map((f) => f.itemId);
    const { lockMap, dagNodes } = buildNodeLockMap(
      ctx.catalog,
      userNodes,
      userEdges,
      entitlement.tier,
    );

    // The index only. Statements, starter code, judge specs and public test cases are
    // fetched per item from /api/content/item: at 240 problems that payload was 402 KB of
    // the 1,033 KB body, and only the selected drill ever reads it.
    const items = projectCatalogItems(ctx.catalog, userItems, flaggedIds, lockMap);
    const sqlDrills = projectSqlDrills(ctx.catalog, flaggedIds, lockMap);
    const coreCsCards = projectCoreCsCards(ctx.catalog, userCards, flaggedIds);

    const body = {
      entitlementTier: entitlement.tier,
      dagNodes,
      items,
      sqlDrills,
      coreCsCards,
      machineCodingSpecs: ctx.catalog.machineCodingSpecs,
      flaggedItemIds: flaggedIds,
      tracks: Object.values(ctx.catalog.tracks),
      loopProfiles: Object.values(ctx.catalog.loopProfiles),
    };
    // Most loads find the catalog unchanged; answer those with headers only.
    const etag = `"${createHash("sha256").update(JSON.stringify(body)).digest("base64url")}"`;
    const unchanged = req.headers.get("if-none-match")?.replace(/^W\//, "") === etag;
    const res = unchanged ? new Response(null, { status: 304 }) : authedJsonResponse(auth, body);
    res.headers.set("ETag", etag);
    res.headers.set("Cache-Control", "private, max-age=120, stale-while-revalidate=600");
    return res;
  });
}
