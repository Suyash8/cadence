import { authedJsonResponse, requireAuth } from "../_lib/http";
import { resolveAppContext } from "../_lib/runtime";

export async function GET(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const loopProfileId = url.searchParams.get("loopProfileId") ?? undefined;
  if (loopProfileId !== undefined && !ctx.catalog.loopProfiles[loopProfileId]) {
    return authedJsonResponse(auth, { error: "Invalid loopProfileId." }, 400);
  }

  const view = await ctx.runSimulation.execute(auth.session.userId, loopProfileId);
  return authedJsonResponse(auth, view);
}
