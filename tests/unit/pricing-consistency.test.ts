import { describe, expect, it } from "vitest";
import {
  formatMinorCurrency,
  getPlanPriceMinor,
  type BillingCycle,
  type CurrencyCode,
  type PlanTier,
} from "@/domain/engine/entitlements";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";
import { formatTierDualSummary, getDisplayPrice } from "@/lib/ux/pricingDisplay";

describe("P1-4: Single source of truth for pricing across all surfaces", () => {
  const tiers: PlanTier[] = ["starter", "pro", "elite"];
  const currencies: CurrencyCode[] = ["INR", "USD"];
  const cycles: BillingCycle[] = ["monthly", "sprint_90d", "yearly"];

  it("produces identical formatted prices for landing, /pricing, and UpgradeModal from PLAN_CATALOG", () => {
    for (const tier of tiers) {
      for (const currency of currencies) {
        for (const cycle of cycles) {
          const display = getDisplayPrice(tier, currency, cycle);
          const expectedMinor = getPlanPriceMinor(tier, currency, cycle);
          const expectedFormatted = formatMinorCurrency(expectedMinor, currency);
          expect(display.amountMinor).toBe(expectedMinor);
          expect(display.formatted).toBe(expectedFormatted);
          if (expectedMinor > 0) {
            expect(display.formatted.startsWith(currency === "INR" ? "₹" : "$")).toBe(true);
          }
        }
      }
    }

    // Verify dictionary Pro price matches canonical monthly prices in both currencies
    const proUsdMo = getDisplayPrice("pro", "USD", "monthly").formatted;
    const proInrMo = getDisplayPrice("pro", "INR", "monthly").formatted;
    expect(WORKSPACE_COPY["pricing.pro.price"]).toContain(proUsdMo);
    expect(WORKSPACE_COPY["pricing.pro.price"]).toContain(proInrMo);

    // Verify UpgradeModal helper matches canonical monthly & 90-day prices
    expect(formatTierDualSummary("pro", "INR")).toBe("₹599/mo · ₹1,499 / 90d UPI");
    expect(formatTierDualSummary("elite", "USD")).toBe("$39/mo · $99 / 90d");
  });
});
