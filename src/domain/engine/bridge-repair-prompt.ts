// src/domain/engine/bridge-repair-prompt.ts — 1-Click Surgical Repair Prompt Generator

export interface ValidationIssue {
  path: string;
  message: string;
  expected?: string;
}

export function buildOneClickRepairPrompt(
  promptId: string,
  issues: readonly ValidationIssue[],
  validSkillIds: readonly string[],
): string {
  const numbered = issues
    .slice(0, 12)
    .map(
      (iss, i) =>
        `${i + 1}. Field \`${iss.path}\`: ${iss.message}${iss.expected ? ` (Expected: ${iss.expected})` : ""}`,
    )
    .join("\n");

  return [
    `Your previous JSON bundle for Cadence (prompt_id="${promptId}") failed validation on ${issues.length} item(s):`,
    ``,
    numbered,
    ``,
    `Valid skill_id values you may use: ${JSON.stringify(validSkillIds.slice(0, 20))}`,
    ``,
    `FIX INSTRUCTIONS:`,
    `- Return the COMPLETE corrected JSON object (not a partial diff).`,
    `- Keep all previously valid lessons, drills, and cards intact.`,
    `- Do not include <script> tags or raw HTML; use plain Markdown and JSON only.`,
  ].join("\n");
}
