import { z } from "zod";
import {
  authedJsonResponse,
  parseJsonBody,
  requireAuth,
  serverErrorResponse,
} from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const PullForwardBodySchema = z
  .object({
    localDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    sessionId: z.string().min(1).optional(),
    clientEventId: z.string().min(1).optional(),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req, PullForwardBodySchema);
  if (!parsed.ok) return parsed.response;

  try {
    const b = parsed.data;
    const result = await ctx.pullForward.execute({
      userId: auth.session.userId,
      ...(b.localDate !== undefined ? { localDate: b.localDate } : {}),
      ...(b.sessionId !== undefined ? { sessionId: b.sessionId } : {}),
      ...(b.clientEventId !== undefined ? { clientEventId: b.clientEventId } : {}),
    });

    return authedJsonResponse(auth, result);
  } catch (err) {
    return serverErrorResponse(req, err, {
      code: "PLAN_PULL_FORWARD_ERROR",
      publicMessage: "Failed to pull a bonus drill into today's plan.",
    });
  }
}
