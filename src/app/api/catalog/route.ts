import {
  canAccessNodeTier,
  requiredTierForNodeTier,
} from "@/domain/engine/entitlements";
import { getUserEntitlement } from "@/infrastructure/billing/entitlement-service";
import { authedJsonResponse, requireAuth } from "../_lib/http";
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

    const flaggedIds = new Set(flaggedRows.map((f) => f.itemId));
    const effectiveDag = ctx.catalog.buildEffectiveDag(userNodes, userEdges);
    const verifiedMap = new Map<string, string | null>();
    const platformUrlMap = new Map<string, string>();
    const dsaExtraMap = new Map<string, { statement_md?: string; starter_code?: Record<string, string>; judge_spec?: unknown; test_cases?: Array<Record<string, unknown>> }>();
    for (const dsa of ctx.catalog.dsaProblems) {
      verifiedMap.set(dsa.id, dsa.verified_at);
      platformUrlMap.set(dsa.id, dsa.url);
      const raw = dsa as unknown as {
        statement_md?: string;
        starter_code?: Record<string, string>;
        judge_spec?: unknown;
        test_cases?: Array<Record<string, unknown>>;
      };
      if (raw.statement_md || raw.starter_code || raw.judge_spec || raw.test_cases) {
        dsaExtraMap.set(dsa.id, raw);
      }
    }

    // Compute topological depth tier (0..5) when node doesn't carry explicit tier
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

    const nodeLockMap = new Map<
      string,
      { tier: number; locked: boolean; requiredTier: "pro" | "elite" | null }
    >();
    let tier1PreviewCount = 0;

    const annotatedDagNodes = nodeList.map((node) => {
      const explicitTier = (node as unknown as { tier?: number }).tier;
      const tier = typeof explicitTier === "number" ? explicitTier : getDepth(node.id);
      const isPreview = tier === 1 && tier1PreviewCount < 10;
      if (tier === 1) tier1PreviewCount++;
      const allowed = canAccessNodeTier(entitlement.tier, tier, isPreview);
      const reqTier = allowed ? null : requiredTierForNodeTier(tier, isPreview);
      nodeLockMap.set(node.id, { tier, locked: !allowed, requiredTier: reqTier });
      return {
        ...node,
        tier,
        locked: !allowed,
        requiredTier: reqTier,
      };
    });

    const items = ctx.catalog.buildEffectiveItems(userItems, [...flaggedIds]).map((item) => {
      const primarySubskill = item.subskills[0];
      const lockInfo = primarySubskill ? nodeLockMap.get(primarySubskill) : undefined;
      const locked = lockInfo?.locked ?? true;
      const extra = dsaExtraMap.get(item.id);
      return {
        ...item,
        verified_at: verifiedMap.get(item.id) ?? null,
        url: locked ? null : (item.url ?? platformUrlMap.get(item.id) ?? null),
        locked,
        requiredTier: lockInfo?.requiredTier ?? null,
        // BUG-09: Strip full problem statements & starter code server-side for locked items
        ...(locked
          ? {}
          : {
              ...((extra?.statement_md ?? item.statement_md)
                ? { statement_md: extra?.statement_md ?? item.statement_md }
                : {}),
              ...(item.hints && item.hints.length > 0 ? { hints: item.hints } : {}),
              ...(extra?.starter_code ? { starter_code: extra.starter_code } : {}),
              ...(extra?.judge_spec ? { judge_spec: extra.judge_spec } : {}),
              ...(extra?.test_cases
                ? {
                    test_cases: extra.test_cases.filter(
                      (tc) => tc.visibility !== "hidden",
                    ),
                  }
                : {}),
            }),
      };
    });

    const sqlDrills = ctx.catalog.sqlDrills
      .filter((d) => !flaggedIds.has(d.id))
      .map((d) => {
        const lockInfo = d.subskills[0] ? nodeLockMap.get(d.subskills[0]) : undefined;
        const locked = lockInfo?.locked ?? false;
        if (!locked) return { ...d, locked: false, requiredTier: null };
        // 3.6: Keep prompt, schema_sql, seed_sql, and expected_rows readable on Starter so learners
        // can run queries and interpret diffs; gate only the reference answer.
        return {
          ...d,
          reference_query: "",
          locked: true,
          requiredTier: lockInfo?.requiredTier ?? "pro",
        };
      });

    const coreCsCards = [
      ...ctx.catalog.coreCsCards
        .filter((c) => !flaggedIds.has(c.id))
        .map((c) => ({
          ...c,
          // P1-1: Always include real model answer and rubric checkpoints on Starter so learners
          // can verify recall honestly; gate volume/extras instead of withholding the answer key.
          locked: false,
          requiredTier: null,
        })),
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
        locked: false,
        requiredTier: null,
      })),
    ];

    const res = authedJsonResponse(auth, {
      entitlementTier: entitlement.tier,
      dagNodes: annotatedDagNodes,
      items,
      sqlDrills,
      coreCsCards,
      machineCodingSpecs: ctx.catalog.machineCodingSpecs,
      flaggedItemIds: [...flaggedIds],
      tracks: Object.values(ctx.catalog.tracks),
      loopProfiles: Object.values(ctx.catalog.loopProfiles),
    });
    res.headers.set("Cache-Control", "private, max-age=120, stale-while-revalidate=600");
    return res;
  });
}
