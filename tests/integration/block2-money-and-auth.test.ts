import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  bindRequestContext,
  createAppContext,
  type AppContext,
} from "../../src/app/api/_lib/runtime";
import { POST as forgotPasswordPost } from "../../src/app/api/auth/forgot-password/route";
import { POST as resetPasswordPost } from "../../src/app/api/auth/reset-password/route";
import { POST as signupPostHandler } from "../../src/app/api/auth/signup/route";
import { POST as verifyEmailPost } from "../../src/app/api/auth/verify-email/route";
import { GET as invoicePdfGet } from "../../src/app/api/billing/invoices/[invoiceId]/pdf/route";
import { POST as razorpayCreatePost } from "../../src/app/api/billing/razorpay/create/route";
import { POST as stripeCheckoutPost } from "../../src/app/api/billing/stripe/checkout/route";
import { GET as capabilitiesGet } from "../../src/app/api/capabilities/route";
import { GET as profileGet } from "../../src/app/api/profile/route";
import { resolveEffectiveTier } from "../../src/domain/engine/entitlements";
import { issueAuthToken } from "../../src/infrastructure/auth/tokens";
import {
  activatePaidEntitlement,
  getUserEntitlement,
  markEntitlementCanceled,
  markEntitlementRefunded,
  processWebhookAtomically,
} from "../../src/infrastructure/billing/entitlement-service";
import { parseEnv } from "../../src/infrastructure/config/env";
import { createPgliteDb } from "../../src/infrastructure/db/client";
import { runMigrations } from "../../src/infrastructure/db/migrate";
import { billingInvoices, userEntitlements } from "../../src/infrastructure/db/schema";

function makeReq(
  ctx: AppContext,
  urlPath: string,
  options: { method?: string; cookie?: string; csrf?: string; body?: unknown } = {},
): Request {
  const headers = new Headers({ origin: "http://localhost:3000" });
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.csrf) headers.set("x-csrf-token", options.csrf);
  if (options.body !== undefined) headers.set("content-type", "application/json");
  const req = new Request(`http://localhost:3000${urlPath}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  return bindRequestContext(req, ctx);
}

describe("Block 2: Money path, atomic webhooks, renewals, GST/Bill of Supply & auth recovery", () => {
  const saved = {
    RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
    RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
    STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
    CADENCE_SELLER_GSTIN: process.env.CADENCE_SELLER_GSTIN,
    REQUIRE_EMAIL_VERIFICATION: process.env.REQUIRE_EMAIL_VERIFICATION,
  };

  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    vi.restoreAllMocks();
  });

  it("verifies 2.1-2.7 end to end", { timeout: 30_000 }, async () => {
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.CADENCE_SELLER_GSTIN;
    delete process.env.REQUIRE_EMAIL_VERIFICATION;

    const db = createPgliteDb();
    await runMigrations(db);
    const nowMs = Date.UTC(2026, 6, 1, 10, 0, 0);
    const env = parseEnv({
      DATABASE_URL: "pglite://memory",
      ALLOW_SIGNUP: "true",
      NODE_ENV: "test",
      APP_ORIGIN: "http://localhost:3000",
      COOKIE_SECURE: "false",
    });
    const ctx = createAppContext({ db, env, clock: { nowMs: () => nowMs } });

    try {
      const signupRes = await signupPostHandler(
        makeReq(ctx, "/api/auth/signup", {
          method: "POST",
          body: { email: "buyer@example.com", password: "correct-horse-battery", timezone: "UTC" },
        }),
      );
      expect(signupRes.status).toBe(201);
      const cookie = (signupRes.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
      const { csrfToken, userId } = (await signupRes.json()) as {
        csrfToken: string;
        userId: string;
      };

      // 2.1: With no keys, capabilities reports paymentsConfigured: false and checkout returns 503 (never preview)
      const capJson = (await (await capabilitiesGet()).json()) as { paymentsConfigured: boolean };
      expect(capJson.paymentsConfigured).toBe(false);

      const rzpUnconf = await razorpayCreatePost(
        makeReq(ctx, "/api/billing/razorpay/create", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: { tier: "pro", billingCycle: "sprint_90d" },
        }),
      );
      expect(rzpUnconf.status).toBe(503);
      expect(JSON.stringify(await rzpUnconf.json())).not.toContain("rzp_test_configured_on_deploy");

      const stripeUnconf = await stripeCheckoutPost(
        makeReq(ctx, "/api/billing/stripe/checkout", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: { tier: "pro", billingCycle: "monthly" },
        }),
      );
      expect(stripeUnconf.status).toBe(503);

      // 2.6: Razorpay timeout returns 504 PAYMENT_PROVIDER_TIMEOUT
      process.env.RAZORPAY_KEY_ID = "rzp_test_123";
      process.env.RAZORPAY_KEY_SECRET = "secret_123";
      vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(
        Object.assign(new Error("The operation was aborted due to timeout"), {
          name: "TimeoutError",
        }),
      );
      const rzpTimeout = await razorpayCreatePost(
        makeReq(ctx, "/api/billing/razorpay/create", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: { tier: "pro", billingCycle: "sprint_90d" },
        }),
      );
      expect(rzpTimeout.status).toBe(504);
      expect(((await rzpTimeout.json()) as { code: string }).code).toBe("PAYMENT_PROVIDER_TIMEOUT");
      vi.restoreAllMocks();

      // 2.2: Atomic webhook rollback on failure so retry succeeds
      await expect(
        processWebhookAtomically(
          ctx.db.orm,
          {
            eventId: "evt_atomic_1",
            provider: "razorpay",
            eventType: "payment.captured",
            payloadSha256: "abc",
            userId,
            nowMs,
          },
          async () => {
            throw new Error("simulated grant failure");
          },
        ),
      ).rejects.toThrow("simulated grant failure");

      // Retry same eventId MUST succeed (not treated as duplicate)
      const retryRes = await processWebhookAtomically(
        ctx.db.orm,
        {
          eventId: "evt_atomic_1",
          provider: "razorpay",
          eventType: "payment.captured",
          payloadSha256: "abc",
          userId,
          nowMs,
        },
        async (tx) => {
          await activatePaidEntitlement(tx, {
            userId,
            tier: "pro",
            billingRail: "razorpay_upi_autopay",
            billingCycle: "monthly",
            currency: "INR",
            amountMinor: 59_900,
            provider: "razorpay",
            providerPaymentId: "pay_1",
            providerPeriodEndMs: nowMs + 30 * 86_400_000,
            nowMs,
          });
        },
      );
      expect(retryRes.isNew).toBe(true);

      // 2.3: Subscription renewal adopts provider period end (does NOT stack +30d on top)
      const renewalEnd = nowMs + 60 * 86_400_000;
      await ctx.db.orm
        .update(userEntitlements)
        .set({ aiGenerationsUsed: 12 })
        .where(eq(userEntitlements.userId, userId));
      await activatePaidEntitlement(ctx.db.orm, {
        userId,
        tier: "pro",
        billingRail: "razorpay_upi_autopay",
        billingCycle: "monthly",
        currency: "INR",
        amountMinor: 59_900,
        provider: "razorpay",
        providerPaymentId: "pay_2",
        providerPeriodEndMs: renewalEnd,
        nowMs: nowMs + 30 * 86_400_000,
      });
      const [entRow] = await ctx.db.orm
        .select()
        .from(userEntitlements)
        .where(eq(userEntitlements.userId, userId));
      expect(entRow?.currentPeriodEnd).toBe(renewalEnd);
      expect(entRow?.aiGenerationsUsed).toBe(0); // Reset on period roll

      // 2.5: Receipt PDF without GSTIN prints Bill of Supply (never NOT_CONFIGURED or raw userId)
      const [inv] = await ctx.db.orm
        .select()
        .from(billingInvoices)
        .where(eq(billingInvoices.userId, userId))
        .limit(1);
      expect(inv).toBeDefined();
      const pdfRes = await invoicePdfGet(
        makeReq(ctx, `/api/billing/invoices/${inv!.invoiceId}/pdf`, { cookie }),
        { params: Promise.resolve({ invoiceId: inv!.invoiceId }) },
      );
      expect(pdfRes.status).toBe(200);
      const pdfText = await pdfRes.text();
      expect(pdfText).not.toContain("NOT_CONFIGURED");
      expect(pdfText).not.toContain(userId);
      expect(pdfText).toContain("buyer@example.com");

      // 2.4: Canceled keeps access until currentPeriodEnd; refunded ends access immediately
      await markEntitlementCanceled(ctx.db.orm, userId, nowMs);
      const entAfterCancel = await getUserEntitlement(ctx.db.orm, userId, nowMs);
      expect(entAfterCancel.tier).toBe("pro");
      expect(resolveEffectiveTier("pro", "canceled", renewalEnd, null, renewalEnd + 1000)).toBe(
        "starter",
      );

      await markEntitlementRefunded(ctx.db.orm, userId, nowMs);
      const entAfterRefund = await getUserEntitlement(ctx.db.orm, userId, nowMs + 1000);
      expect(entAfterRefund.tier).toBe("starter");

      // 2.7: Email verification gate + single-use password reset invalidating old sessions
      process.env.REQUIRE_EMAIL_VERIFICATION = "true";
      const blockedProfile = await profileGet(makeReq(ctx, "/api/profile", { cookie }));
      expect(blockedProfile.status).toBe(403);

      const { rawToken: verifyTok } = await issueAuthToken(ctx.db.orm, {
        userId,
        purpose: "email_verify",
        nowMs,
      });
      const verRes = await verifyEmailPost(
        makeReq(ctx, "/api/auth/verify-email", { method: "POST", body: { token: verifyTok } }),
      );
      expect(verRes.status).toBe(200);

      const allowedProfile = await profileGet(makeReq(ctx, "/api/profile", { cookie }));
      expect(allowedProfile.status).toBe(200);

      // Request reset + consume once + fail second use + old session revoked
      const forgotRes = await forgotPasswordPost(
        makeReq(ctx, "/api/auth/forgot-password", {
          method: "POST",
          body: { email: "buyer@example.com" },
        }),
      );
      expect(forgotRes.status).toBe(200);

      const { rawToken: resetTok } = await issueAuthToken(ctx.db.orm, {
        userId,
        purpose: "password_reset",
        nowMs,
      });
      const reset1 = await resetPasswordPost(
        makeReq(ctx, "/api/auth/reset-password", {
          method: "POST",
          body: { token: resetTok, newPassword: "new-strong-password-123" },
        }),
      );
      expect(reset1.status).toBe(200);

      // Second use of same reset token MUST fail
      const reset2 = await resetPasswordPost(
        makeReq(ctx, "/api/auth/reset-password", {
          method: "POST",
          body: { token: resetTok, newPassword: "another-password-123" },
        }),
      );
      expect(reset2.status).toBe(400);

      // Old session cookie MUST now return 401
      const oldSessRes = await profileGet(makeReq(ctx, "/api/profile", { cookie }));
      expect(oldSessRes.status).toBe(401);
    } finally {
      await db.close();
    }
  });
});
