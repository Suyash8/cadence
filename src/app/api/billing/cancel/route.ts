// src/app/api/billing/cancel/route.ts — BUG-12: Stripe Billing Portal & Razorpay UPI Autopay Cancel
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { userEntitlements } from "@/infrastructure/db/schema";
import { authedJsonResponse, requireAuth } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const [row] = await ctx.db.orm
    .select()
    .from(userEntitlements)
    .where(eq(userEntitlements.userId, auth.session.userId))
    .limit(1);

  if (!row || row.tier === "starter") {
    return authedJsonResponse(auth, {
      ok: true,
      action: "none",
      message: "Your workspace is already on the free Starter plan.",
    });
  }

  const origin = ctx.env.APP_URL.replace(/\/$/, "");

  // Stripe Global: redirect to Stripe Customer Billing Portal
  if (row.billingRail === "stripe_global") {
    const stripeKey = process.env.STRIPE_SECRET_KEY;
    if (stripeKey && row.providerCustomerId) {
      const params = new URLSearchParams();
      params.set("customer", row.providerCustomerId);
      params.set("return_url", `${origin}/settings/billing`);
      const portalRes = await fetch("https://api.stripe.com/v1/billing_portal/sessions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${stripeKey}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
        signal: AbortSignal.timeout(10_000),
      });
      if (!portalRes.ok) {
        return NextResponse.json(
          { error: "Unable to create Stripe Billing Portal session." },
          { status: 502 },
        );
      }
      const portal = (await portalRes.json()) as { url: string };
      return authedJsonResponse(auth, { ok: true, action: "portal", portalUrl: portal.url });
    }
    return authedJsonResponse(auth, {
      ok: true,
      action: "preview",
      message: "Stripe Billing Portal requires STRIPE_SECRET_KEY and an active Stripe customer ID.",
    });
  }

  // Razorpay Monthly UPI Autopay: cancel at cycle end
  if (row.billingRail === "razorpay_upi_autopay" && row.providerSubscriptionId) {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      return NextResponse.json(
        { error: "Razorpay credentials are not configured on this server." },
        { status: 503 },
      );
    }
    const basicAuth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
    const cancelRes = await fetch(
      `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(row.providerSubscriptionId)}/cancel`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${basicAuth}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ cancel_at_cycle_end: 1 }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!cancelRes.ok) {
      return NextResponse.json(
        { error: "Unable to cancel Razorpay UPI Autopay subscription." },
        { status: 502 },
      );
    }
    // Keep status active through currentPeriodEnd when cancel_at_cycle_end: 1 succeeded
    const periodEndIso = row.currentPeriodEnd ? new Date(row.currentPeriodEnd).toISOString().slice(0, 10) : "end of billing cycle";
    return authedJsonResponse(auth, {
      ok: true,
      action: "cancel_scheduled",
      message: `UPI Autopay cancellation scheduled. You retain full access until ${periodEndIso}.`,
    });
  }

  // Prepaid 90-day / Yearly pass has zero auto-renew
  return authedJsonResponse(auth, {
    ok: true,
    action: "prepaid_no_autorenew",
    message:
      "Prepaid UPI Sprint passes do not auto-renew. Your access will automatically revert to Starter when the pass ends.",
  });
}
