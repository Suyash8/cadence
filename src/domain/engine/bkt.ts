import { BKT_CONSTANTS } from "./constants";
import { clamp } from "./elo";

export function getTemperedExponent(weight: number, solved: boolean, hintsUsed: number): number {
  if (!solved || hintsUsed <= 0) {
    return weight * BKT_CONSTANTS.HINT_EXPONENT_CLEAN;
  }
  if (hintsUsed === 1) {
    return weight * BKT_CONSTANTS.HINT_EXPONENT_1;
  }
  return weight * BKT_CONSTANTS.HINT_EXPONENT_2PLUS;
}

export function updateBkt(
  pMastery: number,
  solved: boolean,
  weight: number,
  hintsUsed: number,
  isMcq: boolean,
): { nextMastery: number; posterior: number; exponent: number } {
  const p = clamp(pMastery, 0, 1);
  const pSlip = BKT_CONSTANTS.P_SLIP;
  const pGuess = isMcq ? BKT_CONSTANTS.P_GUESS_MCQ : BKT_CONSTANTS.P_GUESS_DEFAULT;
  const pTransit = BKT_CONSTANTS.P_TRANSIT_BASE * weight;
  const exponent = getTemperedExponent(weight, solved, hintsUsed);

  const likelihoodLearned = solved ? Math.pow(1 - pSlip, exponent) : Math.pow(pSlip, exponent);
  const likelihoodNotLearned = solved ? Math.pow(pGuess, exponent) : Math.pow(1 - pGuess, exponent);

  const numerator = p * likelihoodLearned;
  const denominator = numerator + (1 - p) * likelihoodNotLearned;
  const posterior = denominator > 0 ? numerator / denominator : p;
  const nextMastery = clamp(posterior + (1 - posterior) * pTransit, 0, 1);

  return { nextMastery, posterior, exponent };
}
