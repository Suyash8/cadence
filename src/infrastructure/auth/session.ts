import { and, eq, isNull, lte, or } from "drizzle-orm";
import crypto from "node:crypto";
import type { CadenceDb, DrizzleDb } from "../db/client";
import { sessions, users } from "../db/schema";

export const SESSION_SLIDING_TTL_MS = 30 * 24 * 3600 * 1000;
export const SESSION_ABSOLUTE_TTL_MS = 90 * 24 * 3600 * 1000;

export interface SessionRecord {
  id: string;
  userId: string;
  email: string;
  csrfToken: string;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  absoluteExpiresAt: number;
}

export interface CreatedSession {
  rawToken: string;
  session: SessionRecord;
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function getSessionCookieName(cookieSecure: boolean): string {
  return cookieSecure ? "__Host-cadence_session" : "cadence_session";
}

export function formatSessionCookie(
  rawToken: string,
  cookieSecure: boolean,
  maxAgeSeconds: number = Math.floor(SESSION_SLIDING_TTL_MS / 1000),
): string {
  const name = getSessionCookieName(cookieSecure);
  const parts = [
    `${name}=${rawToken}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.max(0, maxAgeSeconds)}`,
  ];
  if (cookieSecure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export async function createSession(
  db: CadenceDb,
  userId: string,
  email: string,
  nowMs: number,
  tx?: DrizzleDb,
): Promise<CreatedSession> {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(rawToken);
  const csrfToken = crypto.randomBytes(24).toString("base64url");
  const sessionId = crypto.randomUUID();

  const expiresAt = nowMs + SESSION_SLIDING_TTL_MS;
  const absoluteExpiresAt = nowMs + SESSION_ABSOLUTE_TTL_MS;
  const exec = tx ?? db.orm;

  await exec.insert(sessions).values({
    id: sessionId,
    userId,
    tokenHash,
    csrfToken,
    createdAt: nowMs,
    lastSeenAt: nowMs,
    expiresAt,
    absoluteExpiresAt,
    revokedAt: null,
  });

  return {
    rawToken,
    session: {
      id: sessionId,
      userId,
      email,
      csrfToken,
      createdAt: nowMs,
      lastSeenAt: nowMs,
      expiresAt,
      absoluteExpiresAt,
    },
  };
}

export const SESSION_SLIDE_THROTTLE_MS = 5 * 60 * 1000;

export async function validateAndSlideSession(
  db: CadenceDb,
  rawToken: string,
  nowMs: number,
): Promise<SessionRecord | null> {
  if (!rawToken) return null;
  const tokenHash = hashSessionToken(rawToken);

  const rows = await db.orm
    .select({
      session: sessions,
      email: users.email,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt)))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  const s = row.session;
  if (nowMs >= s.expiresAt || nowMs >= s.absoluteExpiresAt) {
    return null;
  }

  if (nowMs - s.lastSeenAt < SESSION_SLIDE_THROTTLE_MS) {
    return {
      id: s.id,
      userId: s.userId,
      email: row.email,
      csrfToken: s.csrfToken,
      createdAt: s.createdAt,
      lastSeenAt: s.lastSeenAt,
      expiresAt: s.expiresAt,
      absoluteExpiresAt: s.absoluteExpiresAt,
    };
  }

  const nextExpiresAt = Math.min(nowMs + SESSION_SLIDING_TTL_MS, s.absoluteExpiresAt);
  await db.orm
    .update(sessions)
    .set({
      lastSeenAt: nowMs,
      expiresAt: nextExpiresAt,
    })
    .where(eq(sessions.id, s.id));

  return {
    id: s.id,
    userId: s.userId,
    email: row.email,
    csrfToken: s.csrfToken,
    createdAt: s.createdAt,
    lastSeenAt: nowMs,
    expiresAt: nextExpiresAt,
    absoluteExpiresAt: s.absoluteExpiresAt,
  };
}

export async function pruneExpiredSessions(db: CadenceDb, nowMs: number): Promise<void> {
  await db.orm
    .delete(sessions)
    .where(or(lte(sessions.expiresAt, nowMs), lte(sessions.absoluteExpiresAt, nowMs)));
}

export async function revokeSession(
  db: CadenceDb,
  rawToken: string,
  nowMs: number,
): Promise<boolean> {
  if (!rawToken) return false;
  const tokenHash = hashSessionToken(rawToken);
  const updated = await db.orm
    .update(sessions)
    .set({ revokedAt: nowMs })
    .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt)))
    .returning();
  return updated.length > 0;
}

export async function revokeAllUserSessions(
  db: CadenceDb,
  userId: string,
  nowMs: number,
  tx?: DrizzleDb,
): Promise<number> {
  const exec = tx ?? db.orm;
  const updated = await exec
    .update(sessions)
    .set({ revokedAt: nowMs })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)))
    .returning();
  return updated.length;
}
