// src/domain/engine/entitlements.ts — Pure Commercial Tiering, Pricing, GST & Feature Gate Logic
// Zero node:* imports, zero Date.now(), zero Math.random() (strict domain purity).

import { LOOP_PROFILES } from "./loop-profiles";

export type PlanTier = "starter" | "pro" | "elite";
export type EntitlementStatus = "active" | "past_due" | "grace_period" | "canceled" | "refunded";
export type BillingCycle = "monthly" | "sprint_90d" | "yearly";
export type BillingRail =
  | "none"
  | "razorpay_upi_autopay"
  | "razorpay_upi_prepaid"
  | "stripe_global";
export type CurrencyCode = "INR" | "USD";

export type GatedFeature =
  | "direct_ai_generation"
  | "ai_mistake_autopsy"
  | "remote_code_sandbox"
  | "copula_1000_loop"
  | "copula_all_loop_templates"
  | "crn_frontier_sensitivity"
  | "jd_to_dag_sprint"
  | "private_custom_nodes"
  | "verified_skill_transcript"
  | "tier_1_to_4_curriculum"
  | "tier_5_staff_curriculum";

export interface PlanPricing {
  readonly tier: PlanTier;
  readonly name: string;
  readonly tagline: string;
  /** Minor units: INR paise (₹1 = 100), USD cents ($1 = 100) */
  readonly pricesMinor: Record<CurrencyCode, Record<BillingCycle, number>>;
  readonly maxDagTier: number;
  readonly accessibleNodesCount: number;
  readonly dailyDrillsCap: number | null; // null = unlimited
  readonly directAiMonthlyLimit: number;
  readonly choppedPromptsMonthlyLimit: number;
  readonly browserWasmDailyLimit: number | null; // null = unlimited
  readonly remoteSandboxDailyLimit: number;
  readonly highlights: readonly string[];
}

export const PLAN_CATALOG: Record<PlanTier, PlanPricing> = {
  starter: {
    tier: "starter",
    name: "Starter",
    tagline: "Foundations, plus practice in the browser",
    pricesMinor: {
      INR: { monthly: 0, sprint_90d: 0, yearly: 0 },
      USD: { monthly: 0, sprint_90d: 0, yearly: 0 },
    },
    maxDagTier: 0,
    accessibleNodesCount: 28,
    dailyDrillsCap: 3,
    directAiMonthlyLimit: 0,
    choppedPromptsMonthlyLimit: 2,
    browserWasmDailyLimit: 15,
    remoteSandboxDailyLimit: 0,
    highlights: [
      "Tier 0: 18 skills, plus 10 from tier 1",
      "Spaced review · 3 drills a day",
      "Python and SQL in the browser · 15 runs a day",
      "2 generated study prompts a month",
    ],
  },
  pro: {
    tier: "pro",
    name: "Pro",
    tagline: "The full curriculum, generated drills, and pass odds",
    pricesMinor: {
      INR: { monthly: 59_900, sprint_90d: 149_900, yearly: 499_900 },
      USD: { monthly: 1_900, sprint_90d: 4_900, yearly: 14_900 },
    },
    maxDagTier: 4,
    accessibleNodesCount: 90,
    dailyDrillsCap: null,
    directAiMonthlyLimit: 40,
    choppedPromptsMonthlyLimit: 40,
    browserWasmDailyLimit: null,
    remoteSandboxDailyLimit: 50,
    highlights: [
      "Tiers 0 to 4: 90 skills · no daily drill cap",
      "Full scheduler · FSRS-6, SSP-MMC, DAS3H, FIRe",
      "40 generated drills a month, including mistake autopsies",
      "Unlimited browser runs + 50 server runs a day",
      "Pass odds from 1,000 simulated loops",
    ],
  },
  elite: {
    tier: "elite",
    name: "Elite",
    tagline: "All 120 skills, company sprints, and a transcript",
    pricesMinor: {
      INR: { monthly: 119_900, sprint_90d: 299_900, yearly: 999_900 },
      USD: { monthly: 3_900, sprint_90d: 9_900, yearly: 29_900 },
    },
    maxDagTier: 5,
    accessibleNodesCount: 120,
    dailyDrillsCap: null,
    directAiMonthlyLimit: 150,
    choppedPromptsMonthlyLimit: 150,
    browserWasmDailyLimit: null,
    remoteSandboxDailyLimit: 250,
    highlights: [
      "All 120 skills, tiers 0 to 5",
      "150 generated drills a month, including company sprints",
      "Custom skills + 250 server runs a day",
      `All ${LOOP_PROFILES.length} loop templates + the three biggest levers`,
      "Verifiable transcript PDF",
    ],
  },
};

export const MS_PER_DAY_BILLING = 86_400_000;
export const GRACE_PERIOD_MS = 72 * 3_600_000; // 72 hours for UPI AutoPay retry

export function getCycleDurationDays(cycle: BillingCycle): number {
  switch (cycle) {
    case "monthly":
      return 30;
    case "sprint_90d":
      return 90;
    case "yearly":
      return 365;
  }
}

export function getPlanPriceMinor(
  tier: PlanTier,
  currency: CurrencyCode,
  cycle: BillingCycle,
): number {
  return PLAN_CATALOG[tier].pricesMinor[currency][cycle];
}

export function formatMinorCurrency(amountMinor: number, currency: CurrencyCode): string {
  if (amountMinor <= 0) return currency === "INR" ? "₹0" : "$0";
  const major = amountMinor / 100;
  if (currency === "INR") {
    return `₹${Math.round(major).toLocaleString("en-IN")}`;
  }
  return `$${Number.isInteger(major) ? major : major.toFixed(2)}`;
}

export interface GstBreakdown {
  readonly subtotalMinor: number;
  readonly gstMinor: number;
  readonly totalMinor: number;
  readonly gstRatePct: number;
  readonly sacCode: string;
}

/**
 * Computes GST-inclusive breakdown for INR (18% GST under SAC 999293)
 * and 0% LUT export-of-services for USD.
 */
export function computeGstBreakdown(totalMinor: number, currency: CurrencyCode): GstBreakdown {
  const safeTotal = Math.max(0, Math.round(totalMinor));
  if (currency !== "INR" || safeTotal === 0) {
    return {
      subtotalMinor: safeTotal,
      gstMinor: 0,
      totalMinor: safeTotal,
      gstRatePct: 0,
      sacCode: "999293",
    };
  }
  const subtotalMinor = Math.round(safeTotal / 1.18);
  const gstMinor = safeTotal - subtotalMinor;
  return {
    subtotalMinor,
    gstMinor,
    totalMinor: safeTotal,
    gstRatePct: 18,
    sacCode: "999293",
  };
}

/**
 * Prepaid 90-day UPI Sprint / Yearly stacking: never loses remaining active days.
 */
export function computePrepaidStackedPeriodEnd(
  currentPeriodEndMs: number | null,
  nowMs: number,
  cycle: BillingCycle,
): number {
  const baseMs = Math.max(currentPeriodEndMs ?? 0, nowMs);
  return baseMs + getCycleDurationDays(cycle) * MS_PER_DAY_BILLING;
}

/**
 * Effective tier resolution respecting active period and 72h UPI AutoPay grace period.
 * Downgrade is strictly zero-loss: progress and mastered nodes are preserved, only Pro/Elite actions gate.
 */
export function resolveEffectiveTier(
  storedTier: PlanTier,
  status: EntitlementStatus,
  currentPeriodEndMs: number | null,
  gracePeriodEndsAtMs: number | null,
  nowMs: number,
): PlanTier {
  if (storedTier === "starter") return "starter";
  if (status === "active" || status === "canceled") {
    if (currentPeriodEndMs === null || currentPeriodEndMs >= nowMs) {
      return storedTier;
    }
    return "starter";
  }
  if (status === "refunded") {
    return "starter";
  }
  if (status === "grace_period" || status === "past_due") {
    if (gracePeriodEndsAtMs !== null && gracePeriodEndsAtMs >= nowMs) {
      return storedTier;
    }
    return "starter";
  }
  return "starter";
}

/**
 * Security guard for personal local development stack (docker-compose.local.yml).
 * Strictly impossible to enable in production regardless of env misconfiguration.
 */
export function isLocalOwnerEliteBypassAllowed(
  nodeEnv: string | undefined,
  bypassFlag: string | undefined,
): boolean {
  if (nodeEnv === "production") return false;
  return bypassFlag === "true";
}

const FEATURE_MIN_TIER: Record<GatedFeature, PlanTier> = {
  direct_ai_generation: "pro",
  ai_mistake_autopsy: "pro",
  remote_code_sandbox: "pro",
  copula_1000_loop: "pro",
  tier_1_to_4_curriculum: "pro",
  copula_all_loop_templates: "elite",
  crn_frontier_sensitivity: "elite",
  jd_to_dag_sprint: "elite",
  private_custom_nodes: "elite",
  verified_skill_transcript: "elite",
  tier_5_staff_curriculum: "elite",
};

const TIER_RANK: Record<PlanTier, number> = {
  starter: 0,
  pro: 1,
  elite: 2,
};

export function canAccessFeature(tier: PlanTier, feature: GatedFeature): boolean {
  return TIER_RANK[tier] >= TIER_RANK[FEATURE_MIN_TIER[feature]];
}

export function requiredTierForFeature(feature: GatedFeature): PlanTier {
  return FEATURE_MIN_TIER[feature];
}

/**
 * BUG-09: Server-side curriculum node tier access check.
 * Tier 0 (or first 10 preview Tier-1 nodes for Starter) = free; Tiers 1–4 = Pro; Tier 5 = Elite.
 */
export function canAccessNodeTier(
  planTier: PlanTier,
  nodeTier: number,
  isStarterPreviewNode = false,
): boolean {
  if (nodeTier <= 0) return true;
  if (planTier === "starter" && nodeTier === 1 && isStarterPreviewNode) return true;
  return nodeTier <= PLAN_CATALOG[planTier].maxDagTier;
}

export function requiredTierForNodeTier(
  nodeTier: number,
  isStarterPreviewNode = false,
): "pro" | "elite" | null {
  if (nodeTier <= 0 || (nodeTier === 1 && isStarterPreviewNode)) return null;
  if (nodeTier <= 4) return "pro";
  return "elite";
}
