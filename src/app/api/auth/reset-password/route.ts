// src/app/api/auth/reset-password/route.ts — Consumes single-use reset token, updates password, revokes all sessions
import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  hashPassword,
} from "@/infrastructure/auth/password";
import { revokeAllUserSessions } from "@/infrastructure/auth/session";
import { consumeAuthToken } from "@/infrastructure/auth/tokens";
import { users } from "@/infrastructure/db/schema";
import { jsonResponse, parseJsonBody, requireOriginCheck } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const ResetPasswordSchema = z
  .object({
    token: z.string().min(16).max(256),
    newPassword: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const originErr = requireOriginCheck(req, ctx);
  if (originErr) return originErr;

  const parsed = await parseJsonBody(req, ResetPasswordSchema);
  if (!parsed.ok) return parsed.response;

  // Hash first: a failure here must not spend the single-use token.
  const nextHash = await hashPassword(parsed.data.newPassword);
  const nowMs = ctx.clock.nowMs();
  const consumed = await consumeAuthToken(ctx.db.orm, {
    rawToken: parsed.data.token,
    purpose: "password_reset",
    nowMs,
  });

  if (!consumed.ok) {
    return jsonResponse(
      {
        code: "INVALID_RESET_TOKEN",
        error: "That reset link is expired or already used. Request a new one.",
      },
      400,
    );
  }

  await ctx.db.orm
    .update(users)
    .set({ passwordHash: nextHash, updatedAt: nowMs })
    .where(eq(users.id, consumed.userId));

  // Invalidate every existing session so stolen/old sessions stop working immediately
  await revokeAllUserSessions(ctx.db, consumed.userId, nowMs);

  return jsonResponse({
    ok: true,
    message: "Password saved. Every other session is signed out.",
  });
}
