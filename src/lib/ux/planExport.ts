// src/lib/ux/planExport.ts — Export Cadence's dated interview sprint plan to Markdown (Notion/Obsidian/etc).
import { buildDatedPlanSummary } from "./datedPlanSummary";

export interface ExportPlanItem {
  item_id: string;
  title: string;
  domain: string;
  expected_minutes: number;
  completed: boolean;
  subskills: string[];
}

export function exportPlanToMarkdown(params: {
  localDate: string;
  sprintDays: number;
  dayNumber: number;
  dailyMinutes: number;
  items: readonly ExportPlanItem[];
  totalDagSkills: number;
}): string {
  const uniqueSkills = new Set<string>();
  for (const it of params.items) {
    for (const s of it.subskills) uniqueSkills.add(s);
  }
  const summary = buildDatedPlanSummary({
    sprintDays: params.sprintDays,
    dayNumber: params.dayNumber,
    dailyMinutes: params.dailyMinutes,
    plannedSkillsCount: uniqueSkills.size || Math.min(23, params.totalDagSkills),
    totalDagSkills: params.totalDagSkills,
  });

  const lines: string[] = [
    `# Cadence Interview Sprint Plan — Day ${summary.dayNumber} of ${summary.sprintDays} (${params.localDate})`,
    "",
    `> **${summary.headline}**`,
    "",
    "## Today's Priority Queue",
    "",
  ];

  if (params.items.length === 0) {
    lines.push("- No items scheduled for today.");
  } else {
    for (const it of params.items) {
      const box = it.completed ? "[x]" : "[ ]";
      lines.push(
        `- ${box} **${it.title}** (${it.domain.toUpperCase()} · ${it.expected_minutes}m) — \`${it.subskills.join(", ")}\``,
      );
    }
  }

  lines.push(
    "",
    "## What You Are Skipping",
    "",
    `Cadence is intentionally skipping **${summary.skippedSkillsCount}** lower-ROI skills from the ${params.totalDagSkills}-node graph so you spend your ${summary.dailyHours} hours/day only on bottlenecks that move your interview loop.`,
    "",
  );

  return lines.join("\n");
}
