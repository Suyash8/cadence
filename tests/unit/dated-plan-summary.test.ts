import { describe, expect, it } from "vitest";
import { buildDatedPlanSummary, computeSprintDaysFromDate } from "@/lib/ux/datedPlanSummary";

describe("P1-3: Dated interview sprint plan summary", () => {
  it("computes bounded sprint days from target interview date and formats dated plan headline", () => {
    const nowMs = Date.UTC(2026, 6, 1, 12, 0, 0);
    expect(computeSprintDaysFromDate("2026-07-19", nowMs)).toBe(19);
    expect(computeSprintDaysFromDate("2026-07-02", nowMs)).toBe(7); // clamped to min 7

    const summary = buildDatedPlanSummary({
      sprintDays: 18,
      dayNumber: 1,
      dailyMinutes: 126,
      plannedSkillsCount: 23,
      totalDagSkills: 120,
    });
    expect(summary.daysRemaining).toBe(18);
    expect(summary.prioritySkillsCount).toBe(23);
    expect(summary.skippedSkillsCount).toBe(97);
    expect(summary.dailyHours).toBe(2.1);
    expect(summary.headline).toBe("18 days left. Focusing on 23 skills, about 2.1 hours a day.");
  });
});
