// src/infrastructure/auth/tokens.ts — Single-use, short-lived SHA-256 hashed auth tokens
import crypto from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { DrizzleDb } from "../db/client";
import { authTokens } from "../db/schema";

export type AuthTokenPurpose = "password_reset" | "email_verify";

export function hashAuthToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export async function issueAuthToken(
  orm: DrizzleDb,
  params: {
    userId: string;
    purpose: AuthTokenPurpose;
    ttlMs?: number;
    nowMs?: number;
  },
): Promise<{ rawToken: string; expiresAt: number }> {
  const nowMs = params.nowMs ?? Date.now();
  const ttlMs = params.ttlMs ?? (params.purpose === "password_reset" ? 30 * 60_000 : 24 * 3600_000);
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashAuthToken(rawToken);
  const expiresAt = nowMs + ttlMs;

  await orm.insert(authTokens).values({
    tokenHash,
    userId: params.userId,
    purpose: params.purpose,
    expiresAt,
    usedAt: null,
    createdAt: nowMs,
  });

  return { rawToken, expiresAt };
}

export async function consumeAuthToken(
  orm: DrizzleDb,
  params: {
    rawToken: string;
    purpose: AuthTokenPurpose;
    nowMs?: number;
  },
): Promise<{ ok: true; userId: string } | { ok: false; reason: "invalid" | "expired" | "used" }> {
  const nowMs = params.nowMs ?? Date.now();
  const tokenHash = hashAuthToken(params.rawToken);

  const [row] = await orm
    .select()
    .from(authTokens)
    .where(and(eq(authTokens.tokenHash, tokenHash), eq(authTokens.purpose, params.purpose)))
    .limit(1);

  if (!row) return { ok: false, reason: "invalid" };
  if (row.usedAt !== null) return { ok: false, reason: "used" };
  if (row.expiresAt < nowMs) return { ok: false, reason: "expired" };

  const updated = await orm
    .update(authTokens)
    .set({ usedAt: nowMs })
    .where(and(eq(authTokens.tokenHash, tokenHash), isNull(authTokens.usedAt)))
    .returning();

  if (updated.length === 0) {
    return { ok: false, reason: "used" };
  }

  return { ok: true, userId: row.userId };
}
