// src/app/api/webhooks/stripe/route.ts
// Raw-body timing-safe HMAC-SHA256 Stripe global webhook handler (bypasses CSRF, idempotent via payment_webhook_events).
// BUG-04: Resolves userId on invoice.paid renewals via subscription_details/lines metadata OR providerCustomerId lookup
// and enforces exact paidMinor >= getPlanPriceMinor() validation.
import { NextResponse } from "next/server";
import {
  type BillingCycle,
  type CurrencyCode,
  getPlanPriceMinor,
} from "@/domain/engine/entitlements";
import {
  activatePaidEntitlement,
  findEntitlementByCustomerId,
  markEntitlementCanceled,
  markEntitlementGracePeriod,
  hasInvoiceForPayment,
  markInvoiceRefunded,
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
      subscription_details?: {
        metadata?: Record<string, string>;
      };
      lines?: {
        data?: Array<{
          metadata?: Record<string, string>;
        }>;
      };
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
  const meta: Record<string, string> = {
    ...(obj?.lines?.data?.[0]?.metadata ?? {}),
    ...(obj?.subscription_details?.metadata ?? {}),
    ...(obj?.metadata ?? {}),
  };

  const ctx = await resolveAppContext(req);
  let userId = obj?.client_reference_id ?? meta.user_id ?? meta.userId ?? null;
  let fallbackTier: "pro" | "elite" | null = null;
  let fallbackCycle: BillingCycle | null = null;

  // BUG-04: Fallback customer lookup when Stripe renewal invoice omits metadata/client_reference_id
  if (!userId && obj?.customer) {
    const existing = await findEntitlementByCustomerId(ctx.db.orm, obj.customer);
    if (existing) {
      userId = existing.userId;
      fallbackTier = existing.tier === "elite" ? "elite" : "pro";
      fallbackCycle =
        existing.billingCycle === "yearly" || existing.billingCycle === "sprint_90d"
          ? existing.billingCycle
          : "monthly";
    }
  }

  const tier: "pro" | "elite" =
    meta.tier === "elite" ? "elite" : meta.tier === "pro" ? "pro" : fallbackTier ?? "pro";
  const cycleRaw = meta.billing_cycle ?? meta.billingCycle ?? fallbackCycle ?? "monthly";
  const billingCycle: BillingCycle =
    cycleRaw === "sprint_90d" || cycleRaw === "yearly" ? cycleRaw : "monthly";
  const currency: CurrencyCode = obj?.currency?.toUpperCase() === "INR" ? "INR" : "USD";
  const paidMinor = obj?.amount_total ?? obj?.amount_paid ?? 0;

  if (
    userId &&
    (eventType === "checkout.session.completed" || eventType === "invoice.paid")
  ) {
    const expectedMinor = getPlanPriceMinor(tier, currency, billingCycle);
    if (paidMinor < expectedMinor) {
      return NextResponse.json(
        { error: "AMOUNT_MISMATCH", paidMinor, expectedMinor },
        { status: 400 },
      );
    }
  }

  const eventId = event.id ?? `stripe_${sha256Hex(rawBody).slice(0, 32)}`;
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
    if (eventType === "checkout.session.completed" || eventType === "invoice.paid") {
      const alreadyCredited = await hasInvoiceForPayment(ctx.db.orm, "stripe", obj?.id ?? eventId);
      if (!alreadyCredited) {
        await activatePaidEntitlement(ctx.db.orm, {
        userId,
        tier,
        billingRail: "stripe_global",
        billingCycle,
        currency,
        amountMinor: paidMinor,
        provider: "stripe",
        providerPaymentId: obj?.id ?? eventId,
        providerCustomerId: obj?.customer ?? null,
        providerSubscriptionId: obj?.subscription ?? null,
      });
      }
    } else if (eventType === "invoice.payment_failed") {
      await markEntitlementGracePeriod(ctx.db.orm, userId);
    } else if (eventType === "customer.subscription.deleted" || eventType === "charge.refunded" || eventType === "charge.dispute.created") {
      if (obj?.id) await markInvoiceRefunded(ctx.db.orm, "stripe", obj.id);
      await markEntitlementCanceled(ctx.db.orm, userId);
    }
  }

  return NextResponse.json({ ok: true, eventType }, { status: 200 });
}
