// src/app/api/webhooks/stripe/route.ts
// Raw-body timing-safe HMAC-SHA256 Stripe global webhook handler (bypasses CSRF, idempotent via payment_webhook_events).
import { NextResponse } from "next/server";
import type { BillingCycle } from "@/domain/engine/entitlements";
import {
  activatePaidEntitlement,
  markEntitlementCanceled,
  markEntitlementGracePeriod,
  recordWebhookEventIfNew,
  sha256Hex,
  verifyStripeSignature,
} from "@/infrastructure/billing/entitlement-service";
import { resolveAppContext } from "../../_lib/runtime";

interface StripeWebhookEvent {
  id?: string;
  type?: string;
  data?: {
    object?: {
      id?: string;
      customer?: string;
      subscription?: string;
      amount_total?: number;
      amount_paid?: number;
      currency?: string;
      client_reference_id?: string;
      metadata?: Record<string, string>;
    };
  };
}

export async function POST(req: Request): Promise<Response> {
  const rawBody = await req.text();
  const signature = req.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET ?? "";

  if (!verifyStripeSignature(rawBody, signature, secret)) {
    return NextResponse.json({ error: "Invalid Stripe signature" }, { status: 400 });
  }

  let event: StripeWebhookEvent;
  try {
    event = JSON.parse(rawBody) as StripeWebhookEvent;
  } catch {
    return NextResponse.json({ error: "Malformed JSON payload" }, { status: 400 });
  }

  const eventType = event.type ?? "unknown";
  const obj = event.data?.object;
  const meta = obj?.metadata ?? {};
  const userId = obj?.client_reference_id ?? meta.user_id ?? meta.userId ?? null;
  const eventId = event.id ?? `stripe_${sha256Hex(rawBody).slice(0, 32)}`;

  const ctx = await resolveAppContext(req);
  const { isNew } = await recordWebhookEventIfNew(ctx.db.orm, {
    eventId,
    provider: "stripe",
    eventType,
    payloadSha256: sha256Hex(rawBody),
    userId,
  });

  if (!isNew) {
    return NextResponse.json({ ok: true, duplicate: true }, { status: 200 });
  }

  if (userId) {
    const tier = meta.tier === "elite" ? "elite" : "pro";
    const cycleRaw = meta.billing_cycle ?? meta.billingCycle ?? "monthly";
    const billingCycle: BillingCycle =
      cycleRaw === "sprint_90d" || cycleRaw === "yearly" ? cycleRaw : "monthly";

    if (eventType === "checkout.session.completed" || eventType === "invoice.paid") {
      await activatePaidEntitlement(ctx.db.orm, {
        userId,
        tier,
        billingRail: "stripe_global",
        billingCycle,
        currency: obj?.currency?.toUpperCase() === "INR" ? "INR" : "USD",
        amountMinor: obj?.amount_total ?? obj?.amount_paid ?? 0,
        provider: "stripe",
        providerPaymentId: obj?.id ?? eventId,
        providerCustomerId: obj?.customer ?? null,
        providerSubscriptionId: obj?.subscription ?? null,
      });
    } else if (eventType === "invoice.payment_failed") {
      await markEntitlementGracePeriod(ctx.db.orm, userId);
    } else if (eventType === "customer.subscription.deleted") {
      await markEntitlementCanceled(ctx.db.orm, userId);
    }
  }

  return NextResponse.json({ ok: true, eventType }, { status: 200 });
}
