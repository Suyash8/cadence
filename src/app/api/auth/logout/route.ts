import { z } from "zod";
import { revokeAllUserSessions, revokeSession } from "@/infrastructure/auth/session";
import { buildExpiredSessionCookie, jsonResponse, requireAuth } from "../../_lib/http";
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
  const rawText = await req.text();
  if (rawText.trim().length > 0) {
    let rawJson: unknown;
    try {
      rawJson = JSON.parse(rawText);
    } catch {
      return jsonResponse({ error: "Invalid JSON request body." }, 400);
    }
    const parsed = LogoutBodySchema.safeParse(rawJson);
    if (!parsed.success) {
      return jsonResponse(
        {
          error: "Validation failed.",
          issues: parsed.error.issues.map((i) => `${i.path.join(".") || "$"}: ${i.message}`),
        },
        400,
      );
    }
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
