import { z } from "zod";
import { reconstructTimerSessionFromEvents } from "@/application";
import {
  authedJsonResponse,
  parseJsonBody,
  requireAuth,
  serverErrorResponse,
} from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const TimerPhasePostSchema = z
  .object({
    sessionId: z.string().min(1).optional(),
    itemId: z.string().min(1),
    action: z.enum(["phase_start", "phase_end", "pause", "resume", "heartbeat", "complete"]),
    phase: z.enum(["think", "code", "debug"]).optional(),
    clientTimestampMs: z.number().int().min(0).optional(),
    clientEventId: z.string().min(1),
  })
  .strict();

async function handleGet(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const sessionId = url.searchParams.get("sessionId");

  return ctx.uow.withTransaction(async (repos) => {
    if (sessionId) {
      const [session, events] = await Promise.all([
        repos.timer.getSession(auth.session.userId, sessionId),
        repos.telemetry.listEventsByType(auth.session.userId, "timer_phase"),
      ]);
      const reconstructed = reconstructTimerSessionFromEvents(
        auth.session.userId,
        sessionId,
        events,
      );
      if (!session && !reconstructed) {
        return authedJsonResponse(auth, { error: "Timer session not found." }, 404);
      }
      return authedJsonResponse(auth, { session: session ?? reconstructed, reconstructed });
    }

    const active = await repos.timer.listActiveSessions(auth.session.userId);
    return authedJsonResponse(auth, { sessions: active });
  });
}

async function handlePost(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req, TimerPhasePostSchema);
  if (!parsed.ok) return parsed.response;

  const b = parsed.data;
  const result = await ctx.startTimerPhase.execute({
    userId: auth.session.userId,
    itemId: b.itemId,
    action: b.action,
    clientEventId: b.clientEventId,
    ...(b.sessionId !== undefined ? { sessionId: b.sessionId } : {}),
    ...(b.phase !== undefined ? { phase: b.phase } : {}),
    ...(b.clientTimestampMs !== undefined ? { clientTimestampMs: b.clientTimestampMs } : {}),
  });

  return authedJsonResponse(auth, result);
}

export async function GET(req: Request): Promise<Response> {
  try {
    return await handleGet(req);
  } catch (err) {
    return serverErrorResponse(req, err, {
      code: "TIMER_SESSION_ERROR",
      publicMessage: "Failed to load the timer session.",
    });
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    return await handlePost(req);
  } catch (err) {
    return serverErrorResponse(req, err, {
      code: "TIMER_PHASE_ERROR",
      publicMessage: "Failed to record the timer phase.",
    });
  }
}
