// src/lib/ux/pricingDisplay.ts — Single source of truth for rendered prices across every surface.
import {
  formatMinorCurrency,
  getPlanPriceMinor,
  PLAN_CATALOG,
  type BillingCycle,
  type CurrencyCode,
  type PlanTier,
} from "@/domain/engine/entitlements";

export interface DisplayPrice {
  readonly tier: PlanTier;
  readonly currency: CurrencyCode;
  readonly cycle: BillingCycle;
  readonly amountMinor: number;
  readonly formatted: string;
  readonly cycleSuffix: string;
  readonly fullLabel: string;
}

export function getCycleSuffix(cycle: BillingCycle, amountMinor: number): string {
  if (amountMinor <= 0) return "/ forever free";
  switch (cycle) {
    case "monthly":
      return "/ month";
    case "sprint_90d":
      return "/ 90-day pass";
    case "yearly":
      return "/ year";
  }
}

export function getDisplayPrice(
  tier: PlanTier,
  currency: CurrencyCode,
  cycle: BillingCycle,
): DisplayPrice {
  const amountMinor = getPlanPriceMinor(tier, currency, cycle);
  const formatted = formatMinorCurrency(amountMinor, currency);
  const cycleSuffix = getCycleSuffix(cycle, amountMinor);
  return {
    tier,
    currency,
    cycle,
    amountMinor,
    formatted,
    cycleSuffix,
    fullLabel: `${formatted} ${cycleSuffix}`,
  };
}

export function formatTierDualSummary(
  tier: Exclude<PlanTier, "starter">,
  currency: CurrencyCode,
): string {
  const mo = getDisplayPrice(tier, currency, "monthly").formatted;
  const s90 = getDisplayPrice(tier, currency, "sprint_90d").formatted;
  return currency === "INR" ? `${mo}/mo · ${s90} / 90d UPI` : `${mo}/mo · ${s90} / 90d`;
}

export { PLAN_CATALOG };
