import { ELO_CONSTANTS, SIGMA_CONSTANTS } from "./constants";

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function expectedScore(elo: number, difficulty: number): number {
  return 1 / (1 + Math.pow(10, (difficulty - elo) / ELO_CONSTANTS.LOGISTIC_SCALE));
}

export function computeK(sigma: number): number {
  return clamp(
    (ELO_CONSTANTS.K_BASE * sigma) / ELO_CONSTANTS.K_SIGMA_REF,
    ELO_CONSTANTS.K_MIN,
    ELO_CONSTANTS.K_MAX,
  );
}

export function updateElo(
  elo: number,
  sigma: number,
  difficulty: number,
  scoreS: number,
  weight: number,
): { nextElo: number; expected: number; k: number; delta: number } {
  const expected = expectedScore(elo, difficulty);
  const k = computeK(sigma);
  const delta = k * weight * (scoreS - expected);
  const nextElo = clamp(elo + delta, ELO_CONSTANTS.MIN, ELO_CONSTANTS.MAX);
  return { nextElo, expected, k, delta };
}

export function updateSigma(sigma: number, isNewArchetype: boolean, weight: number): number {
  const f = isNewArchetype
    ? SIGMA_CONSTANTS.NEW_ARCHETYPE_FACTOR
    : SIGMA_CONSTANTS.REPEAT_ARCHETYPE_FACTOR;
  const next = sigma * (1 - (1 - f) * weight);
  return clamp(next, SIGMA_CONSTANTS.MIN, SIGMA_CONSTANTS.MAX);
}

export function computeIdleSigma(sigma: number, idleDays: number): number {
  if (idleDays <= SIGMA_CONSTANTS.IDLE_GRACE_DAYS) {
    return clamp(sigma, SIGMA_CONSTANTS.MIN, SIGMA_CONSTANTS.MAX);
  }
  const extraDays = Math.floor(idleDays - SIGMA_CONSTANTS.IDLE_GRACE_DAYS);
  return Math.min(SIGMA_CONSTANTS.MAX, sigma + extraDays * SIGMA_CONSTANTS.IDLE_DAILY_GROWTH);
}
