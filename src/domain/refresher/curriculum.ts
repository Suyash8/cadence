import rawCurriculum from "@/data/systems-10w.json";

export type TopicBaseline = "solid" | "partial" | "rebuild";
export type LeitnerBucket = 1 | 2 | 3 | 4;

export const LEITNER_INTERVAL_DAYS: Record<LeitnerBucket, number> = {
  1: 1,
  2: 3,
  3: 7,
  4: 14,
};

export interface RefresherLoopStep {
  step: number;
  name: string;
  minutes: number;
  rule: string;
}

export interface RefresherTopic {
  id: string;
  title: string;
  baseline: TopicBaseline;
  keyChecks: string[];
}

export interface RefresherLab {
  id: string;
  title: string;
  proofRequirement: string;
  requiresProof: boolean;
}

export interface RefresherInitialMisconception {
  thought: string;
  reality: string;
  fix: string;
}

export interface RefresherModule {
  id: string;
  weeks: string;
  title: string;
  weight: number;
  primaryResource: string;
  dsaTrack: {
    patterns: string[];
    targetProblems: number;
  };
  topics: RefresherTopic[];
  labs: RefresherLab[];
  initialMisconceptions: RefresherInitialMisconception[];
}

export interface RefresherCurriculum {
  trackId: string;
  title: string;
  subtitle: string;
  dailyBudgetMinutes: number;
  dailyLoop: RefresherLoopStep[];
  modules: RefresherModule[];
}

export interface TopicProgressState {
  checkedKeys: number[];
  completed: boolean;
  bucket: LeitnerBucket;
  nextReviewDay: string | null;
  lastReviewedAt: number | null;
  notes: string;
}

export interface LabProgressState {
  completed: boolean;
  commitUrl: string;
  benchmarkNote: string;
  completedAt: number | null;
  aiCritique?: string;
}

export interface DsaModuleProgress {
  solved: number;
  recentLog: string;
}

export interface MisconceptionEntry {
  id: string;
  moduleId: string;
  topicId: string | null;
  thought: string;
  reality: string;
  fix: string;
  source: "seed" | "manual" | "ai";
  createdAt: number;
}

export const SYSTEMS_10W_CURRICULUM = rawCurriculum as RefresherCurriculum;

export function findTopic(
  topicId: string,
  curriculum: RefresherCurriculum = SYSTEMS_10W_CURRICULUM,
): { module: RefresherModule; topic: RefresherTopic } | null {
  for (const mod of curriculum.modules) {
    const topic = mod.topics.find((t) => t.id === topicId);
    if (topic) return { module: mod, topic };
  }
  return null;
}

export function findLab(
  labId: string,
  curriculum: RefresherCurriculum = SYSTEMS_10W_CURRICULUM,
): { module: RefresherModule; lab: RefresherLab } | null {
  for (const mod of curriculum.modules) {
    const lab = mod.labs.find((l) => l.id === labId);
    if (lab) return { module: mod, lab };
  }
  return null;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function addDaysToDayKey(dayKey: string, days: number): string {
  const parts = dayKey.split("-");
  let year = Number.parseInt(parts[0] ?? "2026", 10) || 2026;
  let month = Number.parseInt(parts[1] ?? "1", 10) || 1;
  let day = Number.parseInt(parts[2] ?? "1", 10) || 1;

  for (let i = 0; i < days; i++) {
    day += 1;
    if (day > daysInMonth(year, month)) {
      day = 1;
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function advanceLeitner(
  currentBucket: LeitnerBucket,
  remembered: boolean,
  todayKey: string,
): { bucket: LeitnerBucket; nextReviewDay: string } {
  const nextBucket: LeitnerBucket = remembered
    ? (Math.min(4, currentBucket + 1) as LeitnerBucket) || 1
    : 1;
  const interval = LEITNER_INTERVAL_DAYS[nextBucket];
  return {
    bucket: nextBucket,
    nextReviewDay: addDaysToDayKey(todayKey, interval),
  };
}

export function computeRefresherProgress(
  curriculum: RefresherCurriculum,
  topics: Record<string, TopicProgressState>,
  labs: Record<string, LabProgressState>,
  dsa: Record<string, DsaModuleProgress>,
  todayKey: string,
) {
  let weightedPct = 0;
  let totalWeight = 0;
  let totalDsaSolved = 0;
  let totalDsaTarget = 0;
  let completedTopicsCount = 0;
  let totalTopicsCount = 0;
  let completedLabsCount = 0;
  let totalLabsCount = 0;

  const dueReviews: Array<{
    topicId: string;
    topicTitle: string;
    moduleId: string;
    moduleTitle: string;
    bucket: LeitnerBucket;
    intervalDays: number;
    nextReviewDay: string;
    keyChecks: string[];
  }> = [];

  const perModule: Record<
    string,
    {
      completedTopics: number;
      totalTopics: number;
      completedLabs: number;
      totalLabs: number;
      dsaSolved: number;
      dsaTarget: number;
      completionRatio: number;
    }
  > = {};

  for (const mod of curriculum.modules) {
    const modCompletedTopics = mod.topics.filter((t) => topics[t.id]?.completed).length;
    const modCompletedLabs = mod.labs.filter((l) => labs[l.id]?.completed).length;
    const denom = mod.topics.length + mod.labs.length;
    const ratio = denom > 0 ? (modCompletedTopics + modCompletedLabs) / denom : 0;

    weightedPct += ratio * mod.weight;
    totalWeight += mod.weight;

    const modDsaSolved = Math.max(0, dsa[mod.id]?.solved ?? 0);
    totalDsaSolved += modDsaSolved;
    totalDsaTarget += mod.dsaTrack.targetProblems;

    completedTopicsCount += modCompletedTopics;
    totalTopicsCount += mod.topics.length;
    completedLabsCount += modCompletedLabs;
    totalLabsCount += mod.labs.length;

    perModule[mod.id] = {
      completedTopics: modCompletedTopics,
      totalTopics: mod.topics.length,
      completedLabs: modCompletedLabs,
      totalLabs: mod.labs.length,
      dsaSolved: modDsaSolved,
      dsaTarget: mod.dsaTrack.targetProblems,
      completionRatio: ratio,
    };

    for (const topic of mod.topics) {
      const st = topics[topic.id];
      if (st?.completed && st.nextReviewDay && st.nextReviewDay <= todayKey) {
        dueReviews.push({
          topicId: topic.id,
          topicTitle: topic.title,
          moduleId: mod.id,
          moduleTitle: mod.title,
          bucket: st.bucket,
          intervalDays: LEITNER_INTERVAL_DAYS[st.bucket],
          nextReviewDay: st.nextReviewDay,
          keyChecks: topic.keyChecks,
        });
      }
    }
  }

  const overallPercent = totalWeight > 0 ? Math.round((weightedPct / totalWeight) * 1000) / 10 : 0;

  return {
    overallPercent,
    completedTopicsCount,
    totalTopicsCount,
    completedLabsCount,
    totalLabsCount,
    totalDsaSolved,
    totalDsaTarget,
    dueReviews,
    perModule,
  };
}

function csvCell(value: string): string {
  const normalized = value.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (/[",\n]/.test(normalized)) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return normalized;
}

export function buildAnkiCsv(
  curriculum: RefresherCurriculum,
  misconceptions: MisconceptionEntry[],
): string {
  const lines: string[] = [];
  const topicLookup = new Map<string, string>();
  for (const mod of curriculum.modules) {
    for (const t of mod.topics) {
      topicLookup.set(t.id, t.title);
    }
  }

  for (const m of misconceptions) {
    const topicSuffix =
      m.topicId && topicLookup.get(m.topicId) ? ` (${topicLookup.get(m.topicId)})` : "";
    const front = `[Misconception${topicSuffix}] True or False / Explain: "${m.thought}"`;
    const back = `Reality: ${m.reality}\n\nRule / Fix: ${m.fix}`;
    const tag = `Systems::${m.moduleId} Systems::Misconception`;
    lines.push(`${csvCell(front)},${csvCell(back)},${csvCell(tag)}`);
  }

  for (const mod of curriculum.modules) {
    for (const topic of mod.topics) {
      for (const check of topic.keyChecks) {
        const front = `[${topic.title}] Explain from memory: ${check}`;
        const back = `Module: ${mod.title} (Weeks ${mod.weeks})\nTopic: ${topic.title}\nBaseline: ${topic.baseline}\nVerify concrete mechanics, layout, or syscall/compiler behavior.`;
        const tag = `Systems::${mod.id} Systems::Topic::${topic.id}`;
        lines.push(`${csvCell(front)},${csvCell(back)},${csvCell(tag)}`);
      }
    }
  }

  return lines.join("\n") + "\n";
}
