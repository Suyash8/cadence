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
      return "Building";
    case "DECAYING":
      return "Needs Review";
    case "UNVERIFIED":
      return "Not Tested";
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
      return "Review Due";
    case "CORE":
      return "Core Practice";
    case "VERIFY-PROBE":
      return "Quick Check";
    case "REMEDIAL":
      return "Strengthen";
    case "FAST-TRACK":
      return "Stretch";
    case "CARRIED-OVER":
      return "Up Next";
    default:
      return badge;
  }
}

export function formatBlockTitle(block: string): string {
  switch (block) {
    case "recall":
      return "Warm-Up Review";
    case "core":
      return "Focus Practice";
    case "verify_remedial":
      return "Skill Check";
    case "timed_stretch":
      return "Timed Stretch";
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
      return `Memory check for ${skillName} — due right before it starts to fade.`;
    case "VERIFY-PROBE":
      return `Quick confidence check to confirm you have ${skillName} locked in.`;
    case "REMEDIAL":
      return `Targeted rep to strengthen a gap in ${skillName}.`;
    case "FAST-TRACK":
      return `You've been moving fast — here's a harder ${skillName} problem to stretch.`;
    case "CARRIED-OVER":
      return `Carried over from your last session so ${skillName} stays on track.`;
    default:
      return `High-impact ${skillName} problem chosen for your current interview goal.`;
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
      return "How often failures come from picking the wrong approach";
    case "implementation_friction":
      return "Bugs when your chosen approach was already right";
    case "constraint_blindness":
      return "Time-limit misses and unhandled boundary cases";
    case "pressure_collapse":
      return "Drop in clean solves when the timer is running";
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
