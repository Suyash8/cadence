import { loadUserEngineStateTx } from "@/application";
import { getLocalDateKey } from "@/domain/engine";
import { jsonResponse, requireAuth } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

const LOCAL_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  const nowMs = ctx.clock.nowMs();
  const url = new URL(req.url);
  const requestedDate = url.searchParams.get("localDate");
  if (requestedDate !== null && !LOCAL_DATE_REGEX.test(requestedDate)) {
    return jsonResponse({ error: "Invalid localDate format. Expected YYYY-MM-DD." }, 400);
  }

  return ctx.uow.withTransaction(async (repos) => {
    const [userNodes, userEdges] = await Promise.all([
      repos.userContent.listNodes(auth.session.userId),
      repos.userContent.listEdges(auth.session.userId),
    ]);
    const dag = ctx.catalog.buildEffectiveDag(userNodes, userEdges);
    const { profile, state } = await loadUserEngineStateTx(auth.session.userId, repos, dag);

    const localDate =
      requestedDate ?? getLocalDateKey(nowMs, profile.timezone, profile.rollover_hour);
    const plan = Object.hasOwn(state.plan_days, localDate) ? state.plan_days[localDate]! : null;

    return jsonResponse({
      localDate,
      plan,
      plans: Object.values(state.plan_days).sort((a, b) =>
        a.local_date.localeCompare(b.local_date),
      ),
      carryOver: state.carry_over_items,
      probeQueue: state.probe_queue.filter((p) => !p.completed),
      bridgeRequests: state.bridge_requests.filter((b) => b.status === "open"),
    });
  });
}
