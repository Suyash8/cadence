// src/domain/engine/ssp-mmc.ts — Bellman Optimal Control Solver (KDD '22 SSP-MMC)
import {
  FSRS6_DEFAULT_WEIGHTS,
  fsrs6NextDifficulty,
  fsrs6NextForgetStability,
  fsrs6NextRecallStability,
} from "./fsrs6";

export interface SspMmcPolicyTable {
  readonly dBins: number; // 10 bins: D in [1..10]
  readonly sBins: number; // 80 log-spaced bins: S in [0.1 .. max(sTargetDays, 30)]
  readonly sTargetDays: number;
  readonly optimalR: Uint8Array; // 800 bytes: quantized R* in [70..98] (%)
  readonly expectedCost: Float32Array; // 3.2 KB: J*(D, S) in expected review minutes
  readonly iterations: number;
  readonly converged: boolean;
}

export function solveSspMmcPolicy(
  w: readonly number[] = FSRS6_DEFAULT_WEIGHTS,
  sTargetDays = 28,
  costRecallMin = 4.0,
  costLapseMin = 9.5,
): SspMmcPolicyTable {
  const dBins = 10;
  const sBins = 80;
  const maxS = Math.max(sTargetDays, 30);
  const logMin = Math.log(0.1);
  const logMax = Math.log(maxS);
  const sGrid = Array.from({ length: sBins }, (_, i) =>
    Math.exp(logMin + ((logMax - logMin) * i) / (sBins - 1)),
  );
  const J = new Float32Array(dBins * sBins).fill(1e6);
  const optR = new Uint8Array(dBins * sBins).fill(90);

  for (let di = 0; di < dBins; di++) {
    J[di * sBins + (sBins - 1)] = 0;
  }

  const sToIdx = (s: number) =>
    Math.max(
      0,
      Math.min(
        sBins - 1,
        Math.round(((Math.log(Math.max(0.1, s)) - logMin) / (logMax - logMin)) * (sBins - 1)),
      ),
    );

  let iterations = 0;
  let converged = false;

  for (let iter = 0; iter < 45; iter++) {
    iterations = iter + 1;
    let maxDiff = 0;
    for (let di = 0; di < dBins; di++) {
      const D = di + 1;
      for (let si = sBins - 2; si >= 0; si--) {
        const S = sGrid[si]!;
        let bestCost = Infinity;
        let bestR = 90;
        for (let rPct = 70; rPct <= 98; rPct += 2) {
          const R = rPct / 100;
          const sR = fsrs6NextRecallStability(D, S, R, 3, w);
          const dR = Math.max(0, Math.min(dBins - 1, Math.round(fsrs6NextDifficulty(D, 3, w)) - 1));
          const sF = fsrs6NextForgetStability(D, S, R, w);
          const dF = Math.max(0, Math.min(dBins - 1, Math.round(fsrs6NextDifficulty(D, 1, w)) - 1));
          const val =
            R * (costRecallMin + (J[dR * sBins + sToIdx(sR)] ?? 0)) +
            (1 - R) * (costLapseMin + (J[dF * sBins + sToIdx(sF)] ?? 0));
          if (val < bestCost) {
            bestCost = val;
            bestR = rPct;
          }
        }
        const idx = di * sBins + si;
        maxDiff = Math.max(maxDiff, Math.abs((J[idx] ?? 0) - bestCost));
        J[idx] = bestCost;
        optR[idx] = bestR;
      }
    }
    if (maxDiff < 1e-3) {
      converged = true;
      break;
    }
  }

  return {
    dBins,
    sBins,
    sTargetDays: maxS,
    optimalR: optR,
    expectedCost: J,
    iterations,
    converged,
  };
}

export function lookupSspMmcRetention(table: SspMmcPolicyTable, d: number, s: number): number {
  const di = Math.max(0, Math.min(table.dBins - 1, Math.round(d) - 1));
  const logMin = Math.log(0.1);
  const logMax = Math.log(table.sTargetDays);
  const si = Math.max(
    0,
    Math.min(
      table.sBins - 1,
      Math.round(((Math.log(Math.max(0.1, s)) - logMin) / (logMax - logMin)) * (table.sBins - 1)),
    ),
  );
  return (table.optimalR[di * table.sBins + si] ?? 90) / 100;
}
