import { z } from "zod";
import { revokeAllUserSessions, revokeSession } from "@/infrastructure/auth/session";
import {
  buildExpiredSessionCookie,
  jsonResponse,
  parseJsonBody,
  requireAuth,
} from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const LogoutBodySchema = z
  .object({
    revokeAll: z.boolean().optional(),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  let revokeAll = false;
  const contentLength = req.headers.get("content-length");
  if (contentLength !== "0" && req.body !== null) {
    const parsed = await parseJsonBody(req, LogoutBodySchema);
    if (!parsed.ok) return parsed.response;
    revokeAll = Boolean(parsed.data.revokeAll);
  }

  const nowMs = ctx.clock.nowMs();
  if (revokeAll) {
    await revokeAllUserSessions(ctx.db, auth.session.userId, nowMs);
  } else {
    await revokeSession(ctx.db, auth.rawToken, nowMs);
  }

  return jsonResponse({ ok: true }, 200, {
    "set-cookie": buildExpiredSessionCookie(ctx.env.COOKIE_SECURE),
  });
}
