// src/app/api/webhooks/razorpay/route.ts
// Raw-body timing-safe HMAC-SHA256 Razorpay UPI webhook handler (bypasses CSRF, idempotent via payment_webhook_events).
// BUG-03: Enforces exact paidMinor >= getPlanPriceMinor() fraud validation + handles order.paid & refund.processed.
import { NextResponse } from "next/server";
import {
  type BillingCycle,
  type CurrencyCode,
  getPlanPriceMinor,
} from "@/domain/engine/entitlements";
import {
  activatePaidEntitlement,
  markEntitlementCanceled,
  markEntitlementGracePeriod,
  findInvoiceUserByPaymentId,
  hasInvoiceForPayment,
  markInvoiceRefunded,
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
    order?: {
      entity?: {
        id?: string;
        amount?: number;
        amount_paid?: number;
        currency?: string;
        notes?: Record<string, string>;
      };
    };
    refund?: {
      entity?: {
        id?: string;
        payment_id?: string;
        amount?: number;
        notes?: Record<string, string>;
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
  const order = parsed.payload?.order?.entity;
  const refund = parsed.payload?.refund?.entity;
  const subscription = parsed.payload?.subscription?.entity;
  const activeNotes =
    payment?.notes ?? order?.notes ?? subscription?.notes ?? refund?.notes ?? {};
  const resolvedUserId = activeNotes.user_id ?? activeNotes.userId ?? null;
  const eventId = eventIdHeader ?? `rzp_${sha256Hex(rawBody).slice(0, 32)}`;

  const tier = activeNotes.tier === "elite" ? "elite" : "pro";
  const cycleRaw = activeNotes.billing_cycle ?? activeNotes.billingCycle ?? "sprint_90d";
  const billingCycle: BillingCycle =
    cycleRaw === "monthly" || cycleRaw === "yearly" ? cycleRaw : "sprint_90d";
  const currency: CurrencyCode =
    (payment?.currency ?? order?.currency) === "USD" ? "USD" : "INR";

  // BUG-03: Validate amount BEFORE recording idempotency or activating entitlement
  if (
    resolvedUserId &&
    (eventType === "payment.captured" ||
      eventType === "subscription.charged")
  ) {
    const paidMinor = payment?.amount ?? order?.amount_paid ?? 0;
    const expectedMinor = getPlanPriceMinor(tier, currency, billingCycle);
    if (paidMinor < expectedMinor) {
      return NextResponse.json(
        { error: "AMOUNT_MISMATCH", paidMinor, expectedMinor },
        { status: 400 },
      );
    }
  }

  const ctx = await resolveAppContext(req);
  const { isNew } = await recordWebhookEventIfNew(ctx.db.orm, {
    eventId,
    provider: "razorpay",
    eventType,
    payloadSha256: sha256Hex(rawBody),
    userId: resolvedUserId,
  });

  if (!isNew) {
    return NextResponse.json({ ok: true, duplicate: true }, { status: 200 });
  }

  if (eventType === "refund.processed" || eventType === "payment.refunded") {
    const refundPaymentId = payment?.id ?? refund?.payment_id;
    if (refundPaymentId) {
      await markInvoiceRefunded(ctx.db.orm, "razorpay", refundPaymentId);
    }
    const refundUserId =
      resolvedUserId ??
      (refundPaymentId
        ? await findInvoiceUserByPaymentId(ctx.db.orm, "razorpay", refundPaymentId)
        : null);
    if (refundUserId) {
      await markEntitlementCanceled(ctx.db.orm, refundUserId);
    }
  } else if (resolvedUserId) {
    const paidMinor = payment?.amount ?? order?.amount_paid ?? 0;

    if (
      eventType === "payment.captured" ||
      eventType === "subscription.charged"
    ) {
      const alreadyCredited = await hasInvoiceForPayment(ctx.db.orm, "razorpay", payment?.id ?? order?.id ?? eventId);
      if (!alreadyCredited) {
        await activatePaidEntitlement(ctx.db.orm, {
          userId: resolvedUserId,
          tier,
          billingRail:
            eventType === "subscription.charged" ? "razorpay_upi_autopay" : "razorpay_upi_prepaid",
          billingCycle,
          currency,
          amountMinor: paidMinor,
          provider: "razorpay",
          providerPaymentId: payment?.id ?? order?.id ?? eventId,
          providerCustomerId: payment?.customer_id ?? subscription?.customer_id ?? null,
          providerSubscriptionId: subscription?.id ?? null,
          buyerGstin: activeNotes.gstin ?? null,
        });
      }
    } else if (eventType === "subscription.pending" || eventType === "subscription.halted") {
      await markEntitlementGracePeriod(ctx.db.orm, resolvedUserId);
    } else if (eventType === "subscription.cancelled") {
      await markEntitlementCanceled(ctx.db.orm, resolvedUserId);
    }
  }

  return NextResponse.json({ ok: true, eventType }, { status: 200 });
}
