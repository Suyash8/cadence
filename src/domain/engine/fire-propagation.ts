// src/domain/engine/fire-propagation.ts — Bidirectional FIRe (Fractional Implicit Repetition)
import {
  FSRS6_DEFAULT_WEIGHTS,
  fsrs6NextRecallStability,
  fsrs6Retrievability,
} from "./fsrs6";

export interface EncompassingEdge {
  readonly childId: string;
  readonly parentId: string;
  readonly weight: number; // E[child][parent] in (0.15, 0.90]
}

export interface FireNodeState {
  s: number;
  d: number;
  pMastery: number;
  lastMs: number;
}

export interface FireCreditResult {
  readonly targetId: string;
  readonly depth: number;
  readonly implicitCredit: number; // discounted fractional rep credit
  readonly newStability: number;
  readonly newMastery: number;
}

export function propagateFireCredit(
  solvedNodeId: string,
  fluencyMult: number,
  edgesByChild: ReadonlyMap<string, readonly EncompassingEdge[]>,
  nodeStates: Record<string, FireNodeState>,
  nowMs: number,
  fsrsW: readonly number[] = FSRS6_DEFAULT_WEIGHTS,
  maxDepth = 3,
  minCreditThreshold = 0.08,
): FireCreditResult[] {
  const results: FireCreditResult[] = [];
  const rootCredit = Math.min(1.0, Math.max(0, fluencyMult));
  const queue: Array<{ id: string; credit: number; depth: number }> = [
    { id: solvedNodeId, credit: rootCredit, depth: 0 },
  ];
  const visitedMaxCredit = new Map<string, number>([[solvedNodeId, 1.0]]);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.depth >= maxDepth) continue;
    const parents = edgesByChild.get(cur.id) ?? [];
    for (const edge of parents) {
      const clampedW = Math.min(0.95, Math.max(0.05, edge.weight));
      const nextCredit = cur.credit * clampedW;
      if (nextCredit < minCreditThreshold) continue;
      if ((visitedMaxCredit.get(edge.parentId) ?? 0) >= nextCredit) continue;
      visitedMaxCredit.set(edge.parentId, nextCredit);

      const st = nodeStates[edge.parentId];
      if (st) {
        const elapsedDays = Math.max(0, (nowMs - st.lastMs) / 86_400_000);
        const rNow = fsrs6Retrievability(elapsedDays, Math.max(0.1, st.s), fsrsW);
        // Cepeda early-review discount: if parent is already at R > 0.96, discount credit
        const lagDiscount = rNow > 0.96 ? 0.25 : 1.0;
        const effCredit = nextCredit * lagDiscount;
        const fullNextS = fsrs6NextRecallStability(st.d, Math.max(0.2, st.s), rNow, 3, fsrsW);
        const nextS = st.s + effCredit * (fullNextS - st.s);
        const nextPm = Math.min(0.99, st.pMastery + effCredit * 0.08 * (1 - st.pMastery));
        st.s = nextS;
        st.pMastery = nextPm;
        st.lastMs = nowMs;
        results.push({
          targetId: edge.parentId,
          depth: cur.depth + 1,
          implicitCredit: effCredit,
          newStability: nextS,
          newMastery: nextPm,
        });
      }
      queue.push({ id: edge.parentId, credit: nextCredit, depth: cur.depth + 1 });
    }
  }

  return results;
}
