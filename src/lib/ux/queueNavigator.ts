// src/lib/ux/queueNavigator.ts — Deterministic queue advancement & skill-to-item deep-link resolution.

export interface QueueItemLike {
  item_id: string;
  position?: number;
  completed: boolean;
  subskills: string[];
}

export interface AdvanceResult {
  nextItemId: string | null;
  nextIndex: number;
  sessionComplete: boolean;
}

/**
 * Deterministically advances the daily queue after an FSRS rating (1=Again, 2=Hard, 3=Good, 4=Easy)
 * or an explicit "skip".
 *
 * Guarantees:
 * - Callers must pass `items` ordered by ascending `position` and must not re-sort them.
 * - In non-production builds, throws if provided `position` values are not strictly ascending.
 * - Rating 2/3/4 marks `currentItemId` completed and moves to the next incomplete item after its
 *   current position (wrapping around only if needed), or marks `sessionComplete: true` when none remain.
 * - Rating 1 ("Again" / "I don't know") or "skip" leaves `currentItemId` incomplete and moves to the
 *   next OTHER incomplete item in order so the learner never gets stuck or jumps unpredictably.
 */
export function advanceQueue(
  items: readonly QueueItemLike[],
  currentItemId: string | null,
  action: 1 | 2 | 3 | 4 | "skip",
): AdvanceResult {
  if (items.length === 0) {
    return { nextItemId: null, nextIndex: 0, sessionComplete: false };
  }

  if (process.env.NODE_ENV !== "production") {
    for (let i = 1; i < items.length; i += 1) {
      const prevPos = items[i - 1]?.position;
      const curPos = items[i]?.position;
      if (typeof prevPos === "number" && typeof curPos === "number" && curPos <= prevPos) {
        throw new Error(
          `advanceQueue expects items sorted by ascending position (saw ${prevPos} before ${curPos}).`,
        );
      }
    }
  }

  const curIdx = currentItemId ? items.findIndex((i) => i.item_id === currentItemId) : -1;
  // A missing current item starts the search before index 0, so the first item is reachable.
  const startIdx = curIdx >= 0 ? curIdx : -1;
  const steps = curIdx >= 0 ? items.length - 1 : items.length;
  const solved = typeof action === "number" && action >= 2;

  const isEligible = (item: QueueItemLike): boolean => {
    if (item.item_id === currentItemId) return false;
    return !item.completed;
  };

  // Search forward from the current position (or from index 0 when there is no current item),
  // wrapping around only when the end is reached
  for (let step = 1; step <= steps; step += 1) {
    const idx = (startIdx + step) % items.length;
    const candidate = items[idx];
    if (candidate && isEligible(candidate)) {
      return {
        nextItemId: candidate.item_id,
        nextIndex: idx,
        sessionComplete: false,
      };
    }
  }

  // No other incomplete items exist
  if (solved) {
    return { nextItemId: null, nextIndex: items.length, sessionComplete: true };
  }

  // Only currentItemId remains incomplete (Again or Skip on last item)
  const fallback = curIdx >= 0 ? items[curIdx] : items[0];
  return {
    nextItemId: fallback?.item_id ?? null,
    nextIndex: curIdx >= 0 ? curIdx : 0,
    sessionComplete: false,
  };
}

/**
 * Resolves a deep link (`/today?item=...` or `/today?skill=...`) to the exact matching item,
 * checking plan items, DSA/catalog items, Core CS cards, and SQL drills so clicking "Drill" on
 * a skill in `/practice` never opens an unrelated card.
 */
export function resolveDeepLinkedItem(params: {
  requestedItemId: string | null;
  requestedSkillId: string | null;
  planItems: readonly QueueItemLike[];
  catalogItems: readonly { id: string; subskills: string[] }[];
  coreCsCards: readonly { id: string; subskill_id: string }[];
  sqlDrills: readonly { id: string; subskills: string[] }[];
}): string | null {
  if (params.requestedItemId) return params.requestedItemId;

  if (params.requestedSkillId) {
    const skill = params.requestedSkillId;
    const inPlan = params.planItems.find((i) => i.subskills.includes(skill));
    if (inPlan) return inPlan.item_id;

    const inCatalog = params.catalogItems.find((i) => i.subskills.includes(skill));
    if (inCatalog) return inCatalog.id;

    const inCoreCs = params.coreCsCards.find((c) => c.subskill_id === skill);
    if (inCoreCs) return inCoreCs.id;

    const inSql = params.sqlDrills.find((d) => d.subskills.includes(skill));
    if (inSql) return inSql.id;

    return null;
  }

  return (
    params.planItems.find((i) => !i.completed)?.item_id ?? params.planItems[0]?.item_id ?? null
  );
}
