// src/app/api/billing/stripe/checkout/route.ts
// Creates a Stripe Global USD Checkout Session for Pro / Elite plans.
import { NextResponse } from "next/server";
import { z } from "zod";
import { getPlanPriceMinor, type BillingCycle } from "@/domain/engine/entitlements";
import { authedJsonResponse, parseJsonBody, requireAuth } from "../../../_lib/http";
import { resolveAppContext } from "../../../_lib/runtime";

const StripeCheckoutSchema = z
  .object({
    tier: z.enum(["pro", "elite"]),
    billingCycle: z.enum(["monthly", "sprint_90d", "yearly"]),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req, StripeCheckoutSchema);
  if (!parsed.ok) return parsed.response;

  const { tier, billingCycle } = parsed.data;
  const amountMinor = getPlanPriceMinor(tier, "USD", billingCycle as BillingCycle);
  const stripeKey = process.env.STRIPE_SECRET_KEY;
  const origin = req.headers.get("origin") ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

  if (stripeKey) {
    const mode = billingCycle === "sprint_90d" ? "payment" : "subscription";
    const params = new URLSearchParams();
    params.set("mode", mode);
    params.set("client_reference_id", auth.session.userId);
    params.set("success_url", `${origin}/settings/billing?checkout=success`);
    params.set("cancel_url", `${origin}/pricing?checkout=canceled`);
    params.set("metadata[user_id]", auth.session.userId);
    params.set("metadata[tier]", tier);
    params.set("metadata[billing_cycle]", billingCycle);
    params.set("line_items[0][quantity]", "1");
    params.set("line_items[0][price_data][currency]", "usd");
    params.set("line_items[0][price_data][unit_amount]", String(amountMinor));
    params.set(
      "line_items[0][price_data][product_data][name]",
      `Cadence ${tier.toUpperCase()} (${billingCycle})`,
    );
    if (mode === "subscription") {
      params.set(
        "line_items[0][price_data][recurring][interval]",
        billingCycle === "yearly" ? "year" : "month",
      );
      // BUG-04: Propagate metadata onto Stripe Subscription so invoice.paid renewals resolve userId
      params.set("subscription_data[metadata][user_id]", auth.session.userId);
      params.set("subscription_data[metadata][tier]", tier);
      params.set("subscription_data[metadata][billing_cycle]", billingCycle);
    }

    const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: "Unable to initialize Stripe Checkout session." },
        { status: 502 },
      );
    }

    const session = (await res.json()) as { id: string; url: string };
    return authedJsonResponse(auth, {
      mode: "live",
      sessionId: session.id,
      checkoutUrl: session.url,
      amountMinor,
      currency: "USD",
    });
  }

  return authedJsonResponse(auth, {
    mode: "preview",
    sessionId: `cs_preview_${tier}_${billingCycle}_${Date.now()}`,
    checkoutUrl: null,
    amountMinor,
    currency: "USD",
    message:
      "Stripe secret key is not configured in this environment. Set STRIPE_SECRET_KEY to enable live USD Checkout.",
  });
}
