import { z } from "zod";
import {
  buildTodayPlanPayload,
  persistTodayPlanCompact,
} from "@/infrastructure/db/today-plan-compact";
import {
  authedJsonResponse,
  parseJsonBody,
  requireAuth,
  serverErrorResponse,
} from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const CloseDayBodySchema = z
  .object({
    localDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    buildNextDayPlan: z.boolean().optional(),
    clientEventId: z.string().min(1).optional(),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req, CloseDayBodySchema);
  if (!parsed.ok) return parsed.response;

  try {
    const b = parsed.data;
    const result = await ctx.closeDayRebalance.execute({
      userId: auth.session.userId,
      ...(b.localDate !== undefined ? { localDate: b.localDate } : {}),
      ...(b.buildNextDayPlan !== undefined ? { buildNextDayPlan: b.buildNextDayPlan } : {}),
      ...(b.clientEventId !== undefined ? { clientEventId: b.clientEventId } : {}),
    });

    try {
      const nowMs = ctx.clock.nowMs();
      const compact = await buildTodayPlanPayload({
        uow: ctx.uow,
        catalog: ctx.catalog,
        userId: auth.session.userId,
        nowMs,
        includeEvents: false,
      });
      await persistTodayPlanCompact(ctx.db.orm, auth.session.userId, compact, nowMs);
    } catch {
      // Non-blocking projection refresh
    }

    return authedJsonResponse(auth, result);
  } catch (err) {
    return serverErrorResponse(req, err, {
      code: "PLAN_CLOSE_DAY_ERROR",
      publicMessage: "Failed to close the day plan.",
    });
  }
}
