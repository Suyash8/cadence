import { z } from "zod";
import { loginUser } from "@/infrastructure/auth/auth-service";
import { formatSessionCookie } from "@/infrastructure/auth/session";
import { extractClientIp, jsonResponse, parseJsonBody, requireOriginCheck } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const LoginBodySchema = z
  .object({
    email: z.string().email(),
    password: z.string().min(1).max(200),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const originErr = requireOriginCheck(req, ctx);
  if (originErr) return originErr;

  const parsed = await parseJsonBody(req, LoginBodySchema);
  if (!parsed.ok) return parsed.response;

  const res = await loginUser(
    ctx.db,
    {
      email: parsed.data.email,
      password: parsed.data.password,
      ip: extractClientIp(req, ctx.env.TRUSTED_PROXY_HOPS),
    },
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
    },
    200,
    {
      "set-cookie": formatSessionCookie(res.createdSession.rawToken, ctx.env.COOKIE_SECURE),
    },
  );
}
