"use client";

import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { SegmentedTabs } from "@/components/ui/Tabs";
import {
  type BillingCycle,
  type CurrencyCode,
  computeGstBreakdown,
  formatMinorCurrency,
  PLAN_CATALOG,
  type PlanTier,
} from "@/domain/engine/entitlements";
import { getDisplayPrice } from "@/lib/ux/pricingDisplay";
import { apiFetch } from "../_components/api-client";

interface CheckoutStatus {
  tier: PlanTier;
  message: string;
}

function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if ((window as unknown as { Razorpay?: unknown }).Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]',
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(true), { once: true });
      existing.addEventListener("error", () => resolve(false), { once: true });
      return;
    }
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.async = true;
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

export function PricingClient({
  initialCurrency,
  aiConfigured = true,
  transcriptConfigured = true,
  razorpayConfigured = false,
  stripeConfigured = false,
  gstinConfigured = false,
}: {
  initialCurrency: CurrencyCode;
  aiConfigured?: boolean;
  transcriptConfigured?: boolean;
  razorpayConfigured?: boolean;
  stripeConfigured?: boolean;
  gstinConfigured?: boolean;
}) {
  const [currency, setCurrency] = useState<CurrencyCode>(initialCurrency);
  const [cycle, setCycle] = useState<BillingCycle>("sprint_90d");
  const [busyTier, setBusyTier] = useState<PlanTier | null>(null);
  const [status, setStatus] = useState<CheckoutStatus | null>(null);

  async function handleCheckout(tier: "pro" | "elite") {
    setBusyTier(tier);
    setStatus(null);
    if (currency === "INR") {
      const res = await apiFetch<{
        mode: "live" | "preview";
        keyId?: string;
        orderId?: string;
        subscriptionId?: string;
        amountMinor: number;
        message?: string;
      }>("/api/billing/razorpay/create", {
        method: "POST",
        body: { tier, billingCycle: cycle },
      });
      setBusyTier(null);
      if (!res.ok || !res.data) {
        setStatus({
          tier,
          message:
            res.status === 401
              ? "Please sign in first to start UPI checkout."
              : (res.error ?? "Unable to initialize UPI checkout right now."),
        });
        return;
      }
      if (res.data.mode === "live" && res.data.keyId) {
        const loaded = await loadRazorpayScript();
        if (!loaded) {
          setStatus({
            tier,
            message:
              "The payment form did not load. Check your ad blocker or connection, then try again.",
          });
          return;
        }
        const RazorpayCtor = (
          window as unknown as {
            Razorpay: new (opts: Record<string, unknown>) => { open(): void };
          }
        ).Razorpay;
        const rzp = new RazorpayCtor({
          key: res.data.keyId,
          ...(res.data.subscriptionId
            ? { subscription_id: res.data.subscriptionId }
            : {
                order_id: res.data.orderId,
                amount: res.data.amountMinor,
                currency: "INR",
              }),
          name: "Cadence Labs",
          description: `${tier.charAt(0).toUpperCase()}${tier.slice(1)} (${cycle})`,
          theme: { color: "#B23A18" },
          handler: () => {
            window.location.href = "/settings/billing?checkout=verifying";
          },
        });
        rzp.open();
        return;
      }
      setStatus({
        tier,
        message:
          res.data.message ??
          `Razorpay UPI Order ${res.data.orderId ?? res.data.subscriptionId ?? ""} initialized.`,
      });
    } else {
      const res = await apiFetch<{
        mode: "live" | "preview";
        checkoutUrl: string | null;
        message?: string;
      }>("/api/billing/stripe/checkout", {
        method: "POST",
        body: { tier, billingCycle: cycle },
      });
      setBusyTier(null);
      if (!res.ok) {
        setStatus({
          tier,
          message:
            res.status === 401
              ? "Please sign in first to start Stripe Checkout."
              : (res.error ?? "Unable to initialize Stripe Checkout right now."),
        });
        return;
      }
      if (res.data?.checkoutUrl) {
        window.location.href = res.data.checkoutUrl;
        return;
      }
      setStatus({
        tier,
        message: res.data?.message ?? "Checkout opened.",
      });
    }
  }

  const tiers: PlanTier[] = ["starter", "pro", "elite"];
  const providerReady = currency === "INR" ? razorpayConfigured : stripeConfigured;

  function filterHighlights(list: readonly string[]): string[] {
    return list.filter((h) => {
      const lower = h.toLowerCase();
      if (
        !aiConfigured &&
        (lower.includes("generated drill") ||
          lower.includes("study prompt") ||
          lower.includes("ai "))
      ) {
        return false;
      }
      if (!transcriptConfigured && lower.includes("transcript")) {
        return false;
      }
      return true;
    });
  }

  const maxRows = Math.max(
    filterHighlights(PLAN_CATALOG.starter.highlights).length,
    filterHighlights(PLAN_CATALOG.pro.highlights).length,
    filterHighlights(PLAN_CATALOG.elite.highlights).length,
  );
  const filteredByTier: Record<PlanTier, string[]> = {
    starter: filterHighlights(PLAN_CATALOG.starter.highlights),
    pro: filterHighlights(PLAN_CATALOG.pro.highlights),
    elite: filterHighlights(PLAN_CATALOG.elite.highlights),
  };

  function renderPlanCta(tierKey: PlanTier, isPro: boolean) {
    if (tierKey === "starter") {
      return (
        <Link
          href="/signup"
          className="cadence-btn-secondary inline-flex h-8 w-full items-center justify-center gap-1.5 text-[12px] no-underline"
        >
          Start free
          <ArrowRight size={13} />
        </Link>
      );
    }
    return (
      <div className="space-y-1">
        <button
          type="button"
          disabled={busyTier === tierKey || !providerReady}
          title={
            providerReady
              ? undefined
              : `${currency === "INR" ? "UPI" : "Card"} checkout is not set up on this deployment.`
          }
          onClick={() => {
            if (!providerReady) return;
            void handleCheckout(tierKey);
          }}
          data-cta={isPro ? "primary" : undefined}
          className={`${
            isPro ? "cadence-btn-primary" : "cadence-btn-secondary"
          } inline-flex h-8 w-full items-center justify-center gap-1.5 text-[12px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed`}
        >
          {!providerReady
            ? "Checkout not set up"
            : busyTier === tierKey
              ? "Opening checkout..."
              : currency === "INR"
                ? "Pay with UPI"
                : "Pay by card"}
        </button>
        {!providerReady && (
          <p className="m-0 font-mono-tabular text-[10.5px] text-[var(--text-muted)]">
            {currency === "INR" ? "UPI" : "Card"} checkout is not set up on this deployment.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
        <div className="max-w-2xl space-y-2">
          <div className="type-micro border-b border-[var(--rule-ink)] pb-2">Plans</div>
          <h1 className="type-h1 m-0 text-[var(--text-ink)]">Pick a plan for your timeline.</h1>
          <p className="m-0 text-[14px] leading-[1.6] text-[var(--text-secondary)]">
            Downgrades keep your progress. 90-day UPI passes do not auto-renew. Receipts, and GST
            invoices where registration applies.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <SegmentedTabs
            ariaLabel="Currency"
            value={currency}
            onChange={(v) => setCurrency(v as CurrencyCode)}
            tabs={[
              { id: "INR", label: "INR (UPI)" },
              { id: "USD", label: "USD (card)" },
            ]}
          />
          <SegmentedTabs
            ariaLabel="Billing cycle"
            value={cycle}
            onChange={(v) => setCycle(v as BillingCycle)}
            tabs={[
              { id: "monthly", label: "Monthly" },
              { id: "sprint_90d", label: "90-Day Sprint" },
              { id: "yearly", label: "Yearly" },
            ]}
          />
        </div>
      </div>

      {status && (
        <div
          role="alert"
          className="border-l-2 border-[var(--brand-fill)] pl-4 py-1 text-[13px] text-[var(--text-ink)]"
        >
          {status.message}
        </div>
      )}

      {/* Desktop Comparison Table */}
      <div className="hidden md:block cadence-table-wrap border-t border-[var(--rule-ink)]">
        <table>
          <thead>
            <tr>
              {tiers.map((tierKey) => {
                const plan = PLAN_CATALOG[tierKey];
                const display = getDisplayPrice(tierKey, currency, cycle);
                const gst = computeGstBreakdown(display.amountMinor, currency);
                const isPro = tierKey === "pro";
                return (
                  <th
                    key={tierKey}
                    scope="col"
                    className={`w-1/3 align-top py-4 normal-case tracking-normal font-sans ${
                      isPro ? "border-t-2 border-t-[var(--text-ink)] bg-[var(--bg-surface)]" : ""
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-semibold text-[var(--text-ink)]">
                        {plan.name}
                      </span>
                      {isPro && <Badge variant="confirmed">For SDE-1 and SDE-2 loops</Badge>}
                      {tierKey === "elite" && <Badge variant="neutral">For staff-level loops</Badge>}
                    </div>
                    <p className="mt-1 mb-0 text-[12px] font-normal text-[var(--text-muted)]">
                      {plan.tagline}
                    </p>
                    <div className="mt-3 flex items-baseline gap-1.5">
                      <span className="type-kpi-xl text-[var(--text-ink)]">{display.formatted}</span>
                      <span className="font-mono-tabular text-[11.5px] text-[var(--text-muted)]">
                        {display.cycleSuffix}
                      </span>
                    </div>
                    {currency === "INR" && display.amountMinor > 0 && gstinConfigured && (
                      <div className="mt-1 font-mono-tabular text-[11px] font-normal text-[var(--text-muted)]">
                        Incl. 18% GST ({formatMinorCurrency(gst.gstMinor, "INR")}) · SAC {gst.sacCode}
                      </div>
                    )}
                    <div className="mt-3">{renderPlanCta(tierKey, isPro)}</div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: maxRows }).map((_, idx) => (
              <tr key={idx} className="h-[30px]">
                {tiers.map((tierKey) => {
                  const text = filteredByTier[tierKey][idx];
                  const isPro = tierKey === "pro";
                  return (
                    <td key={tierKey} className={isPro ? "bg-[var(--bg-surface)]" : ""}>
                      {text ? (
                        <span className="inline-flex items-start gap-2 text-[12.5px] text-[var(--text-secondary)]">
                          <Check
                            size={13}
                            className="mt-0.5 shrink-0 text-[var(--text-ink)]"
                            aria-hidden="true"
                          />
                          <span>{text}</span>
                        </span>
                      ) : (
                        <span className="font-mono-tabular text-[var(--text-disabled)]">—</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Stacked Blocks */}
      <div className="space-y-6 md:hidden">
        {tiers.map((tierKey) => {
          const plan = PLAN_CATALOG[tierKey];
          const display = getDisplayPrice(tierKey, currency, cycle);
          const gst = computeGstBreakdown(display.amountMinor, currency);
          const isPro = tierKey === "pro";
          return (
            <section
              key={tierKey}
              className={`border-t pt-4 space-y-3 ${
                isPro ? "border-t-2 border-[var(--text-ink)]" : "border-[var(--rule-ink)]"
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-mono-tabular text-[10px] uppercase tracking-[0.085em] text-[var(--text-muted)]">
                  {plan.name}
                </span>
                <div>
                  <span className="type-kpi text-[var(--text-ink)]">{display.formatted}</span>
                  <span className="ml-1 font-mono-tabular text-[11px] text-[var(--text-muted)]">
                    {display.cycleSuffix}
                  </span>
                </div>
              </div>
              <p className="m-0 text-[12.5px] text-[var(--text-muted)]">{plan.tagline}</p>
              {currency === "INR" && display.amountMinor > 0 && gstinConfigured && (
                <div className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                  Incl. 18% GST ({formatMinorCurrency(gst.gstMinor, "INR")}) · SAC {gst.sacCode}
                </div>
              )}
              <ul className="m-0 list-none space-y-1.5 p-0 text-[12.5px] text-[var(--text-secondary)]">
                {filteredByTier[tierKey].map((h) => (
                  <li key={h} className="flex items-start gap-2">
                    <Check size={13} className="mt-0.5 shrink-0 text-[var(--text-ink)]" aria-hidden="true" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
              <div className="pt-1">{renderPlanCta(tierKey, isPro)}</div>
            </section>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--rule-ink)] pt-4">
        <div className="text-[13px] text-[var(--text-secondary)]">
          Your solved history, review intervals and exports stay yours if you pause or move to
          Starter.
        </div>
        <Link
          href="/settings/billing"
          className="font-mono-tabular text-[10.5px] uppercase tracking-[0.085em] text-[var(--text-ink)] hover:underline no-underline"
        >
          Manage your subscription
        </Link>
      </div>
    </div>
  );
}
