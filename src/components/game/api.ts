import type { PublicQuestion } from "@/domain/game/lessons";
import type { Achievement, levelInfo, Quest, Streak } from "@/domain/game/rules";

export type LessonMode = "skill" | "mix" | "rematch" | "lightning";

export interface Lesson {
  sessionId: string;
  mode: LessonMode;
  questions: PublicQuestion[];
}

export interface PathNode {
  id: string;
  name: string;
  category: string;
  domain: "dsa" | "sql" | "core_cs";
  tier: number;
  stars: number;
  locked: boolean;
}

export interface GameState {
  today: string;
  goal: number;
  totalXp: number;
  level: ReturnType<typeof levelInfo>;
  streak: Streak;
  week: Array<{ key: string; xp: number; active: boolean }>;
  todayStats: { xp: number };
  quests: Quest[];
  chestOpened: boolean;
  chestXp: number;
  achievements: Achievement[];
  bestLightning: number;
  maxStars: number;
  missedCount: number;
  path: PathNode[];
}

export interface AnswerResult {
  correct: boolean;
  xp: number;
  combo: number;
  correctIndex?: number;
  explanation?: string;
}

export interface LessonResult {
  right: number;
  total: number;
  perfect: boolean;
  bestCombo: number;
  seconds: number;
  xpToday: number;
  goal: number;
  goalJustMet: boolean;
  streak: Streak;
  stars: number;
  starEarned: boolean;
  chestXp: number;
  level: ReturnType<typeof levelInfo>;
  levelUp: boolean;
  newAchievements: Achievement[];
  bestLightning: number;
}

/** Fired after anything that changes XP, so every counter on screen reloads. */
export const GAME_CHANGED = "cadence:game-changed";
