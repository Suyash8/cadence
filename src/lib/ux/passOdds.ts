// src/lib/ux/passOdds.ts — Single source of truth for evidence-gated hiring pass odds & priors.

export const MIN_CALIBRATED_SKILLS_FOR_ODDS = 16;

export interface SkillEvidenceLike {
  p_mastery: number;
  counted_solves?: number;
  assisted_solves?: number;
  last_evidence_at?: number | null;
}

export interface EvidenceSummary {
  calibratedSkillCount: number;
  totalSkillCount: number;
  threshold: number;
  hasEnoughSignal: boolean;
  status: "insufficient_signal" | "calibrated";
  progressText: string;
  priorRangePct: [number, number] | null;
}

export function isSkillCalibrated(skill: SkillEvidenceLike): boolean {
  return (
    (skill.last_evidence_at !== null && skill.last_evidence_at !== undefined) ||
    (skill.counted_solves ?? 0) > 0 ||
    (skill.assisted_solves ?? 0) > 0
  );
}

/**
 * Computes a single consistent evidence summary across /onboarding, /api/profile, and /profile.
 * Below MIN_CALIBRATED_SKILLS_FOR_ODDS, no single-point pass percentage is shown;
 * instead callers display `progressText` and an optional wide prior range.
 */
export function computeEvidenceSummary(
  skills: readonly SkillEvidenceLike[],
  threshold = MIN_CALIBRATED_SKILLS_FOR_ODDS,
): EvidenceSummary {
  const calibrated = skills.filter(isSkillCalibrated);
  const calibratedSkillCount = calibrated.length;
  const totalSkillCount = skills.length;
  const hasEnoughSignal = calibratedSkillCount >= threshold;

  let priorRangePct: [number, number] | null = null;
  if (calibratedSkillCount > 0) {
    const meanMastery =
      calibrated.reduce((acc, s) => acc + Math.min(1, Math.max(0, s.p_mastery)), 0) /
      calibratedSkillCount;
    const center = Math.round(Math.min(80, Math.max(20, 20 + meanMastery * 60)));
    const halfWidth = Math.max(10, Math.round(18 - (calibratedSkillCount / threshold) * 8));
    priorRangePct = [Math.max(5, center - halfWidth), Math.min(95, center + halfWidth)];
  }

  return {
    calibratedSkillCount,
    totalSkillCount,
    threshold,
    hasEnoughSignal,
    status: hasEnoughSignal ? "calibrated" : "insufficient_signal",
    progressText: `Not enough signal yet — ${calibratedSkillCount} of ${threshold} skills calibrated`,
    priorRangePct,
  };
}

/**
 * Computes the same prior range from diagnostic domain theta estimates on Step 3 of onboarding
 * so onboarding and /profile never contradict each other.
 */
export function computeDiagnosticPriorRange(
  domainEstimates: Record<string, { theta: number; count: number } | undefined>,
): {
  probedDomains: number;
  answeredCount: number;
  priorRangePct: [number, number] | null;
  progressText: string;
} {
  const active = Object.values(domainEstimates).filter(
    (v): v is { theta: number; count: number } => Boolean(v && v.count > 0),
  );
  const answeredCount = active.reduce((acc, v) => acc + v.count, 0);
  if (active.length === 0) {
    return {
      probedDomains: 0,
      answeredCount: 0,
      priorRangePct: null,
      progressText: `Not enough signal yet — 0 of ${MIN_CALIBRATED_SKILLS_FOR_ODDS} skills calibrated`,
    };
  }
  const avgTheta = active.reduce((acc, v) => acc + v.theta, 0) / active.length;
  const approxMastery = 1 / (1 + Math.exp(-avgTheta));
  const center = Math.round(Math.min(80, Math.max(20, 20 + approxMastery * 60)));
  const low = Math.max(5, center - 15);
  const high = Math.min(95, center + 15);
  return {
    probedDomains: active.length,
    answeredCount,
    priorRangePct: [low, high],
    progressText: `Not enough signal yet — ${Math.min(answeredCount, MIN_CALIBRATED_SKILLS_FOR_ODDS)} of ${MIN_CALIBRATED_SKILLS_FOR_ODDS} skills calibrated`,
  };
}
