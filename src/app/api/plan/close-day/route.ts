import { z } from "zod";
import { authedJsonResponse, parseJsonBody, requireAuth } from "../../_lib/http";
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

  const b = parsed.data;
  const result = await ctx.closeDayRebalance.execute({
    userId: auth.session.userId,
    ...(b.localDate !== undefined ? { localDate: b.localDate } : {}),
    ...(b.buildNextDayPlan !== undefined ? { buildNextDayPlan: b.buildNextDayPlan } : {}),
    ...(b.clientEventId !== undefined ? { clientEventId: b.clientEventId } : {}),
  });

  return authedJsonResponse(auth, result);
}
