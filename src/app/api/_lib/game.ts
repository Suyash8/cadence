import { and, eq, inArray, isNotNull } from "drizzle-orm";
import codeGaps from "../../../../content/packs/code-gaps.json";
import microLessons from "../../../../content/packs/micro-lessons.json";
import { resolveNodeAccess } from "@/domain/engine/entitlements";
import { getLocalDateKey } from "@/domain/engine/time";
import { buildBank, type BankContent, type QuestionBank } from "@/domain/game/lessons";
import {
  achievements,
  computeStreak,
  dailyQuests,
  DEFAULT_DAILY_GOAL,
  levelInfo,
  XP,
  type DayStats,
} from "@/domain/game/rules";
import { getUserEntitlement } from "@/infrastructure/billing/entitlement-service";
import {
  gameEvents,
  gameProfile,
  lessonSessions,
  telemetryEvents,
  users,
} from "@/infrastructure/db/schema";
import type { AppContext } from "./runtime";

let cachedBank: { key: ContentCatalog; bank: QuestionBank } | null = null;
type ContentCatalog = AppContext["catalog"];

export function questionBank(catalog: ContentCatalog): QuestionBank {
  if (cachedBank?.key === catalog) return cachedBank.bank;
  const bank = buildBank({
    skills: catalog.dag.nodes,
    mcqs: catalog.mcqDiagnostic,
    lessons: microLessons.lessons as BankContent["lessons"],
    cards: catalog.coreCsCards,
    gaps: codeGaps.items,
  });
  cachedBank = { key: catalog, bank };
  return bank;
}

export async function userDay(ctx: AppContext, userId: string) {
  const [user] = await ctx.db.orm
    .select({ timezone: users.timezone, rolloverHour: users.rolloverHour })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const keyOf = (ms: number) =>
    getLocalDateKey(ms, user?.timezone ?? "UTC", user?.rolloverHour ?? 4);
  return { keyOf, today: keyOf(ctx.clock.nowMs()) };
}

export async function awardDrillXp(
  ctx: AppContext,
  userId: string,
  attemptId: string,
  solved: boolean,
): Promise<number> {
  const { today } = await userDay(ctx, userId);
  const xp = solved ? XP.drillSolved : XP.drillTried;
  const paid = await ctx.db.orm
    .insert(gameEvents)
    .values({
      userId,
      ref: `drill:${attemptId}`,
      kind: "drill",
      correct: solved,
      xp,
      dayKey: today,
      occurredAt: ctx.clock.nowMs(),
    })
    .onConflictDoNothing()
    .returning();
  return paid.length > 0 ? xp : 0;
}

/** Which skills this plan may open, in path order. */
export async function skillAccess(ctx: AppContext, userId: string) {
  const entitlement = await getUserEntitlement(ctx.db.orm, userId);
  const access = resolveNodeAccess(ctx.catalog.dag.nodes, entitlement.tier);
  const allowed = new Set([...access].filter(([, a]) => !a.locked).map(([id]) => id));
  return { access, allowed };
}

const STAR_ACCURACY = 0.8;
export const MAX_STARS = 3;

/** Everything the learner's game screens show, derived from the two ledgers. */
export async function loadGame(ctx: AppContext, userId: string) {
  const { keyOf, today } = await userDay(ctx, userId);
  const bank = questionBank(ctx.catalog);
  const [events, sessions, profile, attempts] = await Promise.all([
    ctx.db.orm.select().from(gameEvents).where(eq(gameEvents.userId, userId)),
    ctx.db.orm
      .select()
      .from(lessonSessions)
      .where(and(eq(lessonSessions.userId, userId), isNotNull(lessonSessions.completedAt))),
    ctx.db.orm.select().from(gameProfile).where(eq(gameProfile.userId, userId)).limit(1),
    // Work logged before XP existed still counts toward the streak.
    ctx.db.orm
      .select({ occurredAt: telemetryEvents.occurredAt })
      .from(telemetryEvents)
      .where(
        and(eq(telemetryEvents.userId, userId), inArray(telemetryEvents.eventType, ["attempt"])),
      ),
  ]);
  const goal = profile[0]?.dailyGoal ?? DEFAULT_DAILY_GOAL;

  const xpByDay = new Map<string, number>();
  const lastAnswer = new Map<string, { ok: boolean; at: number }>();
  let totalXp = 0;
  let codeCorrect = 0;
  let drillsSolved = 0;
  const day: DayStats = {
    xp: 0,
    lessons: 0,
    perfects: 0,
    correct: 0,
    bestCombo: 0,
    lightning: 0,
    drills: 0,
  };
  for (const e of events) {
    totalXp += e.xp;
    xpByDay.set(e.dayKey, (xpByDay.get(e.dayKey) ?? 0) + e.xp);
    if (e.questionId && e.correct !== null) {
      const seen = lastAnswer.get(e.questionId);
      if (!seen || seen.at <= e.occurredAt) {
        lastAnswer.set(e.questionId, { ok: e.correct, at: e.occurredAt });
      }
      if (e.correct && e.questionId.startsWith("gap.")) codeCorrect += 1;
    }
    if (e.kind === "drill" && e.correct) drillsSolved += 1;
    if (e.dayKey === today) {
      day.xp += e.xp;
      if (e.correct && e.kind === "answer") day.correct += 1;
      if (e.kind === "drill") day.drills += 1;
    }
  }

  const stars = new Map<string, number>();
  let perfects = 0;
  let bestLightning = 0;
  for (const s of sessions) {
    const results = Object.values(s.answered);
    const right = results.filter(Boolean).length;
    const isToday = keyOf(s.completedAt!) === today;
    if (isToday) {
      day.bestCombo = Math.max(day.bestCombo, s.bestCombo);
      if (s.mode === "lightning") day.lightning += 1;
      else day.lessons += 1;
    }
    if (s.mode === "lightning") {
      bestLightning = Math.max(bestLightning, right);
      continue;
    }
    if (results.length >= 4 && right === results.length) {
      perfects += 1;
      if (isToday) day.perfects += 1;
    }
    if (s.mode === "skill" && s.skillId && right >= results.length * STAR_ACCURACY) {
      stars.set(s.skillId, Math.min(MAX_STARS, (stars.get(s.skillId) ?? 0) + 1));
    }
  }

  const activeDays = [...xpByDay.keys(), ...attempts.map((a) => keyOf(a.occurredAt))];
  const streak = computeStreak(activeDays, today);
  const active = new Set(activeDays);
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(Date.parse(`${today}T00:00:00Z`) - (6 - i) * 86_400_000);
    const key = date.toISOString().slice(0, 10);
    return { key, xp: xpByDay.get(key) ?? 0, active: active.has(key) };
  });

  const missed = [...lastAnswer].filter(([id, a]) => !a.ok && bank.byId.has(id)).map(([id]) => id);

  return {
    today,
    goal,
    totalXp,
    level: levelInfo(totalXp),
    streak,
    week,
    todayStats: day,
    quests: dailyQuests(today, goal, day),
    chestOpened: events.some((e) => e.ref === `chest:${today}`),
    achievements: achievements({
      xp: totalXp,
      lessons: sessions.filter((s) => s.mode !== "lightning").length,
      perfects,
      bestStreak: streak.best,
      starredSkills: stars.size,
      bestLightning,
      codeCorrect,
      drillsSolved,
    }),
    stars,
    missed,
    bestLightning,
    chestXp: XP.chest,
  };
}
