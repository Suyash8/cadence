// src/proxy.ts — Edge Rate Limiter via Upstash Redis REST API (True Sliding Window + Zero DB Writes)
import { NextRequest, NextResponse } from "next/server";
import { contentSecurityPolicy } from "./lib/security/csp";

const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL;
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const TRUSTED_PROXY_HOPS = Math.max(
  0,
  Math.min(10, Number.parseInt(process.env.TRUSTED_PROXY_HOPS || "1", 10) || 0),
);

function extractClientIp(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      // Pick the right-most untrusted hop (prevents client-spoofed leading XFF values)
      const idx = Math.max(0, parts.length - TRUSTED_PROXY_HOPS);
      return parts[idx] ?? parts[parts.length - 1] ?? "127.0.0.1";
    }
  }
  return req.headers.get("x-real-ip")?.trim() || "127.0.0.1";
}

if (process.env.NODE_ENV === "production" && (!UPSTASH_URL || !UPSTASH_TOKEN)) {
  console.warn(
    "[cadence] UPSTASH_REDIS_REST_URL/TOKEN are not set: edge rate limiting is off. Database limits still apply to sign-in and judging.",
  );
}

async function checkUpstashSlidingWindow(
  key: string,
  limit: number,
  windowSec: number,
): Promise<{ allowed: boolean; retryAfterMs: number }> {
  if (!UPSTASH_URL || !UPSTASH_TOKEN) return { allowed: true, retryAfterMs: 0 };

  const nowMs = Date.now();
  const windowStartMs = nowMs - windowSec * 1000;
  const member = `${nowMs}:${Math.random().toString(36).slice(2, 10)}`;

  try {
    const res = await fetch(`${UPSTASH_URL.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${UPSTASH_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["ZREMRANGEBYSCORE", key, "0", String(windowStartMs)],
        ["ZADD", key, String(nowMs), member],
        ["ZCARD", key],
        ["EXPIRE", key, String(windowSec + 5)],
      ]),
      signal: AbortSignal.timeout(800),
    });

    if (!res.ok) return { allowed: true, retryAfterMs: 0 };
    const data = (await res.json()) as Array<{ result?: number }>;
    const count = Number(data?.[2]?.result ?? 1);
    if (count > limit) {
      return { allowed: false, retryAfterMs: windowSec * 1000 };
    }
    return { allowed: true, retryAfterMs: 0 };
  } catch {
    return { allowed: true, retryAfterMs: 0 };
  }
}

/** Next reads the nonce from the request's CSP header and stamps it on its own scripts. */
function pageWithNonce(req: NextRequest): NextResponse {
  const nonce = btoa(crypto.randomUUID());
  const policy = contentSecurityPolicy(nonce, process.env.NODE_ENV === "development");
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", policy);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("content-security-policy", policy);
  return res;
}

export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (!path.startsWith("/api/")) return pageWithNonce(req);
  if (!UPSTASH_URL || !UPSTASH_TOKEN || path.startsWith("/api/webhooks/")) {
    return NextResponse.next();
  }

  const ip = extractClientIp(req);
  let prefix = "rl:api";
  let limit = 120;
  if (path.startsWith("/api/auth/")) {
    prefix = "rl:auth";
    limit = 15;
  } else if (path.startsWith("/api/ai/")) {
    prefix = "rl:ai";
    limit = 12;
  } else if (path.startsWith("/api/execute")) {
    prefix = "rl:exec";
    limit = 20;
  }

  const { allowed, retryAfterMs } = await checkUpstashSlidingWindow(`${prefix}:${ip}`, limit, 60);
  if (!allowed) {
    return NextResponse.json(
      { error: "RATE_LIMITED", retryAfterMs },
      { status: 429, headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) } },
    );
  }
  return NextResponse.next();
}

export const config = {
  // Every API route and page; not build assets, the worker script or files with an extension.
  matcher: ["/api/:path*", "/((?!api/|_next/|workers/|.*\\..*).*)"],
};
