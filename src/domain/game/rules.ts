// The game rules, as pure functions. Nothing here reads a clock or a database.

export const XP = {
  correct: 5,
  recalled: 3,
  retry: 1,
  lessonDone: 10,
  perfect: 5,
  drillSolved: 25,
  drillTried: 8,
  chest: 20,
} as const;

/** Extra XP for a run of right answers: the third and later answers in a row earn more. */
export function comboBonus(combo: number): number {
  if (combo >= 6) return 3;
  return combo >= 3 ? 1 : 0;
}

export const DAILY_GOALS = [20, 40, 80, 120] as const;
export const DEFAULT_DAILY_GOAL = 40;

/** Total XP needed to reach a level. Level 1 is 0, 2 is 100, 3 is 250, 4 is 450. */
export function xpForLevel(level: number): number {
  return 25 * (level - 1) * (level + 2);
}

const TITLES = [
  "Warm-up",
  "Tapper",
  "In time",
  "Steady",
  "Groove",
  "Syncopated",
  "Virtuoso",
  "Maestro",
] as const;

export function levelInfo(totalXp: number) {
  let level = 1;
  while (totalXp >= xpForLevel(level + 1)) level += 1;
  const floor = xpForLevel(level);
  return {
    level,
    title: TITLES[Math.min(TITLES.length - 1, Math.floor((level - 1) / 3))]!,
    into: totalXp - floor,
    span: xpForLevel(level + 1) - floor,
  };
}

/** Days since 1970-01-01 for a YYYY-MM-DD key, by plain calendar arithmetic. */
function dayNumber(key: string): number {
  const [year = 1970, month = 1, day = 1] = key.split("-").map(Number);
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export const MAX_FREEZES = 2;

export interface Streak {
  current: number;
  best: number;
  freezes: number;
  activeToday: boolean;
}

/**
 * Streak with freezes, replayed from the days that had activity. Every seventh day of a
 * streak earns a freeze (two at most), and a missed day spends one instead of resetting.
 * Today does not break a streak until it is over.
 */
export function computeStreak(activeDays: Iterable<string>, today: string): Streak {
  const days = [...new Set(activeDays)].map(dayNumber).sort((a, b) => a - b);
  const end = dayNumber(today);
  let current = 0;
  let best = 0;
  let freezes = 0;
  let previous: number | null = null;

  const miss = (count: number) => {
    if (count <= 0) return;
    if (count <= freezes) freezes -= count;
    else {
      current = 0;
      freezes = 0;
    }
  };

  for (const day of days) {
    if (day > end) break;
    if (previous !== null) miss(day - previous - 1);
    current += 1;
    best = Math.max(best, current);
    if (current % 7 === 0) freezes = Math.min(MAX_FREEZES, freezes + 1);
    previous = day;
  }
  if (previous !== null) miss(end - previous - 1);
  return { current, best, freezes, activeToday: previous === end };
}

export interface DayStats {
  xp: number;
  lessons: number;
  perfects: number;
  correct: number;
  bestCombo: number;
  lightning: number;
  drills: number;
}

export interface Quest {
  id: string;
  label: string;
  target: number;
  progress: number;
}

const QUEST_POOL: ReadonlyArray<{
  id: keyof DayStats;
  target: number;
  label: (n: number) => string;
}> = [
  { id: "lessons", target: 2, label: (n) => `Finish ${n} lessons` },
  { id: "correct", target: 15, label: (n) => `Get ${n} answers right` },
  { id: "bestCombo", target: 5, label: (n) => `Get ${n} right in a row` },
  { id: "perfects", target: 1, label: () => "Finish a lesson without a mistake" },
  { id: "lightning", target: 1, label: () => "Play a lightning round" },
];

/** Three quests a day: XP always, plus two that rotate with the date. */
export function dailyQuests(today: string, goal: number, stats: DayStats): Quest[] {
  const n = dayNumber(today);
  const first = n % QUEST_POOL.length;
  const second = (first + 1 + (n % (QUEST_POOL.length - 1))) % QUEST_POOL.length;
  return [
    { id: "xp", label: `Earn ${goal} XP`, target: goal, progress: Math.min(goal, stats.xp) },
    ...[QUEST_POOL[first]!, QUEST_POOL[second]!].map((q) => ({
      id: q.id,
      label: q.label(q.target),
      target: q.target,
      progress: Math.min(q.target, stats[q.id]),
    })),
  ];
}

export interface LifetimeStats {
  xp: number;
  lessons: number;
  perfects: number;
  bestStreak: number;
  starredSkills: number;
  bestLightning: number;
  codeCorrect: number;
  drillsSolved: number;
}

export interface Achievement {
  id: string;
  name: string;
  detail: string;
  progress: number;
  target: number;
}

const ACHIEVEMENTS: ReadonlyArray<Omit<Achievement, "progress"> & { stat: keyof LifetimeStats }> = [
  { id: "first", name: "First beat", detail: "Finish a lesson", stat: "lessons", target: 1 },
  { id: "streak3", name: "Three in a row", detail: "3-day streak", stat: "bestStreak", target: 3 },
  { id: "streak7", name: "Full week", detail: "7-day streak", stat: "bestStreak", target: 7 },
  { id: "streak30", name: "Metronome", detail: "30-day streak", stat: "bestStreak", target: 30 },
  { id: "xp500", name: "Warmed up", detail: "Earn 500 XP", stat: "xp", target: 500 },
  { id: "xp5000", name: "Headliner", detail: "Earn 5,000 XP", stat: "xp", target: 5000 },
  { id: "perfect5", name: "Clean take", detail: "5 perfect lessons", stat: "perfects", target: 5 },
  {
    id: "stars10",
    name: "Explorer",
    detail: "Star 10 topics",
    stat: "starredSkills",
    target: 10,
  },
  {
    id: "stars50",
    name: "Cartographer",
    detail: "Star 50 topics",
    stat: "starredSkills",
    target: 50,
  },
  {
    id: "bolt15",
    name: "Lightning hands",
    detail: "15 right in one lightning round",
    stat: "bestLightning",
    target: 15,
  },
  {
    id: "code10",
    name: "Line finder",
    detail: "Fill 10 code gaps",
    stat: "codeCorrect",
    target: 10,
  },
  { id: "drill10", name: "Shipper", detail: "Solve 10 drills", stat: "drillsSolved", target: 10 },
];

export function achievements(stats: LifetimeStats): Achievement[] {
  return ACHIEVEMENTS.map(({ stat, ...a }) => ({
    ...a,
    progress: Math.min(a.target, stats[stat]),
  }));
}
