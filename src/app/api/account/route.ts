import { eq } from "drizzle-orm";
import { z } from "zod";
import { buildApiRateLimitKey } from "@/infrastructure/auth/rate-limiter";
import { MAX_PASSWORD_LENGTH, verifyPassword } from "@/infrastructure/auth/password";
import { cancelProviderSubscription } from "@/infrastructure/billing/cancel-subscription";
import { userEntitlements, users } from "@/infrastructure/db/schema";
import {
  buildExpiredSessionCookie,
  enforceApiRateLimit,
  jsonResponse,
  parseJsonBody,
  requireAuth,
} from "../_lib/http";
import { resolveAppContext } from "../_lib/runtime";

const DeleteAccountSchema = z
  .object({
    password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
  })
  .strict();

export async function DELETE(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  // A stolen session must not get unlimited password guesses.
  const limited = await enforceApiRateLimit(
    ctx,
    buildApiRateLimitKey("account_delete", auth.session.userId),
    5,
  );
  if (limited) return limited;

  const parsed = await parseJsonBody(req, DeleteAccountSchema);
  if (!parsed.ok) return parsed.response;

  const rows = await ctx.db.orm
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, auth.session.userId))
    .limit(1);
  const user = rows[0];
  if (!user) {
    return jsonResponse({ error: "Account not found." }, 404);
  }

  const valid = await verifyPassword(user.passwordHash, parsed.data.password);
  if (!valid) {
    return jsonResponse({ error: "Invalid password." }, 401);
  }

  const [entitlement] = await ctx.db.orm
    .select()
    .from(userEntitlements)
    .where(eq(userEntitlements.userId, auth.session.userId))
    .limit(1);
  const cancelled = await cancelProviderSubscription(entitlement, { immediately: true }).catch(
    () => ({ status: "failed" as const, message: "The payment provider did not respond." }),
  );
  if (cancelled.status === "failed") {
    return jsonResponse(
      { error: `${cancelled.message} Your account was not deleted, so you can try again.` },
      502,
    );
  }

  const deleted = await ctx.uow.withTransaction((repos) =>
    repos.userData.deleteAccount(auth.session.userId),
  );
  if (!deleted) {
    return jsonResponse({ error: "Account not found." }, 404);
  }

  return jsonResponse({ ok: true, deleted: true }, 200, {
    "set-cookie": buildExpiredSessionCookie(ctx.env.COOKIE_SECURE),
  });
}
