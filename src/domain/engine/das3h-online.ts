// src/domain/engine/das3h-online.ts — Zero-GPU Online Tiny-ML Knowledge Tracing (< 0.3ms)
// Expanding temporal windows: [1h, 24h, 7d, 30d, lifetime]

export const DAS3H_WINDOWS_MS = [
  3.6e6,
  8.64e7,
  6.048e8,
  2.592e9,
  Number.POSITIVE_INFINITY,
] as const;

export interface Das3hUserWeights {
  alphaUser: number; // global learner ability intercept
  wCorrect: Float32Array; // length 5: log(1 + c_w) weights per window
  wAttempt: Float32Array; // length 5: log(1 + a_w) weights per window
  zCorrect: Float32Array; // FTRL-Proximal accumulator z
  nCorrect: Float32Array; // FTRL-Proximal squared-grad accumulator n
  zAttempt: Float32Array;
  nAttempt: Float32Array;
}

export function createDas3hUserWeights(): Das3hUserWeights {
  return {
    alphaUser: 0,
    wCorrect: new Float32Array(5),
    wAttempt: new Float32Array(5),
    zCorrect: new Float32Array(5),
    nCorrect: new Float32Array(5),
    zAttempt: new Float32Array(5),
    nAttempt: new Float32Array(5),
  };
}

export function sigmoid(x: number): number {
  const clamped = Math.max(-35, Math.min(35, x));
  return clamped >= 0
    ? 1 / (1 + Math.exp(-clamped))
    : Math.exp(clamped) / (1 + Math.exp(clamped));
}

export function predictDas3h(
  u: Das3hUserWeights,
  itemDifficultyDelta: number,
  skillEasinessSum: number,
  winCorrect: readonly number[],
  winAttempt: readonly number[],
): number {
  let logit = u.alphaUser - itemDifficultyDelta + skillEasinessSum;
  for (let w = 0; w < 5; w++) {
    logit += (u.wCorrect[w] ?? 0) * Math.log1p(Math.max(0, winCorrect[w] ?? 0));
    logit -= (u.wAttempt[w] ?? 0) * Math.log1p(Math.max(0, winAttempt[w] ?? 0));
  }
  return sigmoid(logit);
}

/**
 * FTRL-Proximal Online Update (McMahan et al., KDD '13) — L1+L2 regularized, O(5) ops.
 */
export function updateDas3hFtrl(
  u: Das3hUserWeights,
  pred: number,
  actual: 0 | 1,
  winCorrect: readonly number[],
  winAttempt: readonly number[],
  alpha = 0.08,
  beta = 1.0,
  l1 = 1e-4,
  l2 = 0.05,
): void {
  const err = pred - actual;
  u.alphaUser = Math.max(-8, Math.min(8, u.alphaUser - (alpha / 2) * err));
  for (let w = 0; w < 5; w++) {
    const xc = Math.log1p(Math.max(0, winCorrect[w] ?? 0));
    const gc = err * xc;
    const ncPrev = u.nCorrect[w] ?? 0;
    const wcPrev = u.wCorrect[w] ?? 0;
    const sc = (Math.sqrt(ncPrev + gc * gc) - Math.sqrt(ncPrev)) / alpha;
    const zcNext = (u.zCorrect[w] ?? 0) + gc - sc * wcPrev;
    const ncNext = ncPrev + gc * gc;
    u.zCorrect[w] = zcNext;
    u.nCorrect[w] = ncNext;
    u.wCorrect[w] =
      Math.abs(zcNext) <= l1
        ? 0
        : -(zcNext - Math.sign(zcNext) * l1) / ((beta + Math.sqrt(ncNext)) / alpha + l2);

    const xa = -Math.log1p(Math.max(0, winAttempt[w] ?? 0));
    const ga = err * xa;
    const naPrev = u.nAttempt[w] ?? 0;
    const waPrev = u.wAttempt[w] ?? 0;
    const sa = (Math.sqrt(naPrev + ga * ga) - Math.sqrt(naPrev)) / alpha;
    const zaNext = (u.zAttempt[w] ?? 0) + ga - sa * waPrev;
    const naNext = naPrev + ga * ga;
    u.zAttempt[w] = zaNext;
    u.nAttempt[w] = naNext;
    u.wAttempt[w] =
      Math.abs(zaNext) <= l1
        ? 0
        : -(zaNext - Math.sign(zaNext) * l1) / ((beta + Math.sqrt(naNext)) / alpha + l2);
  }
}
