// src/domain/engine/fsrs6.ts — Production 21-Parameter FSRS-6 DSR Engine (Zero Dependencies)

export const FSRS6_DEFAULT_WEIGHTS: readonly number[] = [
  0.212,
  1.2931,
  2.3065,
  8.2956, // w0..w3: Initial stability S0(1..4)
  6.4133,
  0.8334,
  3.0194,
  0.001, // w4..w7: Initial difficulty & mean reversion
  1.8722,
  0.1666,
  0.796,
  1.4835, // w8..w11: Recall & forget stability exponents
  0.0614,
  0.2629,
  1.6483,
  0.6014, // w12..w15: Lapse D/S scaling & Hard penalty
  1.8729,
  0.5425,
  0.0912,
  0.0658, // w16..w19: Easy bonus & Same-day short-term stability
  0.1542, // w20: Power-law forgetting decay exponent (-w20)
] as const;

export type Fsrs6Rating = 1 | 2 | 3 | 4; // 1=Again, 2=Hard, 3=Good, 4=Easy

export function fsrs6Factor(w20: number): number {
  const safeW20 = Math.max(0.02, Math.min(2.0, w20));
  return Math.pow(0.9, -1 / safeW20) - 1;
}

export function fsrs6Retrievability(
  elapsedDays: number,
  stability: number,
  w: readonly number[] = FSRS6_DEFAULT_WEIGHTS,
): number {
  if (stability <= 0) return 0;
  const w20 = w[20] ?? FSRS6_DEFAULT_WEIGHTS[20]!;
  const t = Math.max(0, elapsedDays);
  return Math.pow(1 + (fsrs6Factor(w20) * t) / stability, -w20);
}

export function fsrs6OptimalInterval(
  stability: number,
  desiredRetention: number,
  w: readonly number[] = FSRS6_DEFAULT_WEIGHTS,
): number {
  const w20 = w[20] ?? FSRS6_DEFAULT_WEIGHTS[20]!;
  const rStar = Math.min(0.99, Math.max(0.5, desiredRetention));
  const raw = (stability / fsrs6Factor(w20)) * (Math.pow(rStar, -1 / w20) - 1);
  return Math.max(1, Math.round(raw));
}

export function fsrs6InitStability(
  grade: Fsrs6Rating,
  w: readonly number[] = FSRS6_DEFAULT_WEIGHTS,
): number {
  return Math.max(0.05, w[grade - 1] ?? 1.0);
}

export function fsrs6InitDifficulty(
  grade: Fsrs6Rating,
  w: readonly number[] = FSRS6_DEFAULT_WEIGHTS,
): number {
  const w4 = w[4] ?? FSRS6_DEFAULT_WEIGHTS[4]!;
  const w5 = w[5] ?? FSRS6_DEFAULT_WEIGHTS[5]!;
  return Math.min(10, Math.max(1, w4 - Math.exp(w5 * (grade - 1)) + 1));
}

export function fsrs6NextDifficulty(
  d: number,
  grade: Fsrs6Rating,
  w: readonly number[] = FSRS6_DEFAULT_WEIGHTS,
): number {
  const w6 = w[6] ?? FSRS6_DEFAULT_WEIGHTS[6]!;
  const w7 = w[7] ?? FSRS6_DEFAULT_WEIGHTS[7]!;
  const clampedD = Math.min(10, Math.max(1, d));
  const deltaD = -w6 * (grade - 3);
  const damped = clampedD + deltaD * ((10 - clampedD) / 9);
  const reverted = w7 * fsrs6InitDifficulty(4, w) + (1 - w7) * damped;
  return Math.min(10, Math.max(1, reverted));
}

export function fsrs6SameDayStability(
  s: number,
  grade: Fsrs6Rating,
  w: readonly number[] = FSRS6_DEFAULT_WEIGHTS,
): number {
  const w17 = w[17] ?? FSRS6_DEFAULT_WEIGHTS[17]!;
  const w18 = w[18] ?? FSRS6_DEFAULT_WEIGHTS[18]!;
  const w19 = w[19] ?? FSRS6_DEFAULT_WEIGHTS[19]!;
  const safeS = Math.max(s, 0.05);
  const mult = Math.exp(w17 * (grade - 3 + w18)) * Math.pow(safeS, -w19);
  return Math.max(0.05, Math.min(36500, safeS * Math.max(grade >= 3 ? 1.0 : 0.05, mult)));
}

export function fsrs6NextRecallStability(
  d: number,
  s: number,
  r: number,
  grade: Fsrs6Rating,
  w: readonly number[] = FSRS6_DEFAULT_WEIGHTS,
): number {
  const w8 = w[8] ?? FSRS6_DEFAULT_WEIGHTS[8]!;
  const w9 = w[9] ?? FSRS6_DEFAULT_WEIGHTS[9]!;
  const w10 = w[10] ?? FSRS6_DEFAULT_WEIGHTS[10]!;
  const w15 = w[15] ?? FSRS6_DEFAULT_WEIGHTS[15]!;
  const w16 = w[16] ?? FSRS6_DEFAULT_WEIGHTS[16]!;
  const safeS = Math.max(0.05, s);
  const safeR = Math.min(1, Math.max(0.01, r));
  const hardPenalty = grade === 2 ? w15 : 1.0;
  const easyBonus = grade === 4 ? w16 : 1.0;
  const inc =
    Math.exp(w8) *
    (11 - Math.min(10, Math.max(1, d))) *
    Math.pow(safeS, -w9) *
    (Math.exp(w10 * (1 - safeR)) - 1) *
    hardPenalty *
    easyBonus;
  return Math.max(safeS, Math.min(36500, safeS * (1 + inc)));
}

export function fsrs6NextForgetStability(
  d: number,
  s: number,
  r: number,
  w: readonly number[] = FSRS6_DEFAULT_WEIGHTS,
): number {
  const w11 = w[11] ?? FSRS6_DEFAULT_WEIGHTS[11]!;
  const w12 = w[12] ?? FSRS6_DEFAULT_WEIGHTS[12]!;
  const w13 = w[13] ?? FSRS6_DEFAULT_WEIGHTS[13]!;
  const w14 = w[14] ?? FSRS6_DEFAULT_WEIGHTS[14]!;
  const safeS = Math.max(0.05, s);
  const safeD = Math.min(10, Math.max(1, d));
  const safeR = Math.min(1, Math.max(0.01, r));
  const raw =
    w11 * Math.pow(safeD, -w12) * (Math.pow(safeS + 1, w13) - 1) * Math.exp(w14 * (1 - safeR));
  return Math.max(0.05, Math.min(safeS, Number.isFinite(raw) ? raw : 0.05));
}
