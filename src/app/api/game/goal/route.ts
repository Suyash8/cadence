import { z } from "zod";
import { DAILY_GOALS } from "@/domain/game/rules";
import { gameProfile } from "@/infrastructure/db/schema";
import {
  authedJsonResponse,
  parseJsonBody,
  requireAuth,
  serverErrorResponse,
} from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const Body = z.object({ goal: z.literal([...DAILY_GOALS]) }).strict();

export async function POST(req: Request): Promise<Response> {
  try {
    const ctx = await resolveAppContext(req);
    const auth = await requireAuth(req, ctx, { mutate: true });
    if (!auth.ok) return auth.response;
    const parsed = await parseJsonBody(req, Body);
    if (!parsed.ok) return parsed.response;
    const { goal } = parsed.data;
    await ctx.db.orm
      .insert(gameProfile)
      .values({ userId: auth.session.userId, dailyGoal: goal })
      .onConflictDoUpdate({ target: gameProfile.userId, set: { dailyGoal: goal } });
    return authedJsonResponse(auth, { goal });
  } catch (err) {
    return serverErrorResponse(req, err, {
      code: "GOAL_FAILED",
      publicMessage: "The goal could not be saved.",
    });
  }
}
