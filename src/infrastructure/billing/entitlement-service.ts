// src/infrastructure/billing/entitlement-service.ts
// Server-side entitlement resolution, timing-safe HMAC-SHA256 webhook verification,
// idempotent payment activation, prepaid stacking, 72h grace period, and AI quota accounting.
import { getLocalDateKey } from "@/domain/engine/time";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import {
  type BillingCycle,
  type BillingRail,
  computeGstBreakdown,
  computePrepaidStackedPeriodEnd,
  computeTrialWindow,
  type CurrencyCode,
  type EntitlementStatus,
  getCycleDurationDays,
  GRACE_PERIOD_MS,
  isLocalOwnerEliteBypassAllowed,
  MS_PER_DAY_BILLING,
  PLAN_CATALOG,
  type PlanTier,
  resolveEffectiveTier,
  resolveTrialState,
  TRIAL_TIER,
  trialDaysRemaining,
  type TrialState,
} from "@/domain/engine/entitlements";
import type { DrizzleDb } from "../db/client";
import { billingInvoices, paymentWebhookEvents, userEntitlements, users } from "../db/schema";

export interface ResolvedEntitlement {
  userId: string;
  tier: PlanTier;
  storedTier: PlanTier;
  status: EntitlementStatus;
  billingRail: BillingRail;
  billingCycle: BillingCycle | "none";
  currency: CurrencyCode;
  currentPeriodStart: number | null;
  currentPeriodEnd: number | null;
  gracePeriodEndsAt: number | null;
  aiGenerationsUsed: number;
  aiGenerationsLimit: number;
  choppedPromptsUsed: number;
  choppedPromptsLimit: number;
  drillsToday: number;
  remoteRunsToday: number;
  remoteRunsLimit: number;
  localOwnerBypass: boolean;
  /** Signup trial state, read from the entitlement row. `none` for accounts that never had one. */
  trialState: TrialState;
  trialStartedAt: number | null;
  trialEndsAt: number | null;
  trialConsumedAt: number | null;
  trialDaysRemaining: number;
}

export function sha256Hex(rawBody: string): string {
  return createHash("sha256").update(rawBody, "utf8").digest("hex");
}

/**
 * Constant-time Razorpay HMAC-SHA256 webhook signature verifier.
 * Operates strictly on raw request bytes (never JSON.stringify).
 */
export function verifyRazorpaySignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret: string,
): boolean {
  if (!signatureHeader || !webhookSecret) return false;
  const expectedHex = createHmac("sha256", webhookSecret).update(rawBody, "utf8").digest("hex");
  const expectedBuf = Buffer.from(expectedHex, "utf8");
  const actualBuf = Buffer.from(signatureHeader.trim(), "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return timingSafeEqual(expectedBuf, actualBuf);
}

/**
 * Constant-time Stripe webhook signature verifier (`Stripe-Signature: t=...,v1=...`).
 */
export function verifyStripeSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret: string,
  nowSec = Math.floor(Date.now() / 1000),
  toleranceSec = 300,
): boolean {
  if (!signatureHeader || !webhookSecret) return false;
  const parts = signatureHeader.split(",");
  let timestamp = "";
  const signatures: string[] = [];
  for (const part of parts) {
    const [k, v] = part.trim().split("=");
    if (k === "t" && v) timestamp = v;
    if (k === "v1" && v) signatures.push(v);
  }
  const tsNum = Number(timestamp);
  if (!timestamp || !Number.isFinite(tsNum) || signatures.length === 0) return false;
  if (Math.abs(nowSec - tsNum) > toleranceSec) return false;

  const signedPayload = `${timestamp}.${rawBody}`;
  const expectedHex = createHmac("sha256", webhookSecret)
    .update(signedPayload, "utf8")
    .digest("hex");
  const expectedBuf = Buffer.from(expectedHex, "utf8");

  return signatures.some((sig) => {
    const actualBuf = Buffer.from(sig, "utf8");
    return expectedBuf.length === actualBuf.length && timingSafeEqual(expectedBuf, actualBuf);
  });
}

/**
 * The learner's study day: their time zone and rollover hour, the same definition the planner uses.
 * Quotas used to reset at UTC midnight, which is mid-morning in India.
 */
export async function quotaDay(
  orm: DrizzleDb,
  userId: string,
  nowMs: number,
): Promise<{ key: string; resetsAtIso: string }> {
  const [user] = await orm
    .select({ timezone: users.timezone, rolloverHour: users.rolloverHour })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const zone = user?.timezone ?? "UTC";
  const rollover = user?.rolloverHour ?? 4;
  const key = getLocalDateKey(nowMs, zone, rollover);
  // First minute of the next study day, found by bisection so DST changes need no special case.
  let low = Math.floor(nowMs / 60_000);
  let high = low + 49 * 60;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (getLocalDateKey(mid * 60_000, zone, rollover) === key) low = mid;
    else high = mid;
  }
  return { key, resetsAtIso: new Date(high * 60_000).toISOString() };
}

export async function getUserEntitlement(
  orm: DrizzleDb,
  userId: string,
  nowMs = Date.now(),
): Promise<ResolvedEntitlement> {
  if (isLocalOwnerEliteBypassAllowed(process.env.NODE_ENV, process.env.LOCAL_OWNER_ELITE_BYPASS)) {
    const elitePlan = PLAN_CATALOG.elite;
    return {
      userId,
      tier: "elite",
      storedTier: "elite",
      status: "active",
      billingRail: "none",
      billingCycle: "yearly",
      currency: "INR",
      currentPeriodStart: nowMs,
      currentPeriodEnd: null,
      gracePeriodEndsAt: null,
      aiGenerationsUsed: 0,
      aiGenerationsLimit: elitePlan.directAiMonthlyLimit,
      choppedPromptsUsed: 0,
      choppedPromptsLimit: elitePlan.choppedPromptsMonthlyLimit,
      drillsToday: 0,
      remoteRunsToday: 0,
      remoteRunsLimit: elitePlan.remoteSandboxDailyLimit,
      localOwnerBypass: true,
      trialState: "none",
      trialStartedAt: null,
      trialEndsAt: null,
      trialConsumedAt: null,
      trialDaysRemaining: 0,
    };
  }

  const rows = await orm
    .select()
    .from(userEntitlements)
    .where(eq(userEntitlements.userId, userId))
    .limit(1);
  const row = rows[0];

  if (!row) {
    const starter = PLAN_CATALOG.starter;
    return {
      userId,
      tier: "starter",
      storedTier: "starter",
      status: "active",
      billingRail: "none",
      billingCycle: "none",
      currency: "INR",
      currentPeriodStart: null,
      currentPeriodEnd: null,
      gracePeriodEndsAt: null,
      aiGenerationsUsed: 0,
      aiGenerationsLimit: starter.directAiMonthlyLimit,
      choppedPromptsUsed: 0,
      choppedPromptsLimit: starter.choppedPromptsMonthlyLimit,
      drillsToday: 0,
      remoteRunsToday: 0,
      remoteRunsLimit: starter.remoteSandboxDailyLimit,
      localOwnerBypass: false,
      trialState: "none",
      trialStartedAt: null,
      trialEndsAt: null,
      trialConsumedAt: null,
      trialDaysRemaining: 0,
    };
  }

  const storedTier = (
    row.tier === "pro" || row.tier === "elite" ? row.tier : "starter"
  ) as PlanTier;
  const status = (
    row.status === "past_due" || row.status === "grace_period" || row.status === "canceled"
      ? row.status
      : "active"
  ) as EntitlementStatus;
  const effectiveTier = resolveEffectiveTier(
    storedTier,
    status,
    row.currentPeriodEnd ?? null,
    row.gracePeriodEndsAt ?? null,
    nowMs,
  );
  const plan = PLAN_CATALOG[effectiveTier];
  const currentYm = new Date(nowMs).toISOString().slice(0, 7);
  const todayKey = (await quotaDay(orm, userId, nowMs)).key;
  const sameMonth = row.quotaPeriodKey === currentYm;
  const sameDrillDay = (row.drillsResetDate ?? "") >= todayKey;
  const sameRemoteDay = (row.remoteRunsResetDate ?? "") >= todayKey;
  const trialConsumedAt = row.trialConsumedAt ?? null;
  const trialEndsAt = row.trialEndsAt ?? null;

  return {
    userId,
    tier: effectiveTier,
    storedTier,
    status,
    billingRail: (row.billingRail as BillingRail) ?? "none",
    billingCycle: (row.billingCycle as BillingCycle | "none") ?? "none",
    currency: row.currency === "USD" ? "USD" : "INR",
    currentPeriodStart: row.currentPeriodStart ?? null,
    currentPeriodEnd: row.currentPeriodEnd ?? null,
    gracePeriodEndsAt: row.gracePeriodEndsAt ?? null,
    aiGenerationsUsed: sameMonth ? row.aiGenerationsUsed : 0,
    aiGenerationsLimit: plan.directAiMonthlyLimit,
    choppedPromptsUsed: sameMonth ? row.choppedPromptsUsed : 0,
    choppedPromptsLimit: plan.choppedPromptsMonthlyLimit,
    drillsToday: sameDrillDay ? row.drillsToday : 0,
    remoteRunsToday: sameRemoteDay ? row.remoteRunsToday : 0,
    remoteRunsLimit: plan.remoteSandboxDailyLimit,
    localOwnerBypass: false,
    trialState: resolveTrialState(trialConsumedAt, trialEndsAt, nowMs),
    trialStartedAt: row.trialStartedAt ?? null,
    trialEndsAt,
    trialConsumedAt,
    trialDaysRemaining: trialDaysRemaining(trialEndsAt, nowMs),
  };
}

/**
 * Grants the 14-day Pro signup trial on the entitlement row.
 *
 * Idempotent and single-use: an account whose `trial_consumed_at` is already set is never
 * granted again, whatever the caller does, because the guard is a WHERE clause on the row
 * rather than a check in the request. The grant sets tier `pro` with a period covering exactly
 * the trial, so `resolveEffectiveTier` drops the account to Starter when the period passes —
 * no separate expiry job, and nothing outside this row is written.
 */
export async function grantSignupTrial(
  orm: DrizzleDb,
  params: { userId: string; nowMs?: number },
): Promise<{ granted: boolean; trialEndsAt: number | null }> {
  const nowMs = params.nowMs ?? Date.now();
  const window = computeTrialWindow(nowMs);
  const plan = PLAN_CATALOG[TRIAL_TIER];

  const [existing] = await orm
    .select()
    .from(userEntitlements)
    .where(eq(userEntitlements.userId, params.userId))
    .limit(1);

  if (existing && existing.trialConsumedAt !== null) {
    return { granted: false, trialEndsAt: existing.trialEndsAt ?? null };
  }

  const trialValues = {
    tier: TRIAL_TIER,
    status: "active" as const,
    billingRail: "none" as const,
    billingCycle: "none" as const,
    currency: "INR" as const,
    currentPeriodStart: window.startsAt,
    currentPeriodEnd: window.endsAt,
    gracePeriodEndsAt: null,
    aiGenerationsUsed: 0,
    aiGenerationsLimit: plan.directAiMonthlyLimit,
    choppedPromptsUsed: 0,
    remoteRunsToday: 0,
    remoteRunsResetDate: "",
    trialStartedAt: window.startsAt,
    trialEndsAt: window.endsAt,
    trialConsumedAt: nowMs,
    updatedAt: nowMs,
  };

  if (!existing) {
    try {
      await orm.insert(userEntitlements).values({ userId: params.userId, ...trialValues });
      return { granted: true, trialEndsAt: window.endsAt };
    } catch (err) {
      // Lost a race to another writer for this user; fall through to the guarded update.
      const code = (err as { code?: string; cause?: { code?: string } }).code;
      const causeCode = (err as { cause?: { code?: string } }).cause?.code;
      if (code !== "23505" && causeCode !== "23505") throw err;
    }
  }

  const updated = await orm
    .update(userEntitlements)
    .set(trialValues)
    .where(
      and(eq(userEntitlements.userId, params.userId), isNull(userEntitlements.trialConsumedAt)),
    )
    .returning();

  if (updated.length === 0) {
    const [current] = await orm
      .select({ trialEndsAt: userEntitlements.trialEndsAt })
      .from(userEntitlements)
      .where(eq(userEntitlements.userId, params.userId))
      .limit(1);
    return { granted: false, trialEndsAt: current?.trialEndsAt ?? null };
  }

  return { granted: true, trialEndsAt: window.endsAt };
}

export async function listUserInvoices(orm: DrizzleDb, userId: string) {
  try {
    return await orm
      .select()
      .from(billingInvoices)
      .where(eq(billingInvoices.userId, userId))
      .orderBy(desc(billingInvoices.issuedAt))
      .limit(24);
  } catch {
    return [];
  }
}

export async function getInvoiceByIdForUser(orm: DrizzleDb, invoiceId: string, userId: string) {
  try {
    const [row] = await orm
      .select()
      .from(billingInvoices)
      .where(eq(billingInvoices.invoiceId, invoiceId))
      .limit(1);
    if (!row || row.userId !== userId) return null;
    return row;
  } catch {
    return null;
  }
}

export async function findEntitlementByCustomerId(
  orm: DrizzleDb,
  providerCustomerId: string,
): Promise<typeof userEntitlements.$inferSelect | null> {
  if (!providerCustomerId) return null;
  const [row] = await orm
    .select()
    .from(userEntitlements)
    .where(eq(userEntitlements.providerCustomerId, providerCustomerId))
    .limit(1);
  return row ?? null;
}

export async function recordWebhookEventIfNew(
  orm: DrizzleDb,
  params: {
    eventId: string;
    provider: "razorpay" | "stripe";
    eventType: string;
    payloadSha256: string;
    userId?: string | null;
    nowMs?: number;
  },
): Promise<{ isNew: boolean }> {
  const nowMs = params.nowMs ?? Date.now();
  const inserted = await orm
    .insert(paymentWebhookEvents)
    .values({
      eventId: params.eventId,
      provider: params.provider,
      eventType: params.eventType,
      payloadSha256: params.payloadSha256,
      userId: params.userId ?? null,
      processedAt: nowMs,
    })
    .onConflictDoNothing({ target: paymentWebhookEvents.eventId })
    .returning();
  return { isNew: inserted.length > 0 };
}

/**
 * Atomically records a webhook event and executes the entitlement/invoice handler inside one
 * database transaction. If the handler throws, the webhook event insert is rolled back so
 * provider retries are NOT treated as duplicates.
 */
export async function processWebhookAtomically(
  orm: DrizzleDb,
  params: {
    eventId: string;
    provider: "razorpay" | "stripe";
    eventType: string;
    payloadSha256: string;
    userId?: string | null;
    nowMs?: number;
  },
  handler: (tx: DrizzleDb) => Promise<void>,
): Promise<{ isNew: boolean }> {
  const nowMs = params.nowMs ?? Date.now();
  return orm.transaction(async (tx) => {
    const txDb = tx as unknown as DrizzleDb;
    const inserted = await txDb
      .insert(paymentWebhookEvents)
      .values({
        eventId: params.eventId,
        provider: params.provider,
        eventType: params.eventType,
        payloadSha256: params.payloadSha256,
        userId: params.userId ?? null,
        processedAt: nowMs,
      })
      .onConflictDoNothing({ target: paymentWebhookEvents.eventId })
      .returning();

    if (inserted.length === 0) {
      return { isNew: false };
    }

    await handler(txDb);
    return { isNew: true };
  });
}

export async function activatePaidEntitlement(
  orm: DrizzleDb,
  params: {
    userId: string;
    tier: "pro" | "elite";
    billingRail: Exclude<BillingRail, "none">;
    billingCycle: BillingCycle;
    currency: CurrencyCode;
    amountMinor: number;
    provider: "razorpay" | "stripe";
    providerPaymentId: string;
    providerCustomerId?: string | null;
    providerSubscriptionId?: string | null;
    providerPeriodEndMs?: number | null;
    buyerGstin?: string | null;
    nowMs?: number;
  },
): Promise<void> {
  const nowMs = params.nowMs ?? Date.now();
  // A late webhook for a deleted account is acknowledged, not retried forever on a foreign key.
  const [owner] = await orm
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, params.userId))
    .limit(1);
  if (!owner) return;
  const [existing] = await orm
    .select()
    .from(userEntitlements)
    .where(eq(userEntitlements.userId, params.userId))
    .limit(1);

  // Separate subscription renewals (adopt provider period end) from prepaid passes (stack remaining days).
  const isPrepaidPass = params.billingCycle === "sprint_90d";
  const periodEnd = isPrepaidPass
    ? computePrepaidStackedPeriodEnd(existing?.currentPeriodEnd ?? null, nowMs, params.billingCycle)
    : (params.providerPeriodEndMs ??
      nowMs + getCycleDurationDays(params.billingCycle) * MS_PER_DAY_BILLING);

  const periodRolled =
    !existing || existing.currentPeriodEnd === null || periodEnd > existing.currentPeriodEnd;

  const plan = PLAN_CATALOG[params.tier];

  await orm
    .insert(userEntitlements)
    .values({
      userId: params.userId,
      tier: params.tier,
      status: "active",
      billingRail: params.billingRail,
      billingCycle: params.billingCycle,
      currency: params.currency,
      providerCustomerId: params.providerCustomerId ?? null,
      providerSubscriptionId: params.providerSubscriptionId ?? null,
      currentPeriodStart: nowMs,
      currentPeriodEnd: periodEnd,
      gracePeriodEndsAt: null,
      aiGenerationsUsed: 0,
      aiGenerationsLimit: plan.directAiMonthlyLimit,
      choppedPromptsUsed: 0,
      remoteRunsToday: 0,
      remoteRunsResetDate: "",
      updatedAt: nowMs,
    })
    .onConflictDoUpdate({
      target: userEntitlements.userId,
      set: {
        tier: params.tier,
        status: "active",
        billingRail: params.billingRail,
        billingCycle: params.billingCycle,
        currency: params.currency,
        providerCustomerId: params.providerCustomerId ?? existing?.providerCustomerId ?? null,
        providerSubscriptionId:
          params.providerSubscriptionId ?? existing?.providerSubscriptionId ?? null,
        currentPeriodStart: periodRolled ? nowMs : (existing?.currentPeriodStart ?? nowMs),
        currentPeriodEnd: periodEnd,
        gracePeriodEndsAt: null,
        // Reset monthly AI usage only when the billing period actually rolls forward
        ...(periodRolled ? { aiGenerationsUsed: 0 } : {}),
        aiGenerationsLimit: plan.directAiMonthlyLimit,
        updatedAt: nowMs,
      },
    });

  const hasSellerGstin = Boolean(process.env.CADENCE_SELLER_GSTIN?.trim());
  const gst = hasSellerGstin
    ? computeGstBreakdown(params.amountMinor, params.currency)
    : {
        subtotalMinor: Math.max(0, Math.round(params.amountMinor)),
        gstMinor: 0,
        totalMinor: Math.max(0, Math.round(params.amountMinor)),
        gstRatePct: 0,
        sacCode: "999293",
      };
  const invoiceId = `INV-${params.provider.toUpperCase().slice(0, 3)}-${params.providerPaymentId
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(-16)
    .toUpperCase()}`;

  await orm
    .insert(billingInvoices)
    .values({
      invoiceId,
      userId: params.userId,
      provider: params.provider,
      providerPaymentId: params.providerPaymentId,
      tier: params.tier,
      billingCycle: params.billingCycle,
      currency: params.currency,
      subtotalMinor: gst.subtotalMinor,
      gstMinor: gst.gstMinor,
      totalMinor: gst.totalMinor,
      sacCode: gst.sacCode,
      buyerGstin: params.buyerGstin ?? null,
      status: "paid",
      issuedAt: nowMs,
    })
    .onConflictDoNothing();
}

export async function markEntitlementRefunded(
  orm: DrizzleDb,
  userId: string,
  nowMs = Date.now(),
): Promise<void> {
  await orm
    .update(userEntitlements)
    .set({
      status: "refunded",
      currentPeriodEnd: nowMs,
      gracePeriodEndsAt: null,
      updatedAt: nowMs,
    })
    .where(eq(userEntitlements.userId, userId));
}

export async function markEntitlementGracePeriod(
  orm: DrizzleDb,
  userId: string,
  nowMs = Date.now(),
): Promise<void> {
  await orm
    .update(userEntitlements)
    .set({
      status: "grace_period",
      gracePeriodEndsAt: nowMs + GRACE_PERIOD_MS,
      updatedAt: nowMs,
    })
    .where(eq(userEntitlements.userId, userId));
}

export async function markEntitlementCanceled(
  orm: DrizzleDb,
  userId: string,
  nowMs = Date.now(),
): Promise<void> {
  await orm
    .update(userEntitlements)
    .set({
      status: "canceled",
      updatedAt: nowMs,
    })
    .where(eq(userEntitlements.userId, userId));
}

/**
 * BUG-07 & BUG-08: Atomic compare-and-swap monthly quota reservation with UTC YYYY-MM rollover.
 */
export async function tryConsumeAiQuota(
  orm: DrizzleDb,
  userId: string,
  kind: "direct" | "chopped",
  limit: number,
  nowMs = Date.now(),
): Promise<{ allowed: boolean; usedAfter: number }> {
  if (limit <= 0) return { allowed: false, usedAfter: 0 };
  const ym = new Date(nowMs).toISOString().slice(0, 7);
  try {
    await orm
      .insert(userEntitlements)
      .values({
        userId,
        tier: "starter",
        status: "active",
        billingRail: "none",
        billingCycle: "none",
        currency: "INR",
        aiGenerationsUsed: 0,
        aiGenerationsLimit: 0,
        choppedPromptsUsed: 0,
        quotaPeriodKey: ym,
        drillsToday: 0,
        drillsResetDate: "",
        remoteRunsToday: 0,
        remoteRunsResetDate: "",
        updatedAt: nowMs,
      })
      .onConflictDoNothing({ target: userEntitlements.userId });

    const col =
      kind === "direct" ? userEntitlements.aiGenerationsUsed : userEntitlements.choppedPromptsUsed;
    const rows = await orm
      .update(userEntitlements)
      .set({
        quotaPeriodKey: ym,
        aiGenerationsUsed:
          kind === "direct"
            ? sql`CASE WHEN ${userEntitlements.quotaPeriodKey} <> ${ym} THEN 1 ELSE ${userEntitlements.aiGenerationsUsed} + 1 END`
            : sql`CASE WHEN ${userEntitlements.quotaPeriodKey} <> ${ym} THEN 0 ELSE ${userEntitlements.aiGenerationsUsed} END`,
        choppedPromptsUsed:
          kind === "chopped"
            ? sql`CASE WHEN ${userEntitlements.quotaPeriodKey} <> ${ym} THEN 1 ELSE ${userEntitlements.choppedPromptsUsed} + 1 END`
            : sql`CASE WHEN ${userEntitlements.quotaPeriodKey} <> ${ym} THEN 0 ELSE ${userEntitlements.choppedPromptsUsed} END`,
        updatedAt: nowMs,
      })
      .where(
        sql`${userEntitlements.userId} = ${userId} AND (${userEntitlements.quotaPeriodKey} <> ${ym} OR ${col} < ${limit})`,
      )
      .returning();

    if (rows.length === 0) return { allowed: false, usedAfter: limit };
    const updated = rows[0]!;
    return {
      allowed: true,
      usedAfter: kind === "direct" ? updated.aiGenerationsUsed : updated.choppedPromptsUsed,
    };
  } catch {
    // Fail-CLOSED on DB errors so transient outages cannot grant unlimited paid quota
    return { allowed: false, usedAfter: limit };
  }
}

export async function refundAiQuota(
  orm: DrizzleDb,
  userId: string,
  kind: "direct" | "chopped",
  nowMs = Date.now(),
): Promise<void> {
  try {
    if (kind === "direct") {
      await orm
        .update(userEntitlements)
        .set({
          aiGenerationsUsed: sql`GREATEST(0, ${userEntitlements.aiGenerationsUsed} - 1)`,
          updatedAt: nowMs,
        })
        .where(eq(userEntitlements.userId, userId));
    } else {
      await orm
        .update(userEntitlements)
        .set({
          choppedPromptsUsed: sql`GREATEST(0, ${userEntitlements.choppedPromptsUsed} - 1)`,
          updatedAt: nowMs,
        })
        .where(eq(userEntitlements.userId, userId));
    }
  } catch {
    // Non-blocking
  }
}

/**
 * BUG-09: Atomic daily drill counter for Starter (3/day UTC).
 */
export async function tryConsumeDailyDrill(
  orm: DrizzleDb,
  userId: string,
  limit: number,
  nowMs = Date.now(),
  options: { existingRowKnown?: boolean } = {},
): Promise<{ allowed: boolean; usedAfter: number; resetsAtIso: string }> {
  const { key: todayKey, resetsAtIso } = await quotaDay(orm, userId, nowMs);

  try {
    if (!options.existingRowKnown) {
      await orm
        .insert(userEntitlements)
        .values({
          userId,
          tier: "starter",
          status: "active",
          billingRail: "none",
          billingCycle: "none",
          currency: "INR",
          aiGenerationsUsed: 0,
          aiGenerationsLimit: 0,
          choppedPromptsUsed: 0,
          quotaPeriodKey: todayKey.slice(0, 7),
          drillsToday: 0,
          drillsResetDate: todayKey,
          remoteRunsToday: 0,
          remoteRunsResetDate: "",
          updatedAt: nowMs,
        })
        .onConflictDoNothing({ target: userEntitlements.userId });
    }

    const rows = await orm
      .update(userEntitlements)
      .set({
        drillsResetDate: todayKey,
        drillsToday: sql`CASE WHEN ${userEntitlements.drillsResetDate} < ${todayKey} THEN 1 ELSE ${userEntitlements.drillsToday} + 1 END`,
        updatedAt: nowMs,
      })
      .where(
        sql`${userEntitlements.userId} = ${userId} AND (${userEntitlements.drillsResetDate} < ${todayKey} OR ${userEntitlements.drillsToday} < ${limit})`,
      )
      .returning();

    if (rows.length === 0) return { allowed: false, usedAfter: limit, resetsAtIso };
    return { allowed: true, usedAfter: rows[0]!.drillsToday, resetsAtIso };
  } catch {
    // Fail-CLOSED on DB errors
    return { allowed: false, usedAfter: limit, resetsAtIso };
  }
}

/**
 * BUG-14: Atomic daily remote sandbox execution counter (Pro 50/day, Elite 250/day UTC).
 */
export async function tryConsumeRemoteRun(
  orm: DrizzleDb,
  userId: string,
  limit: number,
  nowMs = Date.now(),
): Promise<{ allowed: boolean; usedAfter: number }> {
  if (limit <= 0) return { allowed: false, usedAfter: 0 };
  const { key: todayKey } = await quotaDay(orm, userId, nowMs);
  try {
    await orm
      .insert(userEntitlements)
      .values({
        userId,
        tier: "starter",
        status: "active",
        billingRail: "none",
        billingCycle: "none",
        currency: "INR",
        aiGenerationsUsed: 0,
        aiGenerationsLimit: 0,
        choppedPromptsUsed: 0,
        quotaPeriodKey: todayKey.slice(0, 7),
        drillsToday: 0,
        drillsResetDate: "",
        remoteRunsToday: 0,
        remoteRunsResetDate: todayKey,
        updatedAt: nowMs,
      })
      .onConflictDoNothing({ target: userEntitlements.userId });

    const rows = await orm
      .update(userEntitlements)
      .set({
        remoteRunsResetDate: todayKey,
        remoteRunsToday: sql`CASE WHEN ${userEntitlements.remoteRunsResetDate} < ${todayKey} THEN 1 ELSE ${userEntitlements.remoteRunsToday} + 1 END`,
        updatedAt: nowMs,
      })
      .where(
        sql`${userEntitlements.userId} = ${userId} AND (${userEntitlements.remoteRunsResetDate} < ${todayKey} OR ${userEntitlements.remoteRunsToday} < ${limit})`,
      )
      .returning();

    if (rows.length === 0) return { allowed: false, usedAfter: limit };
    return { allowed: true, usedAfter: rows[0]!.remoteRunsToday };
  } catch {
    // Fail-CLOSED on DB errors
    return { allowed: false, usedAfter: limit };
  }
}

export async function incrementAiUsage(
  orm: DrizzleDb,
  userId: string,
  kind: "direct" | "chopped",
  nowMs = Date.now(),
): Promise<void> {
  try {
    if (kind === "direct") {
      await orm
        .update(userEntitlements)
        .set({
          aiGenerationsUsed: sql`${userEntitlements.aiGenerationsUsed} + 1`,
          updatedAt: nowMs,
        })
        .where(eq(userEntitlements.userId, userId));
    } else {
      await orm
        .insert(userEntitlements)
        .values({
          userId,
          tier: "starter",
          status: "active",
          billingRail: "none",
          billingCycle: "none",
          currency: "INR",
          aiGenerationsUsed: 0,
          aiGenerationsLimit: 0,
          choppedPromptsUsed: 1,
          remoteRunsToday: 0,
          remoteRunsResetDate: "",
          updatedAt: nowMs,
        })
        .onConflictDoUpdate({
          target: userEntitlements.userId,
          set: {
            choppedPromptsUsed: sql`${userEntitlements.choppedPromptsUsed} + 1`,
            updatedAt: nowMs,
          },
        });
    }
  } catch {
    // Non-blocking if 0005 migration hasn't run on an older DB
  }
}

export async function refundRemoteRun(
  orm: DrizzleDb,
  userId: string,
  nowMs = Date.now(),
): Promise<void> {
  const { key: todayKey } = await quotaDay(orm, userId, nowMs);
  try {
    await orm
      .update(userEntitlements)
      .set({
        remoteRunsToday: sql`CASE WHEN ${userEntitlements.remoteRunsResetDate} >= ${todayKey} THEN GREATEST(0, ${userEntitlements.remoteRunsToday} - 1) ELSE ${userEntitlements.remoteRunsToday} END`,
        updatedAt: nowMs,
      })
      .where(eq(userEntitlements.userId, userId));
  } catch {
    // Non-blocking best-effort refund
  }
}

export async function hasInvoiceForPayment(
  orm: DrizzleDb,
  provider: "razorpay" | "stripe",
  providerPaymentId: string,
): Promise<boolean> {
  const rows = await orm
    .select({ invoiceId: billingInvoices.invoiceId })
    .from(billingInvoices)
    .where(
      sql`${billingInvoices.provider} = ${provider} AND ${billingInvoices.providerPaymentId} = ${providerPaymentId}`,
    )
    .limit(1);
  return rows.length > 0;
}

export async function markInvoiceRefunded(
  orm: DrizzleDb,
  provider: "razorpay" | "stripe",
  providerPaymentId: string,
): Promise<void> {
  await orm
    .update(billingInvoices)
    .set({ status: "refunded" })
    .where(
      sql`${billingInvoices.provider} = ${provider} AND ${billingInvoices.providerPaymentId} = ${providerPaymentId}`,
    );
}

export async function findInvoiceUserByPaymentId(
  orm: DrizzleDb,
  provider: "razorpay" | "stripe",
  providerPaymentId: string,
): Promise<string | null> {
  if (!providerPaymentId) return null;
  const rows = await orm
    .select({ userId: billingInvoices.userId })
    .from(billingInvoices)
    .where(
      sql`${billingInvoices.provider} = ${provider} AND ${billingInvoices.providerPaymentId} = ${providerPaymentId}`,
    )
    .limit(1);
  return rows[0]?.userId ?? null;
}

export async function refundDailyDrill(
  orm: DrizzleDb,
  userId: string,
  nowMs = Date.now(),
): Promise<void> {
  const { key: todayKey } = await quotaDay(orm, userId, nowMs);
  try {
    await orm
      .update(userEntitlements)
      .set({
        drillsToday: sql`CASE WHEN ${userEntitlements.drillsResetDate} >= ${todayKey} THEN GREATEST(0, ${userEntitlements.drillsToday} - 1) ELSE ${userEntitlements.drillsToday} END`,
        updatedAt: nowMs,
      })
      .where(eq(userEntitlements.userId, userId));
  } catch {
    // Best-effort refund
  }
}
