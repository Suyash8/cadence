import { z } from "zod";
import { signupUser } from "@/infrastructure/auth/auth-service";
import { formatSessionCookie } from "@/infrastructure/auth/session";
import { jsonResponse, parseJsonBody, requireOriginCheck } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const SignupBodySchema = z
  .object({
    email: z.string().email(),
    password: z.string().min(8).max(200),
    inviteCode: z.string().min(1).optional(),
    timezone: z.string().min(1).optional(),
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
      ...(parsed.data.inviteCode !== undefined ? { inviteCode: parsed.data.inviteCode } : {}),
      ...(parsed.data.timezone !== undefined ? { timezone: parsed.data.timezone } : {}),
    },
    ctx.env,
    ctx.catalog.dag,
    ctx.clock.nowMs(),
  );

  if (!res.ok) {
    return jsonResponse({ error: res.error }, res.status);
  }

  return jsonResponse(
    {
      userId: res.userId,
      email: res.email,
      csrfToken: res.createdSession.session.csrfToken,
    },
    201,
    {
      "set-cookie": formatSessionCookie(res.createdSession.rawToken, ctx.env.COOKIE_SECURE),
    },
  );
}
