import { getUserEntitlement } from "@/infrastructure/billing/entitlement-service";
import { computeMeasurementSummary } from "@/lib/ux/measurement";
import { computeEvidenceSummary } from "@/lib/ux/passOdds";
import { authedJsonResponse, requireAuth } from "../_lib/http";
import { resolveAppContext } from "../_lib/runtime";
import { ServerTiming } from "../_lib/timing";

export async function GET(req: Request): Promise<Response> {
  const timing = new ServerTiming();
  const endSession = timing.start("session");
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  endSession();
  if (!auth.ok) return timing.apply(auth.response);

  const url = new URL(req.url);
  const loopProfileId = url.searchParams.get("loopProfileId") ?? undefined;
  if (loopProfileId !== undefined && !ctx.catalog.loopProfiles[loopProfileId]) {
    return timing.apply(authedJsonResponse(auth, { error: "Invalid loopProfileId." }, 400));
  }

  const endEngine = timing.start("engine");
  const [entitlement, view] = await Promise.all([
    getUserEntitlement(ctx.db.orm, auth.session.userId),
    ctx.runSimulation.execute(auth.session.userId, loopProfileId),
  ]);
  endEngine();

  const evidence = computeEvidenceSummary(view.skills);
  const measurement = computeMeasurementSummary(view.skills);
  // Gate full Copula simulation payload on Starter or when insufficient evidence exists
  const simulationGated = entitlement.tier === "starter";
  const suppressSimulation = simulationGated || !evidence.hasEnoughSignal;

  // Omit unactionable noise (e.g. delta_per_hour: 0.0001) when sensitivity delta is negligible
  const actionableSensitivity = suppressSimulation
    ? []
    : view.sensitivity.filter((item) => item.delta_pass >= 0.005);

  return timing.apply(
    authedJsonResponse(auth, {
      ...view,
      entitlementTier: entitlement.tier,
      simulationGated,
      calibratedSkillCount: evidence.calibratedSkillCount,
      evidenceThreshold: evidence.threshold,
      evidenceStatus: evidence.status,
      measurement,
      priorRangePct: evidence.priorRangePct,
      sensitivity: actionableSensitivity,
      simulation: suppressSimulation ? null : view.simulation,
    }),
  );
}
