import { jsonResponse, requireAuth } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

export async function GET(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  const profile = await ctx.uow.withTransaction((repos) =>
    repos.userData.getProfile(auth.session.userId),
  );

  return jsonResponse(
    {
      userId: auth.session.userId,
      email: auth.session.email,
      csrfToken: auth.session.csrfToken,
      profile,
    },
    200,
    { "set-cookie": auth.refreshedCookie },
  );
}
