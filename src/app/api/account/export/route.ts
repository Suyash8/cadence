import { buildApiRateLimitKey } from "@/infrastructure/auth/rate-limiter";
import { authedJsonResponse, enforceApiRateLimit, requireAuth } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

export async function GET(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  const limited = await enforceApiRateLimit(
    ctx,
    buildApiRateLimitKey("account_export", auth.session.userId),
    10,
  );
  if (limited) return limited;

  const data = await ctx.uow.withTransaction((repos) =>
    repos.userData.exportAllUserData(auth.session.userId, ctx.clock.nowMs()),
  );
  if (!data) {
    return authedJsonResponse(
      auth,
      { error: "This account no longer exists. Sign in again." },
      404,
    );
  }
  return authedJsonResponse(auth, data, 200, {
    "content-disposition": 'attachment; filename="cadence-export.json"',
  });
}
