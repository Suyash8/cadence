export const FAILURE_TAG_LABELS: Record<string, string> = {
  wrong_pattern: "Chose the wrong pattern",
  implementation_bug: "Implementation bug",
  off_by_one: "Off-by-one error",
  pointer_null: "Null or pointer bug",
  edge_case_overflow: "Missed an edge case",
  tle_complexity: "Too slow (time complexity)",
  sql_join_logic: "SQL join or grouping issue",
  concept_gap: "Missing core concept",
  careless_read: "Misread the prompt",
  timeout: "Ran out of time",
};

export const FAILURE_TAG_SHORT_LABELS: Record<string, string> = {
  wrong_pattern: "Wrong pattern",
  implementation_bug: "Code bug",
  off_by_one: "Off-by-one",
  pointer_null: "Null/pointer",
  edge_case_overflow: "Edge case",
  tle_complexity: "Too slow",
  sql_join_logic: "Join logic",
  concept_gap: "Concept gap",
  careless_read: "Misread",
  timeout: "Timed out",
};

export const FAILURE_TAG_ORDER = [
  "wrong_pattern",
  "edge_case_overflow",
  "implementation_bug",
  "off_by_one",
  "tle_complexity",
  "concept_gap",
  "sql_join_logic",
  "pointer_null",
  "careless_read",
  "timeout",
] as const;

export function formatFailureTag(tag: string, short = false): string {
  if (short && FAILURE_TAG_SHORT_LABELS[tag]) {
    return FAILURE_TAG_SHORT_LABELS[tag]!;
  }
  if (FAILURE_TAG_LABELS[tag]) {
    return FAILURE_TAG_LABELS[tag]!;
  }
  return tag.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatVerificationState(state: string): string {
  switch (state) {
    case "CONFIRMED":
      return "Mastered";
    case "PROVISIONAL":
      return "In progress";
    case "DECAYING":
      return "Needs review";
    case "UNVERIFIED":
      return "Not tested";
    default:
      return state;
  }
}

export function formatDomainLabel(domain: string): string {
  switch (domain) {
    case "dsa":
      return "Algorithms & Data Structures";
    case "sql":
      return "SQL & Databases";
    case "core_cs":
      return "Core CS";
    default:
      return domain;
  }
}

export function formatDomainShort(domain: string): string {
  switch (domain) {
    case "dsa":
      return "Algorithms";
    case "sql":
      return "SQL";
    case "core_cs":
      return "Core CS";
    default:
      return domain;
  }
}

export function formatBadgeLabel(badge: string): string {
  switch (badge) {
    case "FSRS-DUE":
      return "Review due";
    case "CORE":
      return "Core practice";
    case "VERIFY-PROBE":
      return "Quick check";
    case "REMEDIAL":
      return "Strengthen";
    case "FAST-TRACK":
      return "Stretch";
    case "CARRIED-OVER":
      return "Up next";
    default:
      return badge;
  }
}

export function formatBlockTitle(block: string): string {
  switch (block) {
    case "recall":
      return "Warm-up";
    case "core":
      return "Focus practice";
    case "verify_remedial":
      return "Skill check";
    case "timed_stretch":
      return "Timed stretch";
    default:
      return block;
  }
}

export function formatRelativeDays(days: number): string {
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  const weeks = Math.round(days / 7);
  return weeks === 1 ? "1 week ago" : `${weeks} weeks ago`;
}

export function formatNextReview(days: number | null): string | null {
  if (days === null || !Number.isFinite(days)) return null;
  const rounded = Math.max(1, Math.round(days));
  return rounded === 1 ? "Next review tomorrow" : `Next review in ${rounded} days`;
}

export function explainPlanItemReason(params: {
  badge: string;
  skillName: string;
  recentFailureTag?: string | null;
  recentFailureDays?: number | null;
}): string {
  const { badge, skillName, recentFailureTag, recentFailureDays } = params;
  if (recentFailureTag) {
    const issue = formatFailureTag(recentFailureTag).toLowerCase();
    const when =
      recentFailureDays !== null && recentFailureDays !== undefined
        ? ` ${formatRelativeDays(recentFailureDays)}`
        : "";
    return `Scheduled because you ${issue.startsWith("missed") || issue.startsWith("chose") || issue.startsWith("ran") || issue.startsWith("misread") ? issue : `hit a ${issue}`} in ${skillName}${when}.`;
  }
  switch (badge) {
    case "FSRS-DUE":
      return `${skillName}: due now, before it fades.`;
    case "VERIFY-PROBE":
      return `${skillName}: a quick check to confirm it stuck.`;
    case "REMEDIAL":
      return `${skillName}: one more rep on a known gap.`;
    case "FAST-TRACK":
      return `${skillName}: a harder ${skillName} problem, since you have been moving fast.`;
    case "CARRIED-OVER":
      return `${skillName}: carried over from your last session.`;
    default:
      return `${skillName}: picked because it moves your loop the most.`;
  }
}

export function formatAxisLabel(axisKey: string): string {
  switch (axisKey) {
    case "pattern_blindness":
      return "Pattern Recognition";
    case "implementation_friction":
      return "Coding Accuracy";
    case "constraint_blindness":
      return "Edge Cases & Speed";
    case "pressure_collapse":
      return "Timed Performance";
    case "calibration_drift":
      return "Confidence Accuracy";
    default:
      return axisKey;
  }
}

export function formatAxisHint(axisKey: string): string {
  switch (axisKey) {
    case "pattern_blindness":
      return "How often the wrong approach causes the miss";
    case "implementation_friction":
      return "Bugs when the approach was right";
    case "constraint_blindness":
      return "Timeouts and unhandled edge cases";
    case "pressure_collapse":
      return "Clean solves that fall apart on the clock";
    case "calibration_drift":
      return "Gap between how confident you felt and the result";
    default:
      return "";
  }
}

export function formatBridgeTrigger(trigger: string): string {
  switch (trigger) {
    case "LOW_INVENTORY":
      return "Running low on fresh problems";
    case "MATERIAL_EXHAUSTED":
      return "Out of unseen problems";
    case "LEVEL_BELOW_FLOOR":
      return "Need gentler warm-up problems";
    case "ANOMALOUS_PROFILE":
      return "Skill gap worth double-checking";
    case "UNCOVERED_TOPIC":
      return "Custom topic request";
    default:
      return trigger;
  }
}

export function formatTargetLanguage(lang: string): string {
  switch (lang) {
    case "python":
      return "Python";
    case "cpp":
      return "C++";
    case "java":
      return "Java";
    case "go":
      return "Go";
    default:
      return lang;
  }
}

export interface BundleCounts {
  micro_lessons: readonly unknown[];
  dsa_problems: readonly unknown[];
  sql_drills: readonly unknown[];
  core_cs_cards: readonly unknown[];
  nodes: readonly unknown[];
  plan_hints: readonly unknown[];
}

/**
 * One sentence describing everything a validated bundle will import. Every part of the bundle is
 * counted, plan hints included: a Company Sprint bundle carries 2-4 plan hints, and a summary
 * that leaves them out reads as if the sprint arrived with nothing to prioritise.
 */
export function describeBundleCounts(bundle: BundleCounts): string {
  const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
  return (
    [
      `Valid. ${plural(bundle.micro_lessons.length, "lesson", "lessons")}`,
      plural(bundle.dsa_problems.length, "problem", "problems"),
      plural(bundle.sql_drills.length, "SQL drill", "SQL drills"),
      plural(bundle.core_cs_cards.length, "card", "cards"),
      plural(bundle.nodes.length, "skill", "skills"),
      plural(bundle.plan_hints.length, "plan hint", "plan hints"),
    ].join(", ") + "."
  );
}
