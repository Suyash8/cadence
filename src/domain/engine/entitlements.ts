// src/domain/engine/entitlements.ts — Pure Commercial Tiering, Pricing, GST & Feature Gate Logic
// Zero node:* imports, zero Date.now(), zero Math.random() (strict domain purity).

import { LOOP_PROFILES } from "./loop-profiles";
import { SKILL_COUNT } from "../../lib/copy/skill-count";

export type PlanTier = "starter" | "pro" | "elite";
export type EntitlementStatus = "active" | "past_due" | "grace_period" | "canceled" | "refunded";
export type BillingCycle = "monthly" | "sprint_90d" | "yearly";
export type BillingRail =
  "none" | "razorpay_upi_autopay" | "razorpay_upi_prepaid" | "stripe_global";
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
    dailyDrillsCap: null,
    directAiMonthlyLimit: 40,
    choppedPromptsMonthlyLimit: 40,
    browserWasmDailyLimit: null,
    remoteSandboxDailyLimit: 50,
    highlights: [
      "Tiers 0 to 4: 107 skills · no daily drill cap",
      "Full scheduler · FSRS-6, SSP-MMC, DAS3H, FIRe",
      "40 generated drills a month, including mistake autopsies",
      "Unlimited browser runs + 50 server runs a day",
      "Pass odds from 1,000 simulated loops",
    ],
  },
  elite: {
    tier: "elite",
    name: "Elite",
    tagline: `All ${SKILL_COUNT} skills, company sprints, and a transcript`,
    pricesMinor: {
      INR: { monthly: 119_900, sprint_90d: 299_900, yearly: 999_900 },
      USD: { monthly: 3_900, sprint_90d: 9_900, yearly: 29_900 },
    },
    maxDagTier: 5,
    dailyDrillsCap: null,
    directAiMonthlyLimit: 150,
    choppedPromptsMonthlyLimit: 150,
    browserWasmDailyLimit: null,
    remoteSandboxDailyLimit: 250,
    highlights: [
      `All ${SKILL_COUNT} skills, tiers 0 to 5`,
      "150 generated drills a month, including company sprints",
      "Custom skills + 250 server runs a day",
      `All ${LOOP_PROFILES.length} loop templates + the three biggest levers`,
      "Verifiable transcript PDF",
    ],
  },
};

export const MS_PER_DAY_BILLING = 86_400_000;
export const GRACE_PERIOD_MS = 72 * 3_600_000; // 72 hours for UPI AutoPay retry

/**
 * Signup trial: 14 days of Pro, no card, degrading to Starter when it ends.
 *
 * 14 days and Pro, not 7 days and Elite, because 14 days is the length of a sprint — a trial
 * user can watch one sprint finish — and the trial should be the plan they are meant to buy.
 * Elite's differentiators only become visible after someone has worked through the lower
 * tiers, so they would be invisible inside two weeks.
 */
export const TRIAL_DURATION_DAYS = 14;
export const TRIAL_TIER: PlanTier = "pro";

export interface TrialWindow {
  readonly startsAt: number;
  readonly endsAt: number;
}

/** The exact window a trial granted at `nowMs` covers. Pure: no clock reads. */
export function computeTrialWindow(nowMs: number): TrialWindow {
  const startsAt = Math.floor(nowMs);
  return { startsAt, endsAt: startsAt + TRIAL_DURATION_DAYS * MS_PER_DAY_BILLING };
}

export type TrialState = "none" | "active" | "expired";

/**
 * Trial state from the entitlement row. Agrees exactly with `resolveEffectiveTier`: a trial is
 * still active at the instant it ends and lapses at the first millisecond after it.
 */
export function resolveTrialState(
  trialConsumedAtMs: number | null,
  trialEndsAtMs: number | null,
  nowMs: number,
): TrialState {
  if (trialConsumedAtMs === null || trialEndsAtMs === null) return "none";
  return trialEndsAtMs >= nowMs ? "active" : "expired";
}

/** Whole days left in the trial, rounded up, never negative. */
export function trialDaysRemaining(trialEndsAtMs: number | null, nowMs: number): number {
  if (trialEndsAtMs === null) return 0;
  const remainingMs = trialEndsAtMs - nowMs;
  if (remainingMs <= 0) return 0;
  return Math.ceil(remainingMs / MS_PER_DAY_BILLING);
}

/**
 * The signup-trial feature flag. Off by default: the payment rail is not live yet, and a trial
 * that ends with no way to pay is a dead end. Enabling it is a config change, not a build.
 */
export function isSignupTrialEnabled(rawFlag: string | undefined): boolean {
  return (rawFlag ?? "").trim().toLowerCase() === "true";
}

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

/** Number of tier-1 nodes a Starter plan may preview. */
export const STARTER_PREVIEW_NODE_COUNT = 10;

/**
 * The DAG nodes a plan tier may be scheduled. One rule, used by the diagnostic's first plan and by
 * every later day, so a plan never offers a node the learner cannot open.
 */
export interface NodeAccess {
  tier: number;
  locked: boolean;
  requiredTier: ReturnType<typeof requiredTierForNodeTier> | null;
}

/**
 * Which skills a plan tier opens. The one definition used by the catalog, the judge, the attempt
 * log and the planner. A node without an explicit tier takes its prerequisite depth.
 */
export function resolveNodeAccess(
  nodes: ReadonlyArray<{
    id: string;
    tier?: number | undefined;
    prerequisites?: readonly string[];
  }>,
  planTier: PlanTier,
): Map<string, NodeAccess> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const memo = new Map<string, number>();
  const depth = (id: string, seen: Set<string>): number => {
    const known = memo.get(id);
    if (known !== undefined) return known;
    if (seen.has(id)) return 0;
    seen.add(id);
    const prerequisites = byId.get(id)?.prerequisites ?? [];
    const d =
      prerequisites.length === 0
        ? 0
        : Math.min(5, 1 + Math.max(...prerequisites.map((p) => depth(p, seen))));
    memo.set(id, d);
    return d;
  };

  const access = new Map<string, NodeAccess>();
  let tier1PreviewCount = 0;
  for (const node of nodes) {
    const tier = typeof node.tier === "number" ? node.tier : depth(node.id, new Set());
    const isPreview = tier === 1 && tier1PreviewCount < STARTER_PREVIEW_NODE_COUNT;
    if (tier === 1) tier1PreviewCount += 1;
    const allowed = canAccessNodeTier(planTier, tier, isPreview);
    access.set(node.id, {
      tier,
      locked: !allowed,
      requiredTier: allowed ? null : requiredTierForNodeTier(tier, isPreview),
    });
  }
  return access;
}

export function allowedSubskillsForTier(
  dag: {
    nodes: ReadonlyArray<{
      id: string;
      tier?: number | undefined;
      prerequisites?: readonly string[];
    }>;
  },
  planTier: PlanTier,
): Set<string> {
  const allowed = new Set<string>();
  for (const [id, access] of resolveNodeAccess(dag.nodes, planTier)) {
    if (!access.locked) allowed.add(id);
  }
  return allowed;
}

export function requiredTierForNodeTier(
  nodeTier: number,
  isStarterPreviewNode = false,
): "pro" | "elite" | null {
  if (nodeTier <= 0 || (nodeTier === 1 && isStarterPreviewNode)) return null;
  if (nodeTier <= 4) return "pro";
  return "elite";
}
