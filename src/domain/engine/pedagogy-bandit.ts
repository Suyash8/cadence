// src/domain/engine/pedagogy-bandit.ts — 4-Arm Disjoint LinUCB Contextual Bandit (320 bytes/user)
// Arms: 0=WorkedExample+Skeleton, 1=WorkedExample+Blank, 2=ProductiveFailure+Skeleton, 3=ProductiveFailure+Blank
// Context x (d=4): [1, p_mastery, domain_procedural_ratio, user_fatigue_index]

export interface LinUcbArm {
  readonly AInv: Float32Array; // 4x4 inverse design matrix (16 floats = 64 bytes)
  readonly b: Float32Array; // 4x1 reward-weighted feature vector (16 bytes)
}

export function createLinUcbArm(): LinUcbArm {
  const AInv = new Float32Array(16);
  // Identity matrix I_4
  AInv[0] = 1;
  AInv[5] = 1;
  AInv[10] = 1;
  AInv[15] = 1;
  return { AInv, b: new Float32Array(4) };
}

export function createPedagogyBanditArms(): LinUcbArm[] {
  return [createLinUcbArm(), createLinUcbArm(), createLinUcbArm(), createLinUcbArm()];
}

export function selectPedagogyArm(
  arms: readonly LinUcbArm[],
  x: readonly [number, number, number, number],
  alpha = 0.65,
): { armIndex: number; ucbScores: number[] } {
  const scores: number[] = [];
  let bestIdx = 0;
  let bestVal = -Infinity;

  for (let a = 0; a < arms.length; a++) {
    const { AInv, b } = arms[a]!;
    let mean = 0;
    let quad = 0;
    for (let i = 0; i < 4; i++) {
      let thetaI = 0;
      let axI = 0;
      for (let j = 0; j < 4; j++) {
        const entry = AInv[i * 4 + j] ?? 0;
        thetaI += entry * (b[j] ?? 0);
        axI += entry * x[j]!;
      }
      mean += thetaI * x[i]!;
      quad += x[i]! * axI;
    }
    const ucb = mean + alpha * Math.sqrt(Math.max(0, quad));
    scores.push(ucb);
    if (ucb > bestVal) {
      bestVal = ucb;
      bestIdx = a;
    }
  }

  return { armIndex: bestIdx, ucbScores: scores };
}

/**
 * Sherman-Morrison O(d^2) rank-1 inverse update — preserves symmetry & positive definiteness.
 * Triggered strictly on delayed >= 48h spaced-retention rewards.
 */
export function updateLinUcbArm(
  arm: LinUcbArm,
  x: readonly [number, number, number, number],
  delayedReward: number,
): void {
  const Ax = new Float32Array(4);
  let denom = 1.0;
  for (let i = 0; i < 4; i++) {
    let sum = 0;
    for (let j = 0; j < 4; j++) {
      sum += (arm.AInv[i * 4 + j] ?? 0) * x[j]!;
    }
    Ax[i] = sum;
    denom += x[i]! * sum;
  }

  for (let i = 0; i < 4; i++) {
    arm.b[i] = (arm.b[i] ?? 0) + delayedReward * x[i]!;
    for (let j = 0; j < 4; j++) {
      arm.AInv[i * 4 + j] = (arm.AInv[i * 4 + j] ?? 0) - ((Ax[i] ?? 0) * (Ax[j] ?? 0)) / denom;
    }
  }
}
