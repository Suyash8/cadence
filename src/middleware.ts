// src/middleware.ts — BUG-15: Edge Rate Limiter via Upstash Redis REST API (Zero Supabase DB Writes)
// Automatically bypasses /api/webhooks/* so Razorpay & Stripe payment callbacks are never rate-limited.
import { type NextRequest, NextResponse } from "next/server";

const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL;
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

async function checkUpstashSlidingWindow(
  key: string,
  limit: number,
  windowSec: number,
): Promise<{ allowed: boolean; retryAfterMs: number }> {
  if (!UPSTASH_URL || !UPSTASH_TOKEN) return { allowed: true, retryAfterMs: 0 };
  const bucket = Math.floor(Date.now() / (windowSec * 1000));
  const fullKey = `${key}:${bucket}`;
  try {
    const res = await fetch(`${UPSTASH_URL.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${UPSTASH_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", fullKey],
        ["EXPIRE", fullKey, String(windowSec + 5)],
      ]),
    });
    if (!res.ok) return { allowed: true, retryAfterMs: 0 };
    const data = (await res.json()) as Array<{ result?: number }>;
    const count = Number(data?.[0]?.result ?? 0);
    if (count > limit) {
      const nextBucketMs = (bucket + 1) * windowSec * 1000;
      return { allowed: false, retryAfterMs: Math.max(1000, nextBucketMs - Date.now()) };
    }
    return { allowed: true, retryAfterMs: 0 };
  } catch {
    // Fail-open on transient Upstash network error so paying users aren't locked out
    return { allowed: true, retryAfterMs: 0 };
  }
}

export async function middleware(req: NextRequest): Promise<NextResponse> {
  const path = req.nextUrl.pathname;
  if (!UPSTASH_URL || !UPSTASH_TOKEN || path.startsWith("/api/webhooks/")) {
    return NextResponse.next();
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "127.0.0.1";
  let prefix = "rl:api";
  let limit = 120;
  if (path.startsWith("/api/auth/")) {
    prefix = "rl:auth";
    limit = 10;
  } else if (path.startsWith("/api/ai/")) {
    prefix = "rl:ai";
    limit = 12;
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
  matcher: ["/api/:path*"],
};
