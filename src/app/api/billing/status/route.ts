// src/app/api/billing/status/route.ts
import { PLAN_CATALOG } from "@/domain/engine/entitlements";
import {
  getUserEntitlement,
  listUserInvoices,
} from "@/infrastructure/billing/entitlement-service";
import { authedJsonResponse, requireAuth } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

export async function GET(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  const [entitlement, invoices] = await Promise.all([
    // Pass the app clock: without it this resolves against real time, which reads a trial as
    // expired whenever the process clock and the request clock disagree.
    getUserEntitlement(ctx.db.orm, auth.session.userId, ctx.clock.nowMs()),
    listUserInvoices(ctx.db.orm, auth.session.userId),
  ]);

  return authedJsonResponse(auth, {
    entitlement,
    plan: PLAN_CATALOG[entitlement.tier],
    invoices,
  });
}
