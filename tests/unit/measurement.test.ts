import { describe, expect, it } from "vitest";
import { computeMeasurementSummary } from "@/lib/ux/measurement";

describe("computeMeasurementSummary", () => {
  it("returns zero assessed, null mean, and locked odds for a fresh 120-skill state", () => {
    const freshSkills = Array.from({ length: 120 }, () => ({
      p_mastery: 0.1,
      counted_solves: 0,
      assisted_solves: 0,
      last_evidence_at: null,
      verification_state: "UNVERIFIED",
    }));

    expect(computeMeasurementSummary(freshSkills)).toEqual({
      totalSkills: 120,
      assessedSkillCount: 0,
      verifiedSkillCount: 0,
      meanAssessedMasteryPct: null,
      evidenceThreshold: 16,
      oddsUnlocked: false,
    });
  });

  it("counts a single T3 miss as assessed with non-null mean while verifiedSkillCount stays 0", () => {
    const skills = Array.from({ length: 120 }, (_, i) =>
      i === 0
        ? {
            p_mastery: 0.08,
            counted_solves: 0,
            assisted_solves: 0,
            last_evidence_at: 1_700_000_000_000,
            verification_state: "PROVISIONAL",
          }
        : {
            p_mastery: 0.1,
            counted_solves: 0,
            assisted_solves: 0,
            last_evidence_at: null,
            verification_state: "UNVERIFIED",
          },
    );

    const summary = computeMeasurementSummary(skills);
    expect(summary.totalSkills).toBe(120);
    expect(summary.assessedSkillCount).toBe(1);
    expect(summary.verifiedSkillCount).toBe(0);
    expect(summary.meanAssessedMasteryPct).toBe(8);
    expect(summary.evidenceThreshold).toBe(16);
    expect(summary.oddsUnlocked).toBe(false);
  });

  it("counts a CONFIRMED skill with counted_solves > 0 as verified", () => {
    const skills = [
      {
        p_mastery: 0.85,
        counted_solves: 1,
        assisted_solves: 0,
        last_evidence_at: 1_700_000_000_000,
        verification_state: "CONFIRMED",
      },
      {
        p_mastery: 0.9,
        counted_solves: 0,
        assisted_solves: 1,
        last_evidence_at: 1_700_000_000_000,
        verification_state: "CONFIRMED",
      },
      {
        p_mastery: 0.1,
        counted_solves: 0,
        assisted_solves: 0,
        last_evidence_at: null,
        verification_state: "UNVERIFIED",
      },
    ];

    const summary = computeMeasurementSummary(skills);
    expect(summary.assessedSkillCount).toBe(2);
    expect(summary.verifiedSkillCount).toBe(1);
    expect(summary.meanAssessedMasteryPct).toBe(88);
    expect(summary.oddsUnlocked).toBe(false);
  });
});
