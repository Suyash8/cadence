"use client";

import { ArrowRight, Check, ShieldCheck, Sparkles, Zap } from "lucide-react";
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
          message: res.status === 401 ? "Please sign in first to start UPI checkout." : (res.error ?? "Unable to initialize UPI checkout right now."),
        });
        return;
      }
      if (res.data.mode === "live" && res.data.keyId) {
        const loaded = await loadRazorpayScript();
        if (!loaded) {
          setStatus({
            tier,
            message: "Could not load Razorpay Checkout. Check ad-blocker or network.",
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
          description: `Cadence ${tier.toUpperCase()} (${cycle})`,
          theme: { color: "#C2410C" },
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
          message: res.status === 401 ? "Please sign in first to start Stripe Checkout." : (res.error ?? "Unable to initialize Stripe Checkout right now."),
        });
        return;
      }
      if (res.data?.checkoutUrl) {
        window.location.href = res.data.checkoutUrl;
        return;
      }
      setStatus({
        tier,
        message: res.data?.message ?? "Stripe Checkout session prepared.",
      });
    }
  }

  const tiers: PlanTier[] = ["starter", "pro", "elite"];

  return (
    <div className="space-y-10">
      <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
        <div className="max-w-2xl space-y-2">
          <div className="type-micro text-[var(--brand-text)]">CADENCE PLANS</div>
          <h1 className="type-h1 m-0 text-[var(--text-ink)]">
            Choose a plan for your interview timeline.
          </h1>
          <p className="m-0 text-[14.5px] leading-[1.6] text-[var(--text-secondary)]">
            Zero-loss downgrades, prepaid 90-day UPI Sprint Passes with no auto-renew, and instant
            GST-compliant invoices (SAC 999293).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <SegmentedTabs
            ariaLabel="Currency"
            value={currency}
            onChange={(v) => setCurrency(v as CurrencyCode)}
            tabs={[
              { id: "INR", label: "INR ₹ (UPI)" },
              { id: "USD", label: "USD $ (Global)" },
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
          className="rounded-[8px] border border-[var(--brand-border)] bg-[var(--brand-soft)] px-4 py-3 text-[13px] text-[var(--text-ink)]"
        >
          {status.message}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {tiers.map((tierKey) => {
          const plan = PLAN_CATALOG[tierKey];
          const display = getDisplayPrice(tierKey, currency, cycle);
          const priceMinor = display.amountMinor;
          const gst = computeGstBreakdown(priceMinor, currency);
          const isPro = tierKey === "pro";

          return (
            <section
              key={tierKey}
              className={`cadence-card-elevated flex flex-col justify-between gap-6 p-6 ${
                isPro ? "border-[var(--brand-border)]" : ""
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="type-h3 m-0 text-[var(--text-ink)]">{plan.name}</h2>
                      {isPro && <Badge variant="bottleneck">Recommended</Badge>}
                      {tierKey === "elite" && <Badge variant="confirmed">Staff / L5</Badge>}
                    </div>
                    <p className="mt-1 mb-0 text-[12.5px] text-[var(--text-muted)]">
                      {plan.tagline}
                    </p>
                  </div>
                </div>

                <div className="border-t border-[var(--border-hairline)] pt-4">
                  <div className="flex items-baseline gap-1.5">
                    <span className="type-kpi-xl text-[var(--text-ink)]">
                      {display.formatted}
                    </span>
                    <span className="font-mono text-[12px] text-[var(--text-muted)]">
                      {display.cycleSuffix}
                    </span>
                  </div>
                  {currency === "INR" && priceMinor > 0 && gstinConfigured && (
                    <div className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                      Incl. 18% GST ({formatMinorCurrency(gst.gstMinor, "INR")}) · SAC {gst.sacCode}
                    </div>
                  )}
                </div>

                <ul className="m-0 list-none space-y-2.5 p-0">
                  {plan.highlights
                    .filter((h) => {
                      const lower = h.toLowerCase();
                      if (!aiConfigured && (lower.includes("ai ") || lower.includes("direct 1-click"))) {
                        return false;
                      }
                      if (!transcriptConfigured && lower.includes("transcript")) {
                        return false;
                      }
                      return true;
                    })
                    .map((h) => (
                    <li
                      key={h}
                      className="flex items-start gap-2 text-[13px] text-[var(--text-secondary)]"
                    >
                      <Check
                        size={14}
                        className={`mt-0.5 shrink-0 ${
                          isPro ? "text-[var(--brand-text)]" : "text-[var(--status-confirmed)]"
                        }`}
                      />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {tierKey === "starter" ? (
                <Link
                  href="/signup"
                  className="cadence-btn-secondary inline-flex h-[42px] w-full items-center justify-center gap-2 text-[13px] no-underline"
                >
                  Start free on Starter
                  <ArrowRight size={14} />
                </Link>
              ) : (
                (() => {
                  const providerReady =
                    currency === "INR" ? razorpayConfigured : stripeConfigured;
                  return (
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        disabled={busyTier === tierKey || !providerReady}
                        title={
                          providerReady
                            ? undefined
                            : `${currency === "INR" ? "Razorpay UPI" : "Stripe card"} checkout is not configured on this instance yet.`
                        }
                        onClick={() => {
                          if (!providerReady) return;
                          void handleCheckout(tierKey);
                        }}
                        data-cta={isPro ? "primary" : undefined}
                        className={`${
                          isPro ? "cadence-btn-primary" : "cadence-btn-secondary"
                        } inline-flex h-[42px] w-full items-center justify-center gap-2 text-[13px] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed`}
                      >
                        {tierKey === "pro" ? <Zap size={14} /> : <Sparkles size={14} />}
                        {!providerReady
                          ? "Checkout not yet enabled"
                          : busyTier === tierKey
                            ? "Preparing checkout..."
                            : currency === "INR"
                              ? `Pay with UPI · ${plan.name}`
                              : `Subscribe with Card · ${plan.name}`}
                      </button>
                      {!providerReady && (
                        <p className="m-0 text-center text-[11.5px] text-[var(--text-muted)]">
                          {currency === "INR" ? "Razorpay UPI" : "Stripe"} payments are not enabled on
                          this instance yet.
                        </p>
                      )}
                    </div>
                  );
                })()
              )}
            </section>
          );
        })}
      </div>

      <div className="cadence-card flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-3">
          <ShieldCheck size={18} className="text-[var(--status-confirmed)] shrink-0" />
          <div className="text-[13px] text-[var(--text-secondary)]">
            <strong className="text-[var(--text-ink)]">Zero-loss guarantee:</strong> Your solved
            history, FSRS decay curves, and JSON snapshots remain yours even if you pause or
            downgrade to Starter.
          </div>
        </div>
        <Link
          href="/settings/billing"
          className="text-[12.5px] font-medium text-[var(--brand-text)] hover:underline no-underline"
        >
          Manage existing subscription →
        </Link>
      </div>
    </div>
  );
}
