import crypto from "node:crypto";
import { desc, eq } from "drizzle-orm";
import {
  computeRefresherProgress,
  SYSTEMS_10W_CURRICULUM,
  type DsaModuleProgress,
  type LabProgressState,
  type MisconceptionEntry,
  type TopicProgressState,
} from "@/domain/refresher/curriculum";
import { isAiConfigured } from "@/infrastructure/ai/provider";
import {
  gameEvents,
  refresherAiThreads,
  refresherMisconceptions,
  refresherState,
  users,
} from "@/infrastructure/db/schema";
import { userDay } from "./game";
import type { AppContext } from "./runtime";

export interface StoredRefresherState {
  topics: Record<string, TopicProgressState>;
  labs: Record<string, LabProgressState>;
  dsa: Record<string, DsaModuleProgress>;
  dailyLoopDay: string;
  dailyLoopSteps: number[];
  tomorrowFirstTask: string;
  seededMisconceptions: boolean;
}

export async function awardRefresherXp(
  ctx: AppContext,
  userId: string,
  ref: string,
  xp: number,
  todayKey: string,
): Promise<number> {
  const inserted = await ctx.db.orm
    .insert(gameEvents)
    .values({
      userId,
      ref,
      kind: "refresher",
      correct: true,
      xp,
      dayKey: todayKey,
      occurredAt: ctx.clock.nowMs(),
    })
    .onConflictDoNothing()
    .returning();
  return inserted.length > 0 ? xp : 0;
}

export async function ensureAndLoadRefresher(ctx: AppContext, userId: string) {
  const nowMs = ctx.clock.nowMs();
  const [{ today }, [userRow]] = await Promise.all([
    userDay(ctx, userId),
    ctx.db.orm.select({ email: users.email }).from(users).where(eq(users.id, userId)).limit(1),
  ]);

  let [row] = await ctx.db.orm
    .select()
    .from(refresherState)
    .where(eq(refresherState.userId, userId))
    .limit(1);

  if (!row) {
    await ctx.db.orm
      .insert(refresherState)
      .values({
        userId,
        topicsJson: {},
        labsJson: {},
        dsaCountsJson: {},
        dailyLoopDay: today,
        dailyLoopStepsJson: [],
        tomorrowFirstTask: "",
        seededMisconceptions: false,
        updatedAt: nowMs,
      })
      .onConflictDoNothing();

    [row] = await ctx.db.orm
      .select()
      .from(refresherState)
      .where(eq(refresherState.userId, userId))
      .limit(1);
  }

  if (row && !row.seededMisconceptions) {
    const seeds: Array<{
      id: string;
      userId: string;
      moduleId: string;
      topicId: string | null;
      thought: string;
      reality: string;
      fix: string;
      source: "seed";
      createdAt: number;
    }> = [];

    for (const mod of SYSTEMS_10W_CURRICULUM.modules) {
      for (let idx = 0; idx < mod.initialMisconceptions.length; idx++) {
        const m = mod.initialMisconceptions[idx];
        if (!m) continue;
        seeds.push({
          id: `seed:${userId}:${mod.id}:${idx}`,
          userId,
          moduleId: mod.id,
          topicId: null,
          thought: m.thought,
          reality: m.reality,
          fix: m.fix,
          source: "seed",
          createdAt: nowMs,
        });
      }
    }

    if (seeds.length > 0) {
      await ctx.db.orm.insert(refresherMisconceptions).values(seeds).onConflictDoNothing();
    }

    await ctx.db.orm
      .update(refresherState)
      .set({ seededMisconceptions: true, updatedAt: nowMs })
      .where(eq(refresherState.userId, userId));
  }

  const topics = ((row?.topicsJson ?? {}) as Record<string, TopicProgressState>) || {};
  const labs = ((row?.labsJson ?? {}) as Record<string, LabProgressState>) || {};
  const dsa = ((row?.dsaCountsJson ?? {}) as Record<string, DsaModuleProgress>) || {};
  const dailyLoopSteps =
    row?.dailyLoopDay === today && Array.isArray(row.dailyLoopStepsJson)
      ? row.dailyLoopStepsJson
      : [];
  const tomorrowFirstTask = row?.tomorrowFirstTask ?? "";

  const [misconceptionRows, aiThreadRows] = await Promise.all([
    ctx.db.orm
      .select()
      .from(refresherMisconceptions)
      .where(eq(refresherMisconceptions.userId, userId))
      .orderBy(desc(refresherMisconceptions.createdAt)),
    ctx.db.orm
      .select()
      .from(refresherAiThreads)
      .where(eq(refresherAiThreads.userId, userId))
      .orderBy(desc(refresherAiThreads.createdAt))
      .limit(20),
  ]);

  const misconceptions: MisconceptionEntry[] = misconceptionRows.map((r) => ({
    id: r.id,
    moduleId: r.moduleId,
    topicId: r.topicId,
    thought: r.thought,
    reality: r.reality,
    fix: r.fix,
    source: r.source,
    createdAt: r.createdAt,
  }));

  const progress = computeRefresherProgress(SYSTEMS_10W_CURRICULUM, topics, labs, dsa, today);

  return {
    today,
    userEmail: userRow?.email ?? "",
    aiConfigured: isAiConfigured(),
    curriculum: SYSTEMS_10W_CURRICULUM,
    state: {
      topics,
      labs,
      dsa,
      dailyLoopDay: today,
      dailyLoopSteps,
      tomorrowFirstTask,
    },
    progress,
    misconceptions,
    aiThreads: aiThreadRows.map((t) => ({
      id: t.id,
      mode: t.mode,
      targetId: t.targetId,
      promptSummary: t.promptSummary,
      response: t.responseJson,
      createdAt: t.createdAt,
    })),
  };
}

export async function saveRefresherStateFields(
  ctx: AppContext,
  userId: string,
  patch: Partial<{
    topicsJson: Record<string, TopicProgressState>;
    labsJson: Record<string, LabProgressState>;
    dsaCountsJson: Record<string, DsaModuleProgress>;
    dailyLoopDay: string;
    dailyLoopStepsJson: number[];
    tomorrowFirstTask: string;
  }>,
) {
  await ctx.db.orm
    .update(refresherState)
    .set({
      ...patch,
      updatedAt: ctx.clock.nowMs(),
    })
    .where(eq(refresherState.userId, userId));
}

export function newRefresherId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}
