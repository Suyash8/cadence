// src/lib/ux/measurement.ts
// Single source of truth for assessed vs verified skill measurement across /profile, /practice, /roadmap, and /plan/today.

export const DEFAULT_EVIDENCE_THRESHOLD = 16;

export interface SkillMeasurementLike {
  p_mastery: number;
  counted_solves?: number;
  assisted_solves?: number;
  last_evidence_at?: number | null;
  verification_state?: string;
}

export interface MeasurementSummary {
  totalSkills: number;
  assessedSkillCount: number; // skills with any recorded evidence (T1, T2 or T3)
  verifiedSkillCount: number; // skills with at least one T1 counted solve
  meanAssessedMasteryPct: number | null; // null when assessedSkillCount === 0
  evidenceThreshold: number; // 16, unchanged
  oddsUnlocked: boolean; // assessedSkillCount >= evidenceThreshold
}

export function isSkillAssessed(skill: SkillMeasurementLike): boolean {
  return (
    (skill.last_evidence_at !== null && skill.last_evidence_at !== undefined) ||
    (skill.counted_solves ?? 0) > 0 ||
    (skill.assisted_solves ?? 0) > 0
  );
}

export function isSkillVerified(skill: SkillMeasurementLike): boolean {
  return skill.verification_state === "CONFIRMED" && (skill.counted_solves ?? 0) > 0;
}

export function computeMeasurementSummary(
  skills: readonly SkillMeasurementLike[],
  evidenceThreshold = DEFAULT_EVIDENCE_THRESHOLD,
): MeasurementSummary {
  let assessedSkillCount = 0;
  let verifiedSkillCount = 0;
  let assessedMasterySum = 0;

  for (const skill of skills) {
    if (isSkillAssessed(skill)) {
      assessedSkillCount += 1;
      assessedMasterySum += skill.p_mastery;
    }
    if (isSkillVerified(skill)) {
      verifiedSkillCount += 1;
    }
  }

  return {
    totalSkills: skills.length,
    assessedSkillCount,
    verifiedSkillCount,
    meanAssessedMasteryPct:
      assessedSkillCount > 0 ? Math.round((assessedMasterySum / assessedSkillCount) * 100) : null,
    evidenceThreshold,
    oddsUnlocked: assessedSkillCount >= evidenceThreshold,
  };
}
