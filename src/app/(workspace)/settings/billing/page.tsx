"use client";

import {
  ArrowRight,
  CreditCard,
  Download,
  FileText,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { CardProgressBar } from "@/components/ui/Progress";
import {
  formatMinorCurrency,
  type CurrencyCode,
  type PlanTier,
} from "@/domain/engine/entitlements";
import { apiFetch } from "../../../_components/api-client";
import { WorkspaceSkeleton } from "../../../_components/Skeleton";
import { useToast } from "../../../_components/ToastProvider";
import { useWorkspace } from "../../../_components/WorkspaceContext";

interface BillingStatusPayload {
  entitlement: {
    tier: PlanTier;
    status: string;
    billingRail: string;
    billingCycle: string;
    currency: CurrencyCode;
    currentPeriodEnd: number | null;
    gracePeriodEndsAt: number | null;
    aiGenerationsUsed: number;
    aiGenerationsLimit: number;
    choppedPromptsUsed: number;
    choppedPromptsLimit: number;
    remoteRunsToday: number;
    remoteRunsLimit: number;
    localOwnerBypass: boolean;
    trialState: "none" | "active" | "expired";
    trialEndsAt: number | null;
    trialDaysRemaining: number;
  };
  invoices: Array<{
    invoiceId: string;
    provider: string;
    tier: string;
    billingCycle: string;
    currency: CurrencyCode;
    subtotalMinor: number;
    gstMinor: number;
    totalMinor: number;
    sacCode: string;
    status: string;
    issuedAt: number;
  }>;
}

export default function BillingSettingsPage() {
  const { authLoading } = useWorkspace();
  const { pushToast } = useToast();
  const [data, setData] = useState<BillingStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [extending, setExtending] = useState(false);
  const [canceling, setCanceling] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await apiFetch<BillingStatusPayload>("/api/billing/status");
      if (!active) return;
      if (res.ok && res.data) setData(res.data);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  async function handleExtendSprintPass() {
    setExtending(true);
    const tier = data?.entitlement.tier === "elite" ? "elite" : "pro";
    const res = await apiFetch<{
      orderId?: string;
      subscriptionId?: string;
      keyId?: string;
      amountMinor?: number;
      currency?: string;
      message?: string;
    }>("/api/billing/razorpay/create", {
      method: "POST",
      body: { tier, billingCycle: "sprint_90d" },
    });
    setExtending(false);
    if (!res.ok) {
      pushToast({
        title: res.data?.message ?? res.error ?? "Unable to create extension order",
        durationMs: 3600,
      });
      return;
    }
    const checkoutRef = res.data?.orderId ?? res.data?.subscriptionId;
    if (res.data?.keyId && checkoutRef && typeof window !== "undefined") {
      const win = window as unknown as {
        Razorpay?: new (opts: Record<string, unknown>) => { open: () => void };
      };
      if (win.Razorpay) {
        new win.Razorpay({
          key: res.data.keyId,
          order_id: res.data.orderId,
          subscription_id: res.data.subscriptionId,
          amount: res.data.amountMinor,
          currency: res.data.currency ?? "INR",
          name: "Cadence",
          description: `${tier === "elite" ? "Elite" : "Pro"} 90-day pass`,
        }).open();
        return;
      }
      window.location.href = `/pricing?tier=${tier}&cycle=sprint_90d`;
      return;
    }
    pushToast({
      title:
        res.data?.message ??
        (checkoutRef
          ? `90-Day Sprint Pass (${checkoutRef}) prepared. Open Pricing to complete checkout.`
          : "Open Pricing to complete your 90-Day Sprint Pass extension."),
      durationMs: 3600,
    });
  }

  async function handleManageOrCancel() {
    setCanceling(true);
    const res = await apiFetch<{ portalUrl?: string; message?: string }>("/api/billing/cancel", {
      method: "POST",
    });
    setCanceling(false);
    if (res.ok && res.data?.portalUrl) {
      window.location.href = res.data.portalUrl;
      return;
    }
    pushToast({
      title: res.ok
        ? (res.data?.message ?? "Subscription updated")
        : "Could not open the subscription page. Try again.",
      durationMs: 3200,
    });
  }

  if (authLoading || loading) {
    return <WorkspaceSkeleton label="Loading" />;
  }

  const ent = data?.entitlement;
  const invoices = data?.invoices ?? [];
  const tier = ent?.tier ?? "starter";
  const aiPct =
    ent && ent.aiGenerationsLimit > 0
      ? Math.min(100, Math.round((ent.aiGenerationsUsed / ent.aiGenerationsLimit) * 100))
      : 0;
  const remotePct =
    ent && ent.remoteRunsLimit > 0
      ? Math.min(100, Math.round((ent.remoteRunsToday / ent.remoteRunsLimit) * 100))
      : 0;
  // Say what this account's plan actually is. A missing renewal date is not a
  // Starter plan, and an owner account is never billed or renewed.
  const planNote = (() => {
    // A trial sets a period end too, so the trial line comes first and names the date the
    // account actually ends on, plus what happens then.
    if (ent?.trialState === "active" && ent.trialEndsAt) {
      return `Pro trial · ends ${new Date(ent.trialEndsAt).toLocaleDateString()} · ${ent.trialDaysRemaining} ${ent.trialDaysRemaining === 1 ? "day" : "days"} left. Then Starter: your plan, streak, mastery and review cards all stay.`;
    }
    if (ent?.trialState === "expired" && ent.trialEndsAt) {
      return `Pro trial ended ${new Date(ent.trialEndsAt).toLocaleDateString()}. You are on Starter now, and nothing you built was lost.`;
    }
    if (ent?.currentPeriodEnd) {
      return `Active until ${new Date(ent.currentPeriodEnd).toLocaleDateString()} · ${ent.billingRail}`;
    }
    if (ent?.localOwnerBypass) {
      return "Owner access on this machine. Nothing is billed, and nothing renews.";
    }
    if (tier === "starter") return "Starter plan. Your progress is kept.";
    if (ent?.status === "grace_period") {
      return "The last payment did not go through. Access continues for now.";
    }
    if (ent?.status === "canceled") {
      return "Cancelled. Access ends when the current period closes.";
    }
    return "Active. No renewal date is on file for this plan.";
  })();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="type-micro text-action-text">Billing</div>
          <h1 className="type-h1 m-0 text-ink">Plan, usage and invoices</h1>
          <p className="m-0 text-body text-ink-soft">
            Your plan, this month&apos;s usage, and past invoices.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button asChild variant="secondary" size="md">
            <Link href="/settings">Back</Link>
          </Button>
          <Button asChild variant="primary" size="md">
            <Link href="/pricing">
              Compare plans
              <ArrowRight size={14} />
            </Link>
          </Button>
        </div>
      </div>

      {/* Active Plan Spec Table */}
      <section className="plate p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <CreditCard size={15} className="text-ink-muted" />
              <h2 className="type-h3 m-0 text-ink capitalize">{tier} plan</h2>
              <Badge variant={tier === "starter" ? "neutral" : "confirmed"}>
                {ent?.localOwnerBypass ? "Local owner" : (ent?.status ?? "active")}
              </Badge>
            </div>
            <p className="m-0 text-caption text-ink-muted">{planNote}</p>
          </div>

          {/* An owner account has no order, no subscription and no renewal to
           * act on, so the billing controls stay off the page entirely. */}
          {!ent?.localOwnerBypass && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                disabled={extending}
                onClick={() => void handleExtendSprintPass()}
              >
                <Zap size={13} />
                {extending
                  ? "Opening UPI..."
                  : tier === "starter"
                    ? "Get a 90-day pass"
                    : "Extend 90-day pass"}
              </Button>
              {tier !== "starter" && (
                <Button
                  variant="secondary"
                  disabled={canceling}
                  onClick={() => void handleManageOrCancel()}
                >
                  {canceling ? "Opening..." : "Manage subscription"}
                </Button>
              )}
            </div>
          )}
        </div>

        {/* Live Quota Spec Rows */}
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 border-t border-line pt-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-caption">
              <span className="flex items-center gap-1.5 font-medium text-ink">
                <Sparkles size={13} className="text-ink-muted" />
                Generated drills this month
              </span>
              <span className="font-mono-tabular text-caption text-ink-muted">
                {ent?.aiGenerationsUsed ?? 0} / {ent?.aiGenerationsLimit ?? 0}
              </span>
            </div>
            <CardProgressBar
              valuePct={aiPct}
              label={`Generated drills used: ${ent?.aiGenerationsUsed ?? 0} of ${ent?.aiGenerationsLimit ?? 0}`}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-caption">
              <span className="flex items-center gap-1.5 font-medium text-ink">
                <ShieldCheck size={13} className="text-ink-muted" />
                Server runs today (C++, Java, Go)
              </span>
              <span className="font-mono-tabular text-caption text-ink-muted">
                {ent?.remoteRunsToday ?? 0} / {ent?.remoteRunsLimit ?? 0}
              </span>
            </div>
            <CardProgressBar
              valuePct={remotePct}
              label={`Server runs used today: ${ent?.remoteRunsToday ?? 0} of ${ent?.remoteRunsLimit ?? 0}`}
            />
          </div>
        </div>
      </section>

      {/* GST Invoices Table */}
      <section className="plate p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileText size={15} className="text-ink-muted" />
            <h2 className="type-h3 m-0 text-ink">Invoices</h2>
          </div>
        </div>

        {invoices.length === 0 ? (
          <p className="m-0 text-caption text-ink-muted">
            No invoices yet. Payments through Razorpay or Stripe appear here with the GST breakdown.
          </p>
        ) : (
          <div className="cadence-table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Invoice</th>
                  <th scope="col">Date</th>
                  <th scope="col">Plan</th>
                  <th scope="col" className="num">
                    Subtotal
                  </th>
                  <th scope="col" className="num">
                    GST
                  </th>
                  <th scope="col" className="num">
                    Total
                  </th>
                  <th scope="col" className="num">
                    Receipt
                  </th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.invoiceId}>
                    <td className="font-mono-tabular text-micro text-ink">{inv.invoiceId}</td>
                    <td className="font-mono-tabular text-ink-soft">
                      {new Date(inv.issuedAt).toLocaleDateString()}
                    </td>
                    <td className="capitalize text-ink">
                      {inv.tier} ({inv.billingCycle})
                    </td>
                    <td className="num">{formatMinorCurrency(inv.subtotalMinor, inv.currency)}</td>
                    <td className="num">{formatMinorCurrency(inv.gstMinor, inv.currency)}</td>
                    <td className="num font-medium text-ink">
                      {formatMinorCurrency(inv.totalMinor, inv.currency)}
                    </td>
                    <td className="num">
                      <a
                        href={`/api/billing/invoices/${encodeURIComponent(inv.invoiceId)}/pdf`}
                        className="inline-flex items-center gap-1 text-caption font-medium text-action-text hover:underline no-underline"
                      >
                        <Download size={12} />
                        PDF
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
