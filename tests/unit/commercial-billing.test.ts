import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { compileChoppedFreePrompt } from "@/domain/engine/chopped-free-prompt";
import {
  canAccessFeature,
  canAccessNodeTier,
  computeGstBreakdown,
  computePrepaidStackedPeriodEnd,
  getPlanPriceMinor,
  GRACE_PERIOD_MS,
  isLocalOwnerEliteBypassAllowed,
  MS_PER_DAY_BILLING,
  requiredTierForNodeTier,
  resolveEffectiveTier,
} from "@/domain/engine/entitlements";
import {
  verifyRazorpaySignature,
  verifyStripeSignature,
} from "@/infrastructure/billing/entitlement-service";
import { buildSinglePagePdf } from "@/infrastructure/billing/pdf-builder";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";

describe("Cadence 4.0 Commercial Billing, Entitlements & Security Invariants", () => {
  it("enforces exact 3-tier INR/USD pricing matrix and 18% GST SAC 999293 math", () => {
    expect(getPlanPriceMinor("starter", "INR", "monthly")).toBe(0);
    expect(getPlanPriceMinor("pro", "INR", "monthly")).toBe(59_900);
    expect(getPlanPriceMinor("pro", "INR", "sprint_90d")).toBe(149_900);
    expect(getPlanPriceMinor("pro", "INR", "yearly")).toBe(499_900);
    expect(getPlanPriceMinor("pro", "USD", "monthly")).toBe(1_900);
    expect(getPlanPriceMinor("elite", "INR", "sprint_90d")).toBe(299_900);
    expect(getPlanPriceMinor("elite", "USD", "yearly")).toBe(29_900);

    const inrGst = computeGstBreakdown(149_900, "INR");
    expect(inrGst.gstRatePct).toBe(18);
    expect(inrGst.sacCode).toBe("999293");
    expect(inrGst.subtotalMinor + inrGst.gstMinor).toBe(149_900);
    expect(inrGst.gstMinor).toBeGreaterThan(22_000);

    const usdGst = computeGstBreakdown(4_900, "USD");
    expect(usdGst.gstRatePct).toBe(0);
    expect(usdGst.gstMinor).toBe(0);
    expect(usdGst.subtotalMinor).toBe(4_900);
  });

  it("stacks prepaid 90-day UPI Sprint passes without losing active days and honors 72h grace", () => {
    const now = 1_800_000_000_000;
    const existingEnd = now + 20 * MS_PER_DAY_BILLING;
    const stackedEnd = computePrepaidStackedPeriodEnd(existingEnd, now, "sprint_90d");
    expect(stackedEnd).toBe(existingEnd + 90 * MS_PER_DAY_BILLING);

    // During 72h grace period, user keeps Pro access
    expect(
      resolveEffectiveTier("pro", "grace_period", now - 1000, now + GRACE_PERIOD_MS, now),
    ).toBe("pro");
    // After grace expires, falls back cleanly to starter
    expect(resolveEffectiveTier("pro", "grace_period", now - 1000, now - 1, now)).toBe("starter");
  });

  it("gates features accurately by tier", () => {
    expect(canAccessFeature("starter", "direct_ai_generation")).toBe(false);
    expect(canAccessFeature("pro", "direct_ai_generation")).toBe(true);
    expect(canAccessFeature("pro", "jd_to_dag_sprint")).toBe(false);
    expect(canAccessFeature("elite", "jd_to_dag_sprint")).toBe(true);
    expect(canAccessFeature("elite", "verified_skill_transcript")).toBe(true);
  });

  it("verifies raw-body Razorpay HMAC-SHA256 and Stripe signatures in constant time", () => {
    const rawBody = JSON.stringify({
      event: "payment.captured",
      payload: { payment: { entity: { id: "pay_123" } } },
    });
    const secret = "rzp_webhook_test_secret_999";
    const validSig = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");

    expect(verifyRazorpaySignature(rawBody, validSig, secret)).toBe(true);
    expect(verifyRazorpaySignature(rawBody + " ", validSig, secret)).toBe(false);
    expect(verifyRazorpaySignature(rawBody, "deadbeef", secret)).toBe(false);
    expect(verifyRazorpaySignature(rawBody, validSig, "wrong_secret")).toBe(false);

    const ts = 1_750_000_000;
    const stripeSecret = "whsec_test_123";
    const v1 = createHmac("sha256", stripeSecret).update(`${ts}.${rawBody}`, "utf8").digest("hex");
    expect(verifyStripeSignature(rawBody, `t=${ts},v1=${v1}`, stripeSecret, ts + 10)).toBe(true);
    expect(verifyStripeSignature(rawBody, `t=${ts},v1=${v1}`, stripeSecret, ts + 1000)).toBe(false);
  });

  it("enforces Chopped Free Prompt IP protection with zero DAG/telemetry/schema leaks", () => {
    const prompt = compileChoppedFreePrompt({
      topicName: "Sliding Window",
      targetLanguage: "python",
      difficultyLabel: "medium",
    });
    const lines = prompt.split("\n");
    expect(lines.length).toBe(3);
    expect(prompt.toLowerCase()).not.toContain("fsrs");
    expect(prompt.toLowerCase()).not.toContain("elo");
    expect(prompt.toLowerCase()).not.toContain("schema_version");
    expect(prompt.toLowerCase()).not.toContain("dsa.");
    expect(prompt.toLowerCase()).not.toContain("learner_context");
  });

  it("strictly blocks LOCAL_OWNER_ELITE_BYPASS in production", () => {
    expect(isLocalOwnerEliteBypassAllowed("production", "true")).toBe(false);
    expect(isLocalOwnerEliteBypassAllowed("development", "true")).toBe(true);
    expect(isLocalOwnerEliteBypassAllowed("development", "false")).toBe(false);
  });

  it("contains zero self-host/Docker/free-forever copy in WORKSPACE_COPY (De-OSS gate)", () => {
    const allCopy = Object.values(WORKSPACE_COPY).join(" ").toLowerCase();
    expect(allCopy).not.toMatch(/self-host|docker|free forever|bring your own/);
  });

  it("enforces curriculum node tier locks across Starter, Pro, and Elite (BUG-09)", () => {
    expect(canAccessNodeTier("starter", 0)).toBe(true);
    expect(canAccessNodeTier("starter", 1, true)).toBe(true);
    expect(canAccessNodeTier("starter", 1, false)).toBe(false);
    expect(canAccessNodeTier("starter", 2)).toBe(false);
    expect(canAccessNodeTier("pro", 4)).toBe(true);
    expect(canAccessNodeTier("pro", 5)).toBe(false);
    expect(canAccessNodeTier("elite", 5)).toBe(true);
    expect(requiredTierForNodeTier(0)).toBeNull();
    expect(requiredTierForNodeTier(3)).toBe("pro");
    expect(requiredTierForNodeTier(5)).toBe("elite");
  });

  it("generates a valid spec-compliant binary PDF 1.4 invoice & transcript (BUG-12)", () => {
    const pdf = buildSinglePagePdf("CADENCE LABS — TAX INVOICE", [
      "Invoice ID: INV-RZP-123",
      "SAC Code: 999293",
      "Total Paid: INR 1,499",
    ]);
    const text = Buffer.from(pdf).toString("utf8");
    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    expect(text).toContain("SAC Code: 999293");
    expect(text.trim().endsWith("%%EOF")).toBe(true);
  });
});
