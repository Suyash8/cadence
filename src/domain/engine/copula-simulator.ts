// src/domain/engine/copula-simulator.ts — DAG-Correlated 6-Factor Cholesky Gaussian Copula Monte Carlo + CRN

// Exact unit-norm lower-triangular Cholesky factor L so (L * L^T) has exact unit diagonal (INV-13)
function normalizeRow(row: readonly number[]): readonly number[] {
  const norm = Math.sqrt(row.reduce((acc, v) => acc + v * v, 0));
  return row.map((v) => v / norm);
}

export const DOMAIN_CHOLESKY_L: readonly (readonly number[])[] = [
  normalizeRow([1.0, 0.0, 0.0, 0.0, 0.0, 0.0]), // F0: Foundations
  normalizeRow([0.62, 0.7846, 0.0, 0.0, 0.0, 0.0]), // F1: DSA Core
  normalizeRow([0.48, 0.72, 0.5012, 0.0, 0.0, 0.0]), // F2: DSA Advanced
  normalizeRow([0.35, 0.25, 0.15, 0.8902, 0.0, 0.0]), // F3: PostgreSQL
  normalizeRow([0.4, 0.3, 0.22, 0.35, 0.761, 0.0]), // F4: Core CS Internals
  normalizeRow([0.32, 0.45, 0.48, 0.3, 0.52, 0.3231]), // F5: Staff Systems & Machine Coding
];

export function sampleCorrelatedNodeElos(
  skills: readonly { elo: number; rd: number; factorIdx: number; loading: number }[],
  rngStandardNormal: () => number,
  outElos: Float32Array,
): void {
  const zRaw = [
    rngStandardNormal(),
    rngStandardNormal(),
    rngStandardNormal(),
    rngStandardNormal(),
    rngStandardNormal(),
    rngStandardNormal(),
  ];
  const f = new Float32Array(6);
  for (let i = 0; i < 6; i++) {
    let sum = 0;
    const row = DOMAIN_CHOLESKY_L[i]!;
    for (let j = 0; j <= i; j++) {
      sum += row[j]! * zRaw[j]!;
    }
    f[i] = sum;
  }

  for (let k = 0; k < skills.length; k++) {
    const sk = skills[k]!;
    const eps = rngStandardNormal();
    const loading = Math.min(1, Math.max(0, sk.loading));
    const fVal = f[Math.max(0, Math.min(5, sk.factorIdx))] ?? 0;
    const corrZ = loading * fVal + Math.sqrt(Math.max(0, 1 - loading * loading)) * eps;
    outElos[k] = Math.max(600, Math.min(2600, sk.elo + corrZ * sk.rd));
  }
}

/**
 * Common Random Numbers (CRN) Top-K Frontier Sensitivity:
 * Analytical gradient pre-filter + identical seed cancels Monte Carlo sampling noise.
 */
export function rankTopKFrontierSensitivity(
  skills: readonly {
    id: string;
    elo: number;
    rd: number;
    loopWeight: number;
    prereqsMet: boolean;
  }[],
  basePassProb: number,
  evalWithBump: (skillIdx: number, eloDelta: number, sharedSeed: number) => number,
  sharedSeed: number,
  topK = 12,
): Array<{ id: string; deltaPass: number; deltaPerHour: number }> {
  const candidates = skills
    .map((s, idx) => ({
      s,
      idx,
      proxy: s.prereqsMet
        ? s.loopWeight * s.rd * (1 / (1 + Math.exp((s.elo - 1550) / 180)))
        : 0,
    }))
    .filter((c) => c.proxy > 0)
    .sort((a, b) => b.proxy - a.proxy)
    .slice(0, topK);

  return candidates
    .map(({ s, idx }) => {
      const bumped = evalWithBump(idx, 120, sharedSeed);
      const deltaPass = Math.max(0, bumped - basePassProb);
      const estHours = Math.max(0.75, 120 / 45);
      return { id: s.id, deltaPass, deltaPerHour: deltaPass / estHours };
    })
    .sort((a, b) => b.deltaPerHour - a.deltaPerHour);
}
