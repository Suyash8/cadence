// src/lib/ux/datedPlanSummary.ts — Computes dated interview sprint plan summary ("18 days, 23 skills, 2.0 hours/day").

export interface DatedPlanSummary {
  daysRemaining: number;
  sprintDays: number;
  dayNumber: number;
  prioritySkillsCount: number;
  skippedSkillsCount: number;
  dailyHours: number;
  headline: string;
}

export function computeSprintDaysFromDate(
  targetDateIso: string,
  nowMs = Date.now(),
): number | null {
  if (!targetDateIso) return null;
  const targetMs = Date.parse(`${targetDateIso}T23:59:59Z`);
  if (!Number.isFinite(targetMs)) return null;
  const diffDays = Math.ceil((targetMs - nowMs) / 86_400_000);
  if (diffDays <= 0) return 7;
  return Math.max(7, Math.min(90, diffDays));
}

export function buildDatedPlanSummary(params: {
  sprintDays: number;
  dayNumber: number;
  dailyMinutes: number;
  plannedSkillsCount: number;
  totalDagSkills: number;
}): DatedPlanSummary {
  const sprintDays = Math.max(1, params.sprintDays || 15);
  const dayNumber = Math.max(1, Math.min(sprintDays, params.dayNumber || 1));
  const daysRemaining = Math.max(1, sprintDays - dayNumber + 1);
  const dailyHours = Number(Math.max(0.5, (params.dailyMinutes || 120) / 60).toFixed(1));
  const totalDagSkills = Math.max(1, params.totalDagSkills || 120);
  const prioritySkillsCount = Math.max(
    1,
    Math.min(totalDagSkills, params.plannedSkillsCount || Math.min(24, totalDagSkills)),
  );
  const skippedSkillsCount = Math.max(0, totalDagSkills - prioritySkillsCount);

  return {
    daysRemaining,
    sprintDays,
    dayNumber,
    prioritySkillsCount,
    skippedSkillsCount,
    dailyHours,
    headline: `${daysRemaining} ${daysRemaining === 1 ? "day" : "days"} left. Focusing on ${prioritySkillsCount} ${prioritySkillsCount === 1 ? "skill" : "skills"}, about ${dailyHours} ${dailyHours === 1 ? "hour" : "hours"} a day.`,
  };
}
