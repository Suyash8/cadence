// src/app/api/billing/razorpay/create/route.ts
// Creates a Razorpay Order (90-Day UPI Sprint / Yearly Prepaid) or Subscription (Monthly UPI AutoPay).
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  computeGstBreakdown,
  getPlanPriceMinor,
  type BillingCycle,
} from "@/domain/engine/entitlements";
import { authedJsonResponse, parseJsonBody, requireAuth } from "../../../_lib/http";
import { resolveAppContext } from "../../../_lib/runtime";

const CreateRazorpaySchema = z
  .object({
    tier: z.enum(["pro", "elite"]),
    billingCycle: z.enum(["monthly", "sprint_90d", "yearly"]),
    gstin: z.string().trim().max(20).optional(),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: true });
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(req, CreateRazorpaySchema);
  if (!parsed.ok) return parsed.response;

  const { tier, billingCycle, gstin } = parsed.data;
  const amountMinor = getPlanPriceMinor(tier, "INR", billingCycle as BillingCycle);
  const gst = computeGstBreakdown(amountMinor, "INR");

  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (keyId && keySecret) {
    const basicAuth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");

    // BUG-02: Monthly INR plans MUST use Razorpay /v1/subscriptions (UPI Autopay e-Mandate)
    if (billingCycle === "monthly") {
      const planId =
        tier === "elite"
          ? process.env.RAZORPAY_PLAN_ELITE_MONTHLY_INR
          : process.env.RAZORPAY_PLAN_PRO_MONTHLY_INR;
      if (!planId) {
        return NextResponse.json(
          { error: "Monthly Razorpay plan ID not configured." },
          { status: 500 },
        );
      }
      const subRes = await fetch("https://api.razorpay.com/v1/subscriptions", {
        method: "POST",
        headers: {
          Authorization: `Basic ${basicAuth}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          plan_id: planId,
          total_count: 60,
          customer_notify: 1,
          notes: {
            user_id: auth.session.userId,
            tier,
            billing_cycle: "monthly",
            ...(gstin ? { gstin } : {}),
          },
        }),
      });
      if (!subRes.ok) {
        return NextResponse.json(
          { error: "Unable to create Razorpay subscription." },
          { status: 502 },
        );
      }
      const sub = (await subRes.json()) as { id: string };
      return authedJsonResponse(auth, {
        mode: "live",
        keyId,
        subscriptionId: sub.id,
        amountMinor,
        currency: "INR",
        tier,
        billingCycle,
        gst,
      });
    }

    const orderRes = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: amountMinor,
        currency: "INR",
        receipt: `cad_${auth.session.userId.slice(0, 12)}_${Date.now()}`,
        notes: {
          user_id: auth.session.userId,
          tier,
          billing_cycle: billingCycle,
          ...(gstin ? { gstin } : {}),
        },
      }),
    });

    if (!orderRes.ok) {
      return NextResponse.json(
        { error: "Unable to create Razorpay order right now." },
        { status: 502 },
      );
    }

    const order = (await orderRes.json()) as { id: string; amount: number; currency: string };
    return authedJsonResponse(auth, {
      mode: "live",
      keyId,
      orderId: order.id,
      amountMinor: order.amount,
      currency: order.currency,
      tier,
      billingCycle,
      gst,
    });
  }

  // Deterministic preview checkout payload when live Razorpay keys are not configured in env
  return authedJsonResponse(auth, {
    mode: "preview",
    keyId: "rzp_test_configured_on_deploy",
    orderId: `order_preview_${tier}_${billingCycle}_${Date.now()}`,
    amountMinor,
    currency: "INR",
    tier,
    billingCycle,
    gst,
    message:
      "Razorpay keys are not configured in this environment. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to launch live UPI checkout.",
  });
}
