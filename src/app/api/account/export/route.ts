import { jsonResponse, requireAuth } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

export async function GET(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  const data = await ctx.uow.withTransaction((repos) =>
    repos.userData.exportAllUserData(auth.session.userId, ctx.clock.nowMs()),
  );
  if (!data) {
    return jsonResponse({ error: "User not found." }, 404);
  }
  return jsonResponse(data, 200, {
    "content-disposition": 'attachment; filename="cadence-export.json"',
  });
}
