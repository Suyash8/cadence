import { eq } from "drizzle-orm";
import { z } from "zod";
import { MAX_PASSWORD_LENGTH, verifyPassword } from "@/infrastructure/auth/password";
import { users } from "@/infrastructure/db/schema";
import { buildExpiredSessionCookie, jsonResponse, parseJsonBody, requireAuth } from "../_lib/http";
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
