import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { verifyCsrfAndOrigin } from "@/infrastructure/auth/csrf";
import { PostgresRateLimiter } from "@/infrastructure/auth/rate-limiter";
import { pruneExpiredSessions } from "@/infrastructure/auth/session";
import {
  formatSessionCookie,
  getSessionCookieName,
  validateAndSlideSession,
  type SessionRecord,
} from "@/infrastructure/auth/session";
import { users } from "@/infrastructure/db/schema";
import type { AppContext } from "./runtime";

export function authedJsonResponse(
  auth: { refreshedCookie: string },
  body: unknown,
  status: number = 200,
  extraHeaders?: Record<string, string>,
): Response {
  const headers: Record<string, string> = {
    "set-cookie": auth.refreshedCookie,
    ...extraHeaders,
  };
  return jsonResponse(body, status, headers);
}

let pruneCounter = 0;

export async function enforceApiRateLimit(
  ctx: AppContext,
  key: string,
  maxRequests: number,
): Promise<Response | null> {
  const nowMs = ctx.clock.nowMs();
  const limiter = new PostgresRateLimiter(ctx.db);
  pruneCounter = (pruneCounter + 1) % 50;
  if (pruneCounter === 0) {
    // Opportunistically prune expired rate-limit rows and sessions so tables stay bounded
    await Promise.allSettled([
      limiter.pruneExpired(nowMs),
      pruneExpiredSessions(ctx.db, nowMs),
    ]);
  }
  const status = await limiter.check(key, nowMs, maxRequests);
  if (!status.allowed) {
    return jsonResponse({ error: "Too many requests. Please wait and try again." }, 429, {
      "retry-after": String(Math.max(1, status.retryAfterSeconds)),
    });
  }
  await limiter.recordFailure(key, nowMs, maxRequests);
  return null;
}

export function serverErrorResponse(
  req: Request,
  err: unknown,
  options: { code?: string; publicMessage?: string; status?: number } = {},
): Response {
  const requestId = req.headers.get("x-request-id")?.trim() || crypto.randomUUID();
  const status = options.status ?? 500;
  const code = options.code ?? "INTERNAL_SERVER_ERROR";
  const publicMessage = options.publicMessage ?? "Internal server error.";
  let path = "/";
  try {
    path = new URL(req.url).pathname;
  } catch {
    path = req.url;
  }

  console.error(
    JSON.stringify({
      level: "error",
      requestId,
      path,
      method: req.method,
      status,
      code,
      error: err instanceof Error ? err.message : String(err),
      timestamp: new Date().toISOString(),
    }),
  );

  return jsonResponse(
    {
      error: publicMessage,
      code,
      requestId,
    },
    status,
    { "x-request-id": requestId },
  );
}

export function jsonResponse(
  body: unknown,
  status: number = 200,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  let finalBody = body;
  if (status >= 500 && body !== null && typeof body === "object" && !Array.isArray(body)) {
    const obj = body as Record<string, unknown>;
    const requestId =
      typeof obj.requestId === "string" && obj.requestId.length > 0
        ? obj.requestId
        : extraHeaders?.["x-request-id"] || crypto.randomUUID();
    if (!obj.requestId) {
      finalBody = { ...obj, requestId };
    }
    headers.set("x-request-id", requestId);
  }
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      headers.set(k, v);
    }
  }
  return new Response(JSON.stringify(finalBody), { status, headers });
}

export async function parseJsonBody<T>(
  req: Request,
  schema: z.ZodType<T>,
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return {
      ok: false,
      response: jsonResponse({ error: "Invalid JSON request body." }, 400),
    };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: jsonResponse(
        {
          error: "That request was missing something we needed. Reload and try again.",
          issues: parsed.error.issues.map((i) => `${i.path.join(".") || "$"}: ${i.message}`),
        },
        400,
      ),
    };
  }

  return { ok: true, data: parsed.data };
}

export function extractSessionCookie(req: Request, cookieSecure: boolean): string | null {
  const cookieHeader = req.headers.get("cookie");
  if (!cookieHeader) return null;
  const targetName = getSessionCookieName(cookieSecure);

  for (const part of cookieHeader.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const name = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (name === targetName) {
      return val;
    }
  }
  return null;
}

export function buildExpiredSessionCookie(cookieSecure: boolean): string {
  return formatSessionCookie("", cookieSecure, 0);
}

export function requireOriginCheck(req: Request, ctx: AppContext): Response | null {
  const csrf = verifyCsrfAndOrigin({
    method: req.method,
    originHeader: req.headers.get("origin"),
    refererHeader: req.headers.get("referer"),
    appUrl: ctx.env.APP_URL,
    csrfHeader: req.headers.get("x-csrf-token"),
    sessionCsrfToken: null,
    requireSessionToken: false,
  });
  if (!csrf.ok) {
    return jsonResponse({ error: csrf.reason }, 403);
  }
  return null;
}

export async function requireAuth(
  req: Request,
  ctx: AppContext,
  options: { mutate?: boolean } = {},
): Promise<
  | { ok: true; session: SessionRecord; rawToken: string; refreshedCookie: string }
  | { ok: false; response: Response }
> {
  const rawToken = extractSessionCookie(req, ctx.env.COOKIE_SECURE);
  if (!rawToken) {
    return { ok: false, response: jsonResponse({ error: "Authentication required." }, 401) };
  }

  const nowMs = ctx.clock.nowMs();
  const session = await validateAndSlideSession(ctx.db, rawToken, nowMs);
  if (!session) {
    return { ok: false, response: jsonResponse({ error: "Invalid or expired session." }, 401) };
  }

  if (process.env.REQUIRE_EMAIL_VERIFICATION === "true") {
    const [u] = await ctx.db.orm
      .select({ emailVerifiedAt: users.emailVerifiedAt })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);
    if (!u || u.emailVerifiedAt === null) {
      return {
        ok: false,
        response: jsonResponse(
          {
            code: "EMAIL_NOT_VERIFIED",
            error: "Confirm your email address to open the workspace.",
          },
          403,
        ),
      };
    }
  }

  if (options.mutate !== false) {
    const csrf = verifyCsrfAndOrigin({
      method: req.method,
      originHeader: req.headers.get("origin"),
      refererHeader: req.headers.get("referer"),
      appUrl: ctx.env.APP_URL,
      csrfHeader: req.headers.get("x-csrf-token"),
      sessionCsrfToken: session.csrfToken,
      requireSessionToken: true,
    });
    if (!csrf.ok) {
      return { ok: false, response: jsonResponse({ error: csrf.reason }, 403) };
    }
  }

  const remainingSeconds = Math.max(0, Math.floor((session.expiresAt - nowMs) / 1000));
  const refreshedCookie = formatSessionCookie(rawToken, ctx.env.COOKIE_SECURE, remainingSeconds);
  return { ok: true, session, rawToken, refreshedCookie };
}

export function extractClientIp(req: Request, trustedProxyHops: number = 0): string {
  if (trustedProxyHops <= 0) {
    return "direct";
  }
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const idx = parts.length - trustedProxyHops;
    const chosen = idx >= 0 ? parts[idx] : parts[0];
    if (chosen) return chosen;
  }
  return req.headers.get("x-real-ip")?.trim() || "direct";
}
