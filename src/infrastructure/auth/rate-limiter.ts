import { and, eq, lt, lte, sql } from "drizzle-orm";
import type { CadenceDb } from "../db/client";
import { rateLimitCounters } from "../db/schema";

export const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const RATE_LIMIT_MAX_FAILURES = 5;
export const RATE_LIMIT_EMAIL_MAX_FAILURES = 15;
export const RATE_LIMIT_SIGNUP_MAX_ATTEMPTS = 10;
export const RATE_LIMIT_BASE_BACKOFF_MS = 30 * 1000;

export interface RateLimitStatus {
  allowed: boolean;
  failures: number;
  retryAfterSeconds: number;
}

export function buildLoginRateLimitKey(ip: string, email: string): string {
  return `login:${ip.trim()}:${email.trim().toLowerCase()}`;
}

export function buildLoginEmailRateLimitKey(email: string): string {
  return `login:email:${email.trim().toLowerCase()}`;
}

export function buildSignupRateLimitKey(ip: string): string {
  return `signup:${ip.trim()}`;
}

export function buildApiRateLimitKey(scope: string, userId: string): string {
  return `api:${scope}:${userId}`;
}

export class PostgresRateLimiter {
  constructor(private readonly db: CadenceDb) {}

  async check(
    key: string,
    nowMs: number,
    maxFailures: number = RATE_LIMIT_MAX_FAILURES,
  ): Promise<RateLimitStatus> {
    const rows = await this.db.orm
      .select()
      .from(rateLimitCounters)
      .where(eq(rateLimitCounters.key, key))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return { allowed: true, failures: 0, retryAfterSeconds: 0 };
    }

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

    if (row.failures >= maxFailures) {
      return {
        allowed: false,
        failures: row.failures,
        retryAfterSeconds: Math.ceil((row.windowStartMs + RATE_LIMIT_WINDOW_MS - nowMs) / 1000),
      };
    }

    return { allowed: true, failures: row.failures, retryAfterSeconds: 0 };
  }

  async recordFailure(
    key: string,
    nowMs: number,
    maxFailures: number = RATE_LIMIT_MAX_FAILURES,
  ): Promise<RateLimitStatus> {
    const windowCutoff = nowMs - RATE_LIMIT_WINDOW_MS;
    const rows = await this.db.orm
      .insert(rateLimitCounters)
      .values({
        key,
        failures: 1,
        windowStartMs: nowMs,
        blockedUntilMs: 0,
        updatedAt: nowMs,
      })
      .onConflictDoUpdate({
        target: rateLimitCounters.key,
        set: {
          failures: sql`CASE WHEN ${rateLimitCounters.windowStartMs} <= ${windowCutoff} THEN 1 ELSE ${rateLimitCounters.failures} + 1 END`,
          windowStartMs: sql`CASE WHEN ${rateLimitCounters.windowStartMs} <= ${windowCutoff} THEN ${nowMs} ELSE ${rateLimitCounters.windowStartMs} END`,
          blockedUntilMs: sql`CASE WHEN ${rateLimitCounters.windowStartMs} <= ${windowCutoff} THEN 0 ELSE ${rateLimitCounters.blockedUntilMs} END`,
          updatedAt: nowMs,
        },
      })
      .returning();

    const row = rows[0];
    const failures = row ? Number(row.failures) : 1;
    let blockedUntilMs = row ? Number(row.blockedUntilMs) : 0;

    if (failures >= maxFailures) {
      const exponent = Math.min(5, failures - maxFailures);
      const backoffMs = Math.min(
        RATE_LIMIT_WINDOW_MS,
        RATE_LIMIT_BASE_BACKOFF_MS * Math.pow(2, exponent),
      );
      const candidateBlock = nowMs + backoffMs;
      if (candidateBlock > blockedUntilMs) {
        blockedUntilMs = candidateBlock;
        await this.db.orm
          .update(rateLimitCounters)
          .set({
            blockedUntilMs: sql`GREATEST(${rateLimitCounters.blockedUntilMs}, ${candidateBlock})`,
            updatedAt: nowMs,
          })
          .where(eq(rateLimitCounters.key, key));
      }
    }

    return {
      allowed: blockedUntilMs <= nowMs && failures < maxFailures,
      failures,
      retryAfterSeconds: blockedUntilMs > nowMs ? Math.ceil((blockedUntilMs - nowMs) / 1000) : 0,
    };
  }

  async reset(key: string): Promise<void> {
    await this.db.orm.delete(rateLimitCounters).where(eq(rateLimitCounters.key, key));
  }

  async pruneExpired(nowMs: number): Promise<void> {
    const cutoff = nowMs - RATE_LIMIT_WINDOW_MS * 2;
    await this.db.orm
      .delete(rateLimitCounters)
      .where(
        and(lt(rateLimitCounters.updatedAt, cutoff), lte(rateLimitCounters.blockedUntilMs, nowMs)),
      );
  }
}
