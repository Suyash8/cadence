import { z } from "zod";
import { lightningRound, mixLesson, publicQuestion, skillLesson } from "@/domain/game/lessons";
import { lessonSessions } from "@/infrastructure/db/schema";
import {
  authedJsonResponse,
  enforceApiRateLimit,
  parseJsonBody,
  requireAuth,
  serverErrorResponse,
} from "../../_lib/http";
import { loadGame, questionBank, skillAccess } from "../../_lib/game";
import { resolveAppContext } from "../../_lib/runtime";

const Body = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("skill"), skillId: z.string().min(1).max(200) }).strict(),
  z.object({ mode: z.enum(["mix", "rematch", "lightning"]) }).strict(),
]);

export async function POST(req: Request): Promise<Response> {
  try {
    const ctx = await resolveAppContext(req);
    const auth = await requireAuth(req, ctx, { mutate: true });
    if (!auth.ok) return auth.response;
    const userId = auth.session.userId;
    const limited = await enforceApiRateLimit(ctx, `game-lesson:${userId}`, 40);
    if (limited) return limited;
    const parsed = await parseJsonBody(req, Body);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;

    const [{ allowed }, game] = await Promise.all([
      skillAccess(ctx, userId),
      loadGame(ctx, userId),
    ]);
    const bank = questionBank(ctx.catalog);
    const id = crypto.randomUUID();

    let questionIds: string[];
    if (body.mode === "skill") {
      if (!allowed.has(body.skillId)) {
        return authedJsonResponse(auth, { error: "This skill is not in your plan yet." }, 403);
      }
      questionIds = skillLesson(bank, body.skillId, id, {
        teach: !game.stars.has(body.skillId),
        allowed,
      });
    } else if (body.mode === "lightning") {
      questionIds = lightningRound(bank, id, allowed);
    } else {
      const missed = game.missed.filter((q) => allowed.has(bank.byId.get(q)!.skillId));
      const open = ctx.catalog.dag.nodes.filter((n) => allowed.has(n.id));
      questionIds =
        body.mode === "rematch"
          ? missed.slice(0, 8)
          : mixLesson(bank, id, {
              missed,
              started: [...game.stars.keys()].filter((s) => allowed.has(s)),
              next: open
                .filter((n) => !game.stars.has(n.id))
                .slice(0, 4)
                .map((n) => n.id),
            });
    }
    if (questionIds.length === 0) {
      return authedJsonResponse(auth, { error: "Nothing to practise here yet." }, 409);
    }

    await ctx.db.orm.insert(lessonSessions).values({
      id,
      userId,
      mode: body.mode,
      skillId: body.mode === "skill" ? body.skillId : null,
      questionIds,
      answered: {},
      startedAt: ctx.clock.nowMs(),
    });

    return authedJsonResponse(auth, {
      sessionId: id,
      mode: body.mode,
      questions: questionIds.map((q) => publicQuestion(bank, q, id)),
    });
  } catch (err) {
    return serverErrorResponse(req, err, {
      code: "LESSON_START_FAILED",
      publicMessage: "The lesson could not be started.",
    });
  }
}
