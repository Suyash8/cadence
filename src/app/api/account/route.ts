import { buildExpiredSessionCookie, jsonResponse, requireAuth } from "../_lib/http";
import { resolveAppContext } from "../_lib/runtime";

export async function DELETE(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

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
