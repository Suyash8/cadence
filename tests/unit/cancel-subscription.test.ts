import { afterEach, describe, expect, it, vi } from "vitest";
import { cancelProviderSubscription } from "@/infrastructure/billing/cancel-subscription";

const row = {
  billingRail: "razorpay_upi_autopay",
  providerSubscriptionId: "sub_1",
  status: "active",
} as unknown as Parameters<typeof cancelProviderSubscription>[0];

describe("cancelling before account deletion", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("fails closed without provider credentials", async () => {
    vi.stubEnv("RAZORPAY_KEY_ID", "");
    const result = await cancelProviderSubscription(row, { immediately: true });
    expect(result.status).toBe("failed");
  });

  it("cancels immediately, not at cycle end", async () => {
    vi.stubEnv("RAZORPAY_KEY_ID", "k");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "s");
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
    const result = await cancelProviderSubscription(row, { immediately: true });
    expect(result.status).toBe("cancelled");
    expect(String(spy.mock.calls[0]?.[1]?.body)).toContain('"cancel_at_cycle_end":0');
  });
});
