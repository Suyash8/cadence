import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { optionOrder } from "@/domain/engine/option-order";
import { comboBonus, XP } from "@/domain/game/rules";
import { gameEvents, lessonSessions } from "@/infrastructure/db/schema";
import {
  authedJsonResponse,
  enforceApiRateLimit,
  parseJsonBody,
  requireAuth,
  serverErrorResponse,
} from "../../_lib/http";
import { questionBank, userDay } from "../../_lib/game";
import { resolveAppContext } from "../../_lib/runtime";

const Body = z
  .object({
    sessionId: z.uuid(),
    questionId: z.string().min(1).max(200),
    // A tapped option (null = "I don't know"), or for recall cards: reveal, then self-grade.
    choice: z.number().int().min(0).max(5).nullable().optional(),
    reveal: z.boolean().optional(),
    recalled: z.boolean().optional(),
  })
  .strict();

const LIGHTNING_MS = 60_000;
const NETWORK_GRACE_MS = 5_000;

export async function POST(req: Request): Promise<Response> {
  try {
    const ctx = await resolveAppContext(req);
    const auth = await requireAuth(req, ctx, { mutate: true });
    if (!auth.ok) return auth.response;
    const userId = auth.session.userId;
    const limited = await enforceApiRateLimit(ctx, `game-answer:${userId}`, 200);
    if (limited) return limited;
    const parsed = await parseJsonBody(req, Body);
    if (!parsed.ok) return parsed.response;
    const { sessionId, questionId, choice, reveal, recalled } = parsed.data;

    const q = questionBank(ctx.catalog).byId.get(questionId);
    const { today } = await userDay(ctx, userId);
    const now = ctx.clock.nowMs();

    const outcome = await ctx.db.orm.transaction(async (tx) => {
      // Locked so two quick taps cannot both count as the first answer.
      const [session] = await tx
        .select()
        .from(lessonSessions)
        .where(and(eq(lessonSessions.id, sessionId), eq(lessonSessions.userId, userId)))
        .for("update");
      if (!session || !q || !session.questionIds.includes(questionId) || q.kind === "teach") {
        return { status: 404, body: { error: "That question is not part of this lesson." } };
      }
      if (session.completedAt !== null) {
        return { status: 409, body: { error: "This lesson is already finished." } };
      }
      if (
        session.mode === "lightning" &&
        now - session.startedAt > LIGHTNING_MS + NETWORK_GRACE_MS
      ) {
        return { status: 409, body: { error: "Time is up." } };
      }

      if (q.kind === "recall" && reveal) {
        return { status: 200, body: { answer: q.answer, keyPoints: q.keyPoints } };
      }

      let correct: boolean;
      let correctIndex: number | undefined;
      if (q.kind === "choice") {
        if (choice === undefined) return { status: 400, body: { error: "Pick an option." } };
        const order = optionOrder(`${sessionId}:${questionId}`, q.options.length);
        correctIndex = order.indexOf(q.correct);
        correct = choice === correctIndex;
      } else {
        if (recalled === undefined) return { status: 400, body: { error: "Grade yourself." } };
        correct = recalled;
      }

      // Only the first answer in a lesson is scored; a retry is for learning.
      const first = !(questionId in session.answered);
      const combo = correct ? session.combo + 1 : 0;
      const base = !correct
        ? 0
        : first
          ? q.kind === "recall"
            ? XP.recalled
            : XP.correct
          : XP.retry;
      let xp = base === 0 ? 0 : base + (first ? comboBonus(combo) : 0);

      if (first) {
        // One paid answer per question per day, so a lesson cannot be replayed for points.
        const paid = await tx
          .insert(gameEvents)
          .values({
            userId,
            ref: `q:${today}:${questionId}`,
            kind: "answer",
            questionId,
            correct,
            xp,
            dayKey: today,
            occurredAt: now,
          })
          .onConflictDoNothing()
          .returning();
        if (paid.length === 0) {
          xp = correct ? XP.retry : 0;
          await tx.insert(gameEvents).values({
            userId,
            ref: `again:${sessionId}:${questionId}`,
            kind: "answer",
            questionId,
            correct,
            xp,
            dayKey: today,
            occurredAt: now,
          });
        }
      } else if (xp > 0) {
        const paid = await tx
          .insert(gameEvents)
          .values({
            userId,
            ref: `retry:${sessionId}:${questionId}`,
            kind: "retry",
            questionId,
            correct,
            xp,
            dayKey: today,
            occurredAt: now,
          })
          .onConflictDoNothing()
          .returning();
        if (paid.length === 0) xp = 0;
      }

      await tx
        .update(lessonSessions)
        .set({
          answered: first ? { ...session.answered, [questionId]: correct } : session.answered,
          combo,
          bestCombo: Math.max(session.bestCombo, combo),
        })
        .where(eq(lessonSessions.id, sessionId));

      return {
        status: 200,
        body: {
          correct,
          xp,
          combo,
          ...(q.kind === "choice" ? { correctIndex, explanation: q.explanation } : {}),
        },
      };
    });

    return authedJsonResponse(auth, outcome.body, outcome.status);
  } catch (err) {
    return serverErrorResponse(req, err, {
      code: "ANSWER_FAILED",
      publicMessage: "That answer could not be saved.",
    });
  }
}
