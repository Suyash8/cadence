import type { EvidenceTier } from "../types";
import { EVIDENCE_WEIGHTS, OUTCOME_SCORES } from "./constants";

export function getBaseEvidenceWeight(tier: EvidenceTier): number {
  return EVIDENCE_WEIGHTS[tier];
}

/**
 * Computes effective evidence weight w, applying the 0.5x fast-guess down-weight
 * when an MCQ response is faster than 20% of the item's median response time.
 */
export function getEffectiveEvidenceWeight(
  tier: EvidenceTier,
  isMcq: boolean,
  responseTimeMs: number | null,
  medianResponseTimeMs: number | null,
): { weight: number; fastGuessPenalty: boolean } {
  const base = getBaseEvidenceWeight(tier);
  if (
    isMcq &&
    responseTimeMs !== null &&
    medianResponseTimeMs !== null &&
    medianResponseTimeMs > 0 &&
    responseTimeMs < EVIDENCE_WEIGHTS.FAST_MCQ_RT_RATIO * medianResponseTimeMs
  ) {
    return {
      weight: base * EVIDENCE_WEIGHTS.FAST_MCQ_MULTIPLIER,
      fastGuessPenalty: true,
    };
  }
  return { weight: base, fastGuessPenalty: false };
}

/**
 * Maps attempt outcome, hint count, and par ratio to normalized outcome score S in [0, 1].
 */
export function computeOutcomeScore(
  solved: boolean,
  hintsUsed: number,
  elapsedMinutes: number,
  parMinutes: number,
): number {
  if (!solved) {
    return OUTCOME_SCORES.FAIL;
  }
  if (hintsUsed <= 0) {
    const safePar = Math.max(parMinutes, 1);
    const ratio = elapsedMinutes / safePar;
    if (ratio <= OUTCOME_SCORES.FAST_PAR_RATIO) {
      return OUTCOME_SCORES.CLEAN_FAST;
    }
    if (ratio <= OUTCOME_SCORES.NORMAL_PAR_RATIO) {
      return OUTCOME_SCORES.CLEAN_NORMAL;
    }
    return OUTCOME_SCORES.CLEAN_SLOW;
  }
  if (hintsUsed === 1) {
    return OUTCOME_SCORES.HINT_1;
  }
  if (hintsUsed === 2) {
    return OUTCOME_SCORES.HINT_2;
  }
  return OUTCOME_SCORES.HINT_3_PLUS;
}

/**
 * Only T1 (server-verified / in-app timed) clean (hint 0) solves count toward
 * counted_solves and CONFIRMED. External / self-reported T2-T4 evidence cannot
 * confirm a skill on its own.
 */
export function isCleanCountedSolve(
  tier: EvidenceTier,
  solved: boolean,
  hintsUsed: number,
): boolean {
  return solved && hintsUsed === 0 && tier === "T1";
}
