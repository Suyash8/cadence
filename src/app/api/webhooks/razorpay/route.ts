// src/app/api/webhooks/razorpay/route.ts
// Raw-body timing-safe HMAC-SHA256 Razorpay UPI webhook handler (bypasses CSRF, idempotent via payment_webhook_events).
import { NextResponse } from "next/server";
import type { BillingCycle } from "@/domain/engine/entitlements";
import {
  activatePaidEntitlement,
  markEntitlementCanceled,
  markEntitlementGracePeriod,
  recordWebhookEventIfNew,
  sha256Hex,
  verifyRazorpaySignature,
} from "@/infrastructure/billing/entitlement-service";
import { resolveAppContext } from "../../_lib/runtime";

interface RazorpayWebhookPayload {
  event?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        amount?: number;
        currency?: string;
        notes?: Record<string, string>;
        customer_id?: string;
      };
    };
    subscription?: {
      entity?: {
        id?: string;
        customer_id?: string;
        notes?: Record<string, string>;
      };
    };
  };
}

export async function POST(req: Request): Promise<Response> {
  const rawBody = await req.text();
  const signature = req.headers.get("x-razorpay-signature");
  const eventIdHeader = req.headers.get("x-razorpay-event-id");
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET ?? "";

  if (!verifyRazorpaySignature(rawBody, signature, secret)) {
    return NextResponse.json({ error: "Invalid Razorpay signature" }, { status: 400 });
  }

  let parsed: RazorpayWebhookPayload;
  try {
    parsed = JSON.parse(rawBody) as RazorpayWebhookPayload;
  } catch {
    return NextResponse.json({ error: "Malformed JSON payload" }, { status: 400 });
  }

  const eventType = parsed.event ?? "unknown";
  const payment = parsed.payload?.payment?.entity;
  const subscription = parsed.payload?.subscription?.entity;
  const notes = payment?.notes ?? subscription?.notes ?? {};
  const userId = notes.user_id ?? notes.userId ?? null;
  const eventId = eventIdHeader ?? `rzp_${sha256Hex(rawBody).slice(0, 32)}`;

  const ctx = await resolveAppContext(req);
  const { isNew } = await recordWebhookEventIfNew(ctx.db.orm, {
    eventId,
    provider: "razorpay",
    eventType,
    payloadSha256: sha256Hex(rawBody),
    userId,
  });

  if (!isNew) {
    return NextResponse.json({ ok: true, duplicate: true }, { status: 200 });
  }

  if (userId) {
    const tier = notes.tier === "elite" ? "elite" : "pro";
    const cycleRaw = notes.billing_cycle ?? notes.billingCycle ?? "sprint_90d";
    const billingCycle: BillingCycle =
      cycleRaw === "monthly" || cycleRaw === "yearly" ? cycleRaw : "sprint_90d";

    if (eventType === "payment.captured" || eventType === "subscription.charged") {
      await activatePaidEntitlement(ctx.db.orm, {
        userId,
        tier,
        billingRail:
          eventType === "subscription.charged" ? "razorpay_upi_autopay" : "razorpay_upi_prepaid",
        billingCycle,
        currency: payment?.currency === "USD" ? "USD" : "INR",
        amountMinor: payment?.amount ?? 0,
        provider: "razorpay",
        providerPaymentId: payment?.id ?? eventId,
        providerCustomerId: payment?.customer_id ?? subscription?.customer_id ?? null,
        providerSubscriptionId: subscription?.id ?? null,
        buyerGstin: notes.gstin ?? null,
      });
    } else if (eventType === "subscription.pending" || eventType === "subscription.halted") {
      await markEntitlementGracePeriod(ctx.db.orm, userId);
    } else if (eventType === "subscription.cancelled") {
      await markEntitlementCanceled(ctx.db.orm, userId);
    }
  }

  return NextResponse.json({ ok: true, eventType }, { status: 200 });
}
