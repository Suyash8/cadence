// src/app/api/auth/forgot-password/route.ts — Issues single-use password reset link via transactional email
import { eq } from "drizzle-orm";
import { z } from "zod";
import { issueAuthToken } from "@/infrastructure/auth/tokens";
import { users } from "@/infrastructure/db/schema";
import { createEmailProvider } from "@/infrastructure/email/email-provider";
import { jsonResponse, parseJsonBody, requireOriginCheck } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const ForgotPasswordSchema = z
  .object({
    email: z.string().trim().email().max(254),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const originErr = requireOriginCheck(req, ctx);
  if (originErr) return originErr;

  const parsed = await parseJsonBody(req, ForgotPasswordSchema);
  if (!parsed.ok) return parsed.response;

  const emailProvider = createEmailProvider();
  if (!emailProvider) {
    return jsonResponse(
      {
        code: "EMAIL_NOT_CONFIGURED",
        error: "Password reset email is not set up on this deployment. Contact the operator.",
      },
      503,
    );
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const [user] = await ctx.db.orm
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  if (user) {
    const { rawToken } = await issueAuthToken(ctx.db.orm, {
      userId: user.id,
      purpose: "password_reset",
      nowMs: ctx.clock.nowMs(),
    });
    const resetUrl = `${ctx.env.APP_URL.replace(/\/$/, "")}/reset-password?token=${encodeURIComponent(rawToken)}`;
    // A provider outage must look the same as an unknown address, or it reveals which exist.
    await emailProvider
      .send({
        to: user.email,
        subject: "Reset your Cadence password",
        text: `Someone asked to reset the password for this address. The link works once and expires in 30 minutes:\n\n${resetUrl}\n\nIf that was not you, ignore this email. Nothing has changed.`,
        html: `<p>Someone asked to reset the password for this address. The link works once and expires in 30 minutes:</p><p><a href="${resetUrl}">${resetUrl}</a></p><p>If that was not you, ignore this email. Nothing has changed.</p>`,
      })
      .catch((err: unknown) => {
        console.error("password reset email failed", err instanceof Error ? err.message : err);
      });
  }

  // Always return a generic 200 response to avoid email enumeration
  return jsonResponse({
    ok: true,
    message: "If that address has an account, a reset link is on its way.",
  });
}
