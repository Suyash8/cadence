import { eq } from "drizzle-orm";
import type { CadenceDb } from "../db/client";
import { rateLimitCounters } from "../db/schema";

export const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const RATE_LIMIT_MAX_FAILURES = 5;
export const RATE_LIMIT_BASE_BACKOFF_MS = 30 * 1000;

export interface RateLimitStatus {
  allowed: boolean;
  failures: number;
  retryAfterSeconds: number;
}

export function buildLoginRateLimitKey(ip: string, email: string): string {
  return `login:${ip.trim()}:${email.trim().toLowerCase()}`;
}

export class PostgresRateLimiter {
  constructor(private readonly db: CadenceDb) {}

  async check(key: string, nowMs: number): Promise<RateLimitStatus> {
    const rows = await this.db.orm
      .select()
      .from(rateLimitCounters)
      .where(eq(rateLimitCounters.key, key))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return { allowed: true, failures: 0, retryAfterSeconds: 0 };
    }

    // Window expired -> clean reset
    if (nowMs - row.windowStartMs >= RATE_LIMIT_WINDOW_MS) {
      return { allowed: true, failures: 0, retryAfterSeconds: 0 };
    }

    if (row.blockedUntilMs > nowMs) {
      return {
        allowed: false,
        failures: row.failures,
        retryAfterSeconds: Math.ceil((row.blockedUntilMs - nowMs) / 1000),
      };
    }

    if (row.failures >= RATE_LIMIT_MAX_FAILURES) {
      return {
        allowed: false,
        failures: row.failures,
        retryAfterSeconds: Math.ceil((row.windowStartMs + RATE_LIMIT_WINDOW_MS - nowMs) / 1000),
      };
    }

    return { allowed: true, failures: row.failures, retryAfterSeconds: 0 };
  }

  async recordFailure(key: string, nowMs: number): Promise<RateLimitStatus> {
    const rows = await this.db.orm
      .select()
      .from(rateLimitCounters)
      .where(eq(rateLimitCounters.key, key))
      .limit(1);

    const row = rows[0];
    const windowExpired = !row || nowMs - row.windowStartMs >= RATE_LIMIT_WINDOW_MS;
    const nextFailures = windowExpired ? 1 : row.failures + 1;
    const nextWindowStart = windowExpired ? nowMs : row.windowStartMs;

    let blockedUntilMs = 0;
    if (nextFailures >= RATE_LIMIT_MAX_FAILURES) {
      const exponent = Math.min(5, nextFailures - RATE_LIMIT_MAX_FAILURES);
      const backoffMs = Math.min(
        RATE_LIMIT_WINDOW_MS,
        RATE_LIMIT_BASE_BACKOFF_MS * Math.pow(2, exponent),
      );
      blockedUntilMs = nowMs + backoffMs;
    }

    await this.db.orm
      .insert(rateLimitCounters)
      .values({
        key,
        failures: nextFailures,
        windowStartMs: nextWindowStart,
        blockedUntilMs,
        updatedAt: nowMs,
      })
      .onConflictDoUpdate({
        target: rateLimitCounters.key,
        set: {
          failures: nextFailures,
          windowStartMs: nextWindowStart,
          blockedUntilMs,
          updatedAt: nowMs,
        },
      });

    return {
      allowed: blockedUntilMs <= nowMs && nextFailures < RATE_LIMIT_MAX_FAILURES,
      failures: nextFailures,
      retryAfterSeconds: blockedUntilMs > nowMs ? Math.ceil((blockedUntilMs - nowMs) / 1000) : 0,
    };
  }

  async reset(key: string): Promise<void> {
    await this.db.orm.delete(rateLimitCounters).where(eq(rateLimitCounters.key, key));
  }
}
