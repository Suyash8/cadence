// src/domain/engine/state-fusion.ts — BKT-F + Glicko-2 Volatility + Speed-Accuracy Fluency

export function computeFluencyMultiplier(
  solved: boolean,
  elapsedSec: number,
  parFluentSec: number,
  parCompetentSec: number,
  hintsUsed: number,
): number {
  if (!solved) return 0.0;
  const hintDecay = hintsUsed === 0 ? 1.0 : hintsUsed === 1 ? 0.65 : 0.3;
  if (elapsedSec <= parFluentSec) return 1.15 * hintDecay; // Compiled procedural reflex
  if (elapsedSec <= parCompetentSec) return 1.0 * hintDecay; // Solid interview pace
  const ratio = elapsedSec / Math.max(1, parCompetentSec);
  return Math.max(0.42, (1.0 / (1 + 0.45 * Math.log(ratio))) * hintDecay);
}

export function updateBktWithForgetting(
  pMasteryPrev: number,
  fsrsRetrievability: number,
  solved: boolean,
  fluencyMult: number,
  isMcq: boolean,
  jolSurpriseMult = 1.0, // 1.0 normal, up to 2.5 on high-confidence failure
): number {
  const pDecayed =
    0.08 + (pMasteryPrev - 0.08) * Math.pow(Math.max(0.01, fsrsRetrievability), 0.35);
  const pSlip = 0.09;
  const pGuess = isMcq ? 0.25 : 0.05;
  const effWeight = solved
    ? Math.min(1.25, Math.max(0.1, fluencyMult))
    : Math.min(2.5, Math.max(0.5, jolSurpriseMult));
  const likL = solved ? Math.pow(1 - pSlip, effWeight) : Math.pow(pSlip, effWeight);
  const likN = solved ? Math.pow(pGuess, effWeight) : Math.pow(1 - pGuess, effWeight);
  const post = (pDecayed * likL) / (pDecayed * likL + (1 - pDecayed) * likN);
  const pTransit = solved ? 0.14 * fluencyMult : 0.03;
  return Math.max(0.02, Math.min(0.995, post + (1 - post) * pTransit));
}

export function updateGlicko2(
  elo: number,
  rd: number,
  vol: number,
  oppDiff: number,
  scoreS: number,
  tau = 0.5,
): { elo: number; rd: number; vol: number } {
  const mu = (elo - 1500) / 173.7178;
  const phi = Math.max(35, Math.min(350, rd)) / 173.7178;
  const muJ = (oppDiff - 1500) / 173.7178;
  const phiJ = 100 / 173.7178;
  const g = 1 / Math.sqrt(1 + (3 * phiJ * phiJ) / (Math.PI * Math.PI));
  const E = 1 / (1 + Math.exp(-g * (mu - muJ)));
  const v = 1 / Math.max(1e-6, g * g * E * (1 - E));
  const delta = v * g * (scoreS - E);

  const volNext = Math.min(
    0.15,
    Math.max(
      0.03,
      vol * Math.exp(Math.min(0.2, (delta * delta - phi * phi - v) / (2 * tau * tau + 10))),
    ),
  );
  const phiStar = Math.sqrt(phi * phi + volNext * volNext);
  const phiNext = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muNext = mu + phiNext * phiNext * g * (scoreS - E);

  return {
    elo: Math.max(600, Math.min(2600, 1500 + 173.7178 * muNext)),
    rd: Math.max(35, Math.min(350, 173.7178 * phiNext)),
    vol: volNext,
  };
}
