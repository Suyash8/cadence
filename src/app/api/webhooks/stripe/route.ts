// src/app/api/webhooks/stripe/route.ts
// Raw-body timing-safe HMAC-SHA256 Stripe global webhook handler (bypasses CSRF, atomic idempotency).
import { NextResponse } from "next/server";
import {
  type BillingCycle,
  type CurrencyCode,
  getPlanPriceMinor,
} from "@/domain/engine/entitlements";
import {
  activatePaidEntitlement,
  findEntitlementByCustomerId,
  hasInvoiceForPayment,
  markEntitlementCanceled,
  markEntitlementGracePeriod,
  markEntitlementRefunded,
  markInvoiceRefunded,
  processWebhookAtomically,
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
      invoice?: string;
      payment_intent?: string;
      amount?: number;
      amount_refunded?: number;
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
          period?: { end?: number };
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
    meta.tier === "elite" ? "elite" : meta.tier === "pro" ? "pro" : (fallbackTier ?? "pro");
  const cycleRaw = meta.billing_cycle ?? meta.billingCycle ?? fallbackCycle ?? "monthly";
  const billingCycle: BillingCycle =
    cycleRaw === "sprint_90d" || cycleRaw === "yearly" ? cycleRaw : "monthly";
  const currency: CurrencyCode = obj?.currency?.toUpperCase() === "INR" ? "INR" : "USD";
  const paidMinor = obj?.amount_total ?? obj?.amount_paid ?? 0;

  if (userId && (eventType === "checkout.session.completed" || eventType === "invoice.paid")) {
    const expectedMinor = getPlanPriceMinor(tier, currency, billingCycle);
    if (paidMinor < expectedMinor) {
      return NextResponse.json(
        { error: "AMOUNT_MISMATCH", paidMinor, expectedMinor },
        { status: 400 },
      );
    }
  }

  const linePeriodEnd = obj?.lines?.data?.[0]?.period?.end;
  const providerPeriodEndMs =
    typeof linePeriodEnd === "number" && linePeriodEnd > 0 ? linePeriodEnd * 1000 : null;

  const eventId = event.id ?? `stripe_${sha256Hex(rawBody).slice(0, 32)}`;
  const { isNew } = await processWebhookAtomically(
    ctx.db.orm,
    {
      eventId,
      provider: "stripe",
      eventType,
      payloadSha256: sha256Hex(rawBody),
      userId,
    },
    async (tx) => {
      if (!userId) return;
      if (eventType === "checkout.session.completed" || eventType === "invoice.paid") {
        // One payment, one id: a subscription's checkout session names the same invoice that
        // invoice.paid carries, so the second event is recognised as a duplicate.
        const paymentId = obj?.invoice ?? obj?.payment_intent ?? obj?.id ?? eventId;
        const alreadyCredited = await hasInvoiceForPayment(tx, "stripe", paymentId);
        if (!alreadyCredited) {
          await activatePaidEntitlement(tx, {
            userId,
            tier,
            billingRail: "stripe_global",
            billingCycle,
            currency,
            amountMinor: paidMinor,
            provider: "stripe",
            providerPaymentId: paymentId,
            providerCustomerId: obj?.customer ?? null,
            providerSubscriptionId: obj?.subscription ?? null,
            providerPeriodEndMs,
          });
        }
      } else if (eventType === "invoice.payment_failed") {
        await markEntitlementGracePeriod(tx, userId);
      } else if (eventType === "customer.subscription.deleted") {
        await markEntitlementCanceled(tx, userId);
      } else if (eventType === "charge.refunded" || eventType === "charge.dispute.created") {
        const partial =
          eventType === "charge.refunded" &&
          obj?.amount !== undefined &&
          obj.amount_refunded !== undefined &&
          obj.amount_refunded < obj.amount;
        if (partial) return;
        for (const id of [obj?.invoice, obj?.payment_intent]) {
          if (id) await markInvoiceRefunded(tx, "stripe", id);
        }
        await markEntitlementRefunded(tx, userId);
      }
    },
  );

  if (!isNew) {
    return NextResponse.json({ ok: true, duplicate: true }, { status: 200 });
  }

  return NextResponse.json({ ok: true, eventType }, { status: 200 });
}
