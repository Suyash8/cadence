import type { userEntitlements } from "@/infrastructure/db/schema";

type Entitlement = typeof userEntitlements.$inferSelect;

export type CancelOutcome =
  { status: "cancelled" } | { status: "nothing_to_cancel" } | { status: "failed"; message: string };

/**
 * Stops future charges at the payment provider. "Already gone" counts as success; anything that
 * leaves a mandate possibly running is a failure, so the caller can keep the account that the
 * customer would need in order to cancel it.
 */
export async function cancelProviderSubscription(
  row: Entitlement | undefined,
  options: { immediately: boolean },
): Promise<CancelOutcome> {
  const id = row?.providerSubscriptionId;
  if (!row || !id || row.status === "canceled") return { status: "nothing_to_cancel" };

  if (row.billingRail === "stripe_global") {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) return { status: "failed", message: "Stripe is not configured on this server." };
    const res = await fetch(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(id)}`, {
      method: options.immediately ? "DELETE" : "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      ...(options.immediately ? {} : { body: "cancel_at_period_end=true" }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok || res.status === 404) return { status: "cancelled" };
    return { status: "failed", message: "Stripe did not cancel the subscription." };
  }

  if (row.billingRail === "razorpay_upi_autopay") {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      return { status: "failed", message: "Razorpay is not configured on this server." };
    }
    const res = await fetch(
      `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(id)}/cancel`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ cancel_at_cycle_end: options.immediately ? 0 : 1 }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (res.ok) return { status: "cancelled" };
    const detail = await res.text();
    if (/already (been )?cancel|not cancellable in (cancelled|completed|expired)/i.test(detail)) {
      return { status: "cancelled" };
    }
    return { status: "failed", message: "Razorpay did not cancel the subscription." };
  }

  return { status: "nothing_to_cancel" };
}
