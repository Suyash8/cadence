// src/domain/engine/bald-diagnostic.ts — 5-Band Floor-Priorified 3PL IRT & BALD/EIG Active Diagnostic

export type StartingFloorBand = 0 | 1 | 2 | 3 | 4;

export interface DagBelief {
  readonly mu: Float32Array; // length 6
  readonly sigma: Float32Array; // length 6
}

export const FLOOR_PRIORS: Record<StartingFloorBand, { mu: number; sigma: number }> = {
  0: { mu: -1.6, sigma: 0.75 }, // "Starting from scratch" -> Tier 0 Foundations first
  1: { mu: -0.7, sigma: 0.85 }, // "Know basics, rusty" -> Tier 0/1 verification
  2: { mu: 0.0, sigma: 0.9 }, // "Actively interviewing" -> Tier 1/2/3 frontier
  3: { mu: 0.8, sigma: 0.8 }, // "Strong mid/senior" -> Tier 2/3/4 calibration
  4: { mu: 1.4, sigma: 0.7 }, // "Staff / Principal" -> Tier 3/4/5 systems & MC
};

export function irt3plProb(theta: number, a: number, b: number, c: number): number {
  const safeC = Math.min(0.5, Math.max(0, c));
  return safeC + (1 - safeC) / (1 + Math.exp(-a * (theta - b)));
}

function binEntropy(p: number): number {
  const q = Math.max(1e-7, Math.min(1 - 1e-7, p));
  return -(q * Math.log(q) + (1 - q) * Math.log(1 - q));
}

// 9-point Gauss-Hermite quadrature nodes & weights
const GH_X = [-3.19099, -2.26658, -1.46855, -0.72355, 0, 0.72355, 1.46855, 2.26658, 3.19099];
const GH_W = [0.00004, 0.00499, 0.08847, 0.43265, 0.72023, 0.43265, 0.08847, 0.00499, 0.00004];
const INV_SQRT_PI = 1 / Math.sqrt(Math.PI);

/**
 * BALD / Expected Information Gain: I(Y; theta | D) = H(E[p]) - E[H(p)] >= 0
 */
export function computeBaldEig(
  mu: number,
  sigma: number,
  a: number,
  b: number,
  c: number,
): number {
  let meanP = 0;
  let meanH = 0;
  for (let i = 0; i < GH_X.length; i++) {
    const theta = mu + Math.SQRT2 * sigma * GH_X[i]!;
    const p = irt3plProb(theta, a, b, c);
    const w = GH_W[i]! * INV_SQRT_PI;
    meanP += w * p;
    meanH += w * binEntropy(p);
  }
  return Math.max(0, binEntropy(meanP) - meanH);
}
