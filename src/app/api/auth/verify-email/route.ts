// src/app/api/auth/verify-email/route.ts — Consumes single-use email verification token
import { eq } from "drizzle-orm";
import { z } from "zod";
import { consumeAuthToken } from "@/infrastructure/auth/tokens";
import { users } from "@/infrastructure/db/schema";
import { jsonResponse, parseJsonBody, requireOriginCheck } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const VerifyEmailSchema = z
  .object({
    token: z.string().min(16).max(256),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const originErr = requireOriginCheck(req, ctx);
  if (originErr) return originErr;

  const parsed = await parseJsonBody(req, VerifyEmailSchema);
  if (!parsed.ok) return parsed.response;

  const nowMs = ctx.clock.nowMs();
  const consumed = await consumeAuthToken(ctx.db.orm, {
    rawToken: parsed.data.token,
    purpose: "email_verify",
    nowMs,
  });

  if (!consumed.ok) {
    return jsonResponse(
      {
        code: "INVALID_VERIFICATION_TOKEN",
        error: "That verification link is expired or already used. Sign in to request a new one.",
      },
      400,
    );
  }

  await ctx.db.orm
    .update(users)
    .set({ emailVerifiedAt: nowMs, updatedAt: nowMs })
    .where(eq(users.id, consumed.userId));

  return jsonResponse({ ok: true, message: "Email address verified." });
}
