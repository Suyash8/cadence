import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { XP } from "@/domain/game/rules";
import { gameEvents, lessonSessions } from "@/infrastructure/db/schema";
import {
  authedJsonResponse,
  parseJsonBody,
  requireAuth,
  serverErrorResponse,
} from "../../_lib/http";
import { loadGame, userDay } from "../../_lib/game";
import { resolveAppContext } from "../../_lib/runtime";

const Body = z.object({ sessionId: z.uuid() }).strict();

export async function POST(req: Request): Promise<Response> {
  try {
    const ctx = await resolveAppContext(req);
    const auth = await requireAuth(req, ctx, { mutate: true });
    if (!auth.ok) return auth.response;
    const userId = auth.session.userId;
    const parsed = await parseJsonBody(req, Body);
    if (!parsed.ok) return parsed.response;
    const { sessionId } = parsed.data;

    const [session] = await ctx.db.orm
      .select()
      .from(lessonSessions)
      .where(and(eq(lessonSessions.id, sessionId), eq(lessonSessions.userId, userId)));
    if (!session) return authedJsonResponse(auth, { error: "Unknown lesson." }, 404);

    const answered = Object.values(session.answered);
    const graded = session.questionIds.filter((id) => !id.startsWith("teach:")).length;
    // A lightning round ends on the clock; a lesson ends when every question has been tried.
    if (session.mode !== "lightning" && answered.length < graded) {
      return authedJsonResponse(auth, { error: "The lesson is not finished." }, 409);
    }

    const before = await loadGame(ctx, userId);
    const { today } = await userDay(ctx, userId);
    const now = ctx.clock.nowMs();
    const right = answered.filter(Boolean).length;
    const perfect = session.mode !== "lightning" && answered.length >= 4 && right === graded;

    const pay = async (ref: string, kind: string, xp: number) => {
      await ctx.db.orm
        .insert(gameEvents)
        .values({ userId, ref, kind, xp, dayKey: today, occurredAt: now })
        .onConflictDoNothing();
    };

    const claimed = await ctx.db.orm
      .update(lessonSessions)
      .set({ completedAt: now })
      .where(and(eq(lessonSessions.id, sessionId), isNull(lessonSessions.completedAt)))
      .returning();
    // A lesson where nothing was answered right earns no finishing bonus.
    if (claimed.length > 0 && right > 0) {
      const bonus = session.mode === "lightning" ? 0 : XP.lessonDone + (perfect ? XP.perfect : 0);
      if (bonus > 0) await pay(`done:${sessionId}`, "lesson", bonus);
    }

    let after = await loadGame(ctx, userId);
    const chest = !after.chestOpened && after.quests.every((q) => q.progress >= q.target);
    if (chest) {
      await pay(`chest:${today}`, "chest", XP.chest);
      after = await loadGame(ctx, userId);
    }

    const wasEarned = new Set(
      before.achievements.filter((a) => a.progress >= a.target).map((a) => a.id),
    );
    const stars = session.skillId ? (after.stars.get(session.skillId) ?? 0) : 0;
    const starBefore = session.skillId ? (before.stars.get(session.skillId) ?? 0) : 0;

    return authedJsonResponse(auth, {
      right,
      total: session.mode === "lightning" ? answered.length : graded,
      perfect,
      bestCombo: session.bestCombo,
      seconds: Math.round((now - session.startedAt) / 1000),
      xpToday: after.todayStats.xp,
      goal: after.goal,
      goalJustMet: before.todayStats.xp < after.goal && after.todayStats.xp >= after.goal,
      streak: after.streak,
      stars,
      starEarned: stars > starBefore,
      chestXp: chest ? XP.chest : 0,
      level: after.level,
      levelUp: after.level.level > before.level.level,
      newAchievements: after.achievements.filter(
        (a) => a.progress >= a.target && !wasEarned.has(a.id),
      ),
      bestLightning: after.bestLightning,
    });
  } catch (err) {
    return serverErrorResponse(req, err, {
      code: "LESSON_FINISH_FAILED",
      publicMessage: "The lesson result could not be saved.",
    });
  }
}
