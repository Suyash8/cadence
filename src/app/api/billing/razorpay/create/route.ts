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

  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId || !keySecret) {
    return NextResponse.json(
      {
        code: "PAYMENTS_NOT_CONFIGURED",
        error: "Razorpay UPI checkout is not configured on this instance yet.",
      },
      { status: 503 },
    );
  }

  const basicAuth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  const apiBase = (process.env.RAZORPAY_API_BASE_URL ?? "https://api.razorpay.com").replace(/\/+$/, "");

  try {
    // Monthly INR plans use Razorpay /v1/subscriptions (UPI Autopay e-Mandate)
    if (billingCycle === "monthly") {
      const planId =
        tier === "elite"
          ? process.env.RAZORPAY_PLAN_ELITE_MONTHLY_INR?.trim()
          : process.env.RAZORPAY_PLAN_PRO_MONTHLY_INR?.trim();
      if (!planId) {
        return NextResponse.json(
          {
            code: "PAYMENTS_NOT_CONFIGURED",
            error: "Monthly Razorpay plan ID is not configured on this instance.",
          },
          { status: 503 },
        );
      }
      const subRes = await fetch(`${apiBase}/v1/subscriptions`, {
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
        signal: AbortSignal.timeout(10_000),
      });
      if (!subRes.ok) {
        return NextResponse.json(
          { code: "PAYMENT_PROVIDER_ERROR", error: "Unable to create Razorpay subscription." },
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

    const orderRes = await fetch(`${apiBase}/v1/orders`, {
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
      signal: AbortSignal.timeout(10_000),
    });

    if (!orderRes.ok) {
      return NextResponse.json(
        { code: "PAYMENT_PROVIDER_ERROR", error: "Unable to create Razorpay order right now." },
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
  } catch (err) {
    const isTimeout =
      err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    return NextResponse.json(
      {
        code: isTimeout ? "PAYMENT_PROVIDER_TIMEOUT" : "PAYMENT_PROVIDER_UNREACHABLE",
        error: isTimeout
          ? "Razorpay did not respond within 10 seconds. Please try again."
          : "Unable to reach Razorpay right now. Please try again.",
      },
      { status: isTimeout ? 504 : 502 },
    );
  }
}
