import { getUserEntitlement } from "@/infrastructure/billing/entitlement-service";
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

  const [entitlement, view] = await Promise.all([
    getUserEntitlement(ctx.db.orm, auth.session.userId),
    ctx.runSimulation.execute(auth.session.userId, loopProfileId),
  ]);

  // BUG-09: Gate full Copula simulation payload on Starter while keeping historical mastery 100% readable
  const simulationGated = entitlement.tier === "starter";

  return authedJsonResponse(auth, {
    ...view,
    entitlementTier: entitlement.tier,
    simulationGated,
    ...(simulationGated ? { simulation: undefined } : {}),
  });
}
