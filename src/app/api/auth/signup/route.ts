import { MIN_PASSWORD_LENGTH } from "@/infrastructure/auth/password";
import { z } from "zod";
import { signupUser } from "@/infrastructure/auth/auth-service";
import { formatSessionCookie } from "@/infrastructure/auth/session";
import { extractClientIp, jsonResponse, parseJsonBody, requireOriginCheck } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const SignupBodySchema = z
  .object({
    email: z.string().email(),
    password: z.string().min(MIN_PASSWORD_LENGTH).max(200),
    inviteCode: z.string().min(1).optional(),
    timezone: z
      .string()
      .min(1)
      .max(80)
      .refine(isValidTimeZone, "Invalid IANA timezone.")
      .optional(),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const originErr = requireOriginCheck(req, ctx);
  if (originErr) return originErr;

  const parsed = await parseJsonBody(req, SignupBodySchema);
  if (!parsed.ok) return parsed.response;

  const res = await signupUser(
    ctx.db,
    {
      email: parsed.data.email,
      password: parsed.data.password,
      ip: extractClientIp(req, ctx.env.TRUSTED_PROXY_HOPS),
      ...(parsed.data.inviteCode !== undefined ? { inviteCode: parsed.data.inviteCode } : {}),
      ...(parsed.data.timezone !== undefined ? { timezone: parsed.data.timezone } : {}),
    },
    ctx.env,
    ctx.catalog.dag,
    ctx.clock.nowMs(),
  );

  if (!res.ok) {
    const headers: Record<string, string> = {};
    if (res.retryAfterSeconds !== undefined) {
      headers["retry-after"] = String(res.retryAfterSeconds);
    }
    return jsonResponse({ error: res.error }, res.status, headers);
  }

  return jsonResponse(
    {
      userId: res.userId,
      email: res.email,
      csrfToken: res.createdSession.session.csrfToken,
      // The trial end date is returned at signup so the client can show the same date the
      // account will actually end on, not a date recomputed somewhere else.
      trialEndsAt: res.trialEndsAt ?? null,
    },
    201,
    {
      "set-cookie": formatSessionCookie(res.createdSession.rawToken, ctx.env.COOKIE_SECURE),
    },
  );
}
