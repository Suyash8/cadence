// src/app/api/_lib/catalog-projection.ts
//
// One place that decides what the catalog index carries and what is fetched per item.
//
// The index is what a list needs: id, title, domain, subskills, elo, par_minutes, tags,
// lock state. The heavy per-item payload (statement markdown, hints, starter code, judge
// spec, public test cases) is not in it: at 240 DSA problems that was 402 KB of the
// 1,033 KB /api/catalog body, and no surface but the one selected drill ever reads it.
// /api/content/item serves it for a single id through the same lock rules.
import {
  canAccessNodeTier,
  requiredTierForNodeTier,
} from "@/domain/engine/entitlements";
import type { ContentCatalogPort } from "@/application";
import type {
  UserContentEdgeRecord,
  UserContentItemRecord,
  UserContentNodeRecord,
} from "@/application/ports/repositories";

export interface NodeLock {
  tier: number;
  locked: boolean;
  requiredTier: "pro" | "elite" | null;
}

export interface CatalogItemContent {
  id: string;
  statement_md?: string;
  hints?: string[];
  starter_code?: Record<string, string>;
  judge_spec?: unknown;
  test_cases?: Array<Record<string, unknown>>;
}

export function buildNodeLockMap(
  catalog: ContentCatalogPort,
  userNodes: readonly UserContentNodeRecord[],
  userEdges: readonly UserContentEdgeRecord[],
  entitlementTier: "starter" | "pro" | "elite",
): { lockMap: Map<string, NodeLock>; dagNodes: Array<Record<string, unknown>> } {
  const effectiveDag = catalog.buildEffectiveDag(userNodes, userEdges);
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

  const lockMap = new Map<string, NodeLock>();
  let tier1PreviewCount = 0;

  const dagNodes = nodeList.map((node) => {
    const explicitTier = (node as unknown as { tier?: number }).tier;
    const tier = typeof explicitTier === "number" ? explicitTier : getDepth(node.id);
    const isPreview = tier === 1 && tier1PreviewCount < 10;
    if (tier === 1) tier1PreviewCount++;
    const allowed = canAccessNodeTier(entitlementTier, tier, isPreview);
    const reqTier = allowed ? null : requiredTierForNodeTier(tier, isPreview);
    lockMap.set(node.id, { tier, locked: !allowed, requiredTier: reqTier });
    return {
      ...node,
      tier,
      locked: !allowed,
      requiredTier: reqTier,
    };
  });

  return { lockMap, dagNodes };
}

/**
 * The catalog index for items. Everything a list, a queue or a filter needs, and nothing
 * that only the selected drill reads.
 */
export function projectCatalogItems(
  catalog: ContentCatalogPort,
  userItems: readonly UserContentItemRecord[],
  flaggedIds: readonly string[],
  lockMap: Map<string, NodeLock>,
): Array<Record<string, unknown>> {
  return catalog.buildEffectiveItems(userItems, flaggedIds).map((item) => {
    const primarySubskill = item.subskills[0];
    const lockInfo = primarySubskill ? lockMap.get(primarySubskill) : undefined;
    const locked = lockInfo?.locked ?? true;
    return {
      ...item,
      url: locked ? null : (item.url ?? null),
      locked,
      requiredTier: lockInfo?.requiredTier ?? null,
    };
  });
}

export function projectSqlDrills(
  catalog: ContentCatalogPort,
  flaggedIds: readonly string[],
  lockMap: Map<string, NodeLock>,
): Array<Record<string, unknown>> {
  return catalog.sqlDrills
    .filter((d) => !flaggedIds.includes(d.id))
    .map((d) => {
      const lockInfo = d.subskills[0] ? lockMap.get(d.subskills[0]) : undefined;
      const locked = lockInfo?.locked ?? false;
      if (!locked) return { ...d, locked: false, requiredTier: null };
      // 3.6: Keep prompt, schema_sql, seed_sql, and expected_rows readable on Starter so
      // learners can run queries and interpret diffs; gate only the reference answer.
      return {
        ...d,
        reference_query: "",
        locked: true,
        requiredTier: lockInfo?.requiredTier ?? "pro",
      };
    });
}

export function projectCoreCsCards(
  catalog: ContentCatalogPort,
  userCards: ReadonlyArray<{
    cardId: string;
    subskillId: string;
    prompt: string;
    answer: string;
  }>,
  flaggedIds: readonly string[],
): Array<Record<string, unknown>> {
  return [
    ...catalog.coreCsCards
      .filter((c) => !flaggedIds.includes(c.id))
      .map((c) => ({
        ...c,
        // P1-1: Always include real model answer and rubric checkpoints on Starter so
        // learners can verify recall honestly; gate volume/extras instead of withholding
        // the answer key.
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
      key_points: [] as string[],
      tags: ["user-bridge"],
      verified_at: null,
      source: "prompt-bridge",
      locked: false,
      requiredTier: null,
    })),
  ];
}

/**
 * The per-item content for one DSA problem. Public test cases only, the same rule the
 * index used to apply, so the client cannot learn a hidden case from this route.
 */
export function dsaItemContent(
  catalog: ContentCatalogPort,
  itemId: string,
): CatalogItemContent | null {
  const problem = catalog.dsaProblems.find((p) => p.id === itemId);
  if (!problem) return null;
  const raw = problem as unknown as {
    statement_md?: string;
    hints?: string[];
    starter_code?: Record<string, string>;
    judge_spec?: unknown;
    test_cases?: Array<Record<string, unknown>>;
  };
  return {
    id: problem.id,
    ...(raw.statement_md ? { statement_md: raw.statement_md } : {}),
    ...(raw.hints && raw.hints.length > 0 ? { hints: raw.hints } : {}),
    ...(raw.starter_code ? { starter_code: raw.starter_code } : {}),
    ...(raw.judge_spec ? { judge_spec: raw.judge_spec } : {}),
    ...(raw.test_cases
      ? { test_cases: raw.test_cases.filter((tc) => tc.visibility !== "hidden") }
      : {}),
  };
}
