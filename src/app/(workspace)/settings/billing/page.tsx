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
import { formatMinorCurrency, type CurrencyCode, type PlanTier } from "@/domain/engine/entitlements";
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
          description: `Cadence ${tier.toUpperCase()} — 90-Day Sprint Pass`,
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
        ? res.data?.message ?? "Subscription status updated"
        : "Unable to manage subscription right now",
      durationMs: 3200,
    });
  }

  if (authLoading || loading) {
    return <WorkspaceSkeleton label="Loading billing & entitlement telemetry..." />;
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="type-micro text-[var(--brand-text)]">BILLING &amp; ENTITLEMENTS</div>
          <h1 className="type-h1 m-0 text-[var(--text-ink)]">Plan, Quotas &amp; GST Invoices</h1>
          <p className="m-0 text-[13.5px] text-[var(--text-secondary)]">
            Manage your active Cadence plan, Direct AI quota, and prepaid 90-day UPI Sprint passes.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/settings"
            className="cadence-btn-secondary inline-flex h-9 items-center px-3.5 text-[12.5px] no-underline"
          >
            Back to Settings
          </Link>
          <Link
            href="/pricing"
            data-cta="primary"
            className="cadence-btn-primary inline-flex h-9 items-center gap-1.5 px-3.5 text-[12.5px] no-underline"
          >
            Compare Plans
            <ArrowRight size={13} />
          </Link>
        </div>
      </div>

      {/* Active Plan Card */}
      <section className="cadence-card p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <CreditCard size={16} className="text-[var(--brand-text)]" />
              <h2 className="type-h3 m-0 text-[var(--text-ink)] capitalize">
                Cadence {tier} Plan
              </h2>
              <Badge variant={tier === "starter" ? "neutral" : "confirmed"}>
                {ent?.localOwnerBypass ? "Local Dev Elite" : ent?.status ?? "active"}
              </Badge>
            </div>
            <p className="m-0 text-[13px] text-[var(--text-muted)]">
              {ent?.currentPeriodEnd
                ? `Active through ${new Date(ent.currentPeriodEnd).toLocaleDateString()} · Rail: ${ent.billingRail}`
                : "Starter tier active with zero-loss progress retention."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              disabled={extending}
              onClick={() => void handleExtendSprintPass()}
            >
              <Zap size={14} />
              {extending ? "Preparing UPI Pass..." : "Extend 90-Day UPI Sprint Pass"}
            </Button>
            {tier !== "starter" && (
              <Button
                variant="secondary"
                disabled={canceling}
                onClick={() => void handleManageOrCancel()}
              >
                {canceling ? "Opening..." : "Manage / Cancel Subscription"}
              </Button>
            )}
          </div>
        </div>

        {/* Live Quota Meters */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 border-t border-[var(--border-hairline)] pt-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[12.5px]">
              <span className="flex items-center gap-1.5 font-medium text-[var(--text-ink)]">
                <Sparkles size={13} className="text-[var(--brand-text)]" />
                Direct 1-Click AI Generations (Monthly)
              </span>
              <span className="font-mono text-[12px] text-[var(--text-muted)]">
                {ent?.aiGenerationsUsed ?? 0} / {ent?.aiGenerationsLimit ?? 0}
              </span>
            </div>
            <CardProgressBar
              valuePct={aiPct}
              label={`Direct AI generations used: ${ent?.aiGenerationsUsed ?? 0} of ${ent?.aiGenerationsLimit ?? 0}`}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-[12.5px]">
              <span className="flex items-center gap-1.5 font-medium text-[var(--text-ink)]">
                <ShieldCheck size={13} className="text-[var(--status-confirmed)]" />
                Remote C++/Java/Go Sandbox Runs (Daily)
              </span>
              <span className="font-mono text-[12px] text-[var(--text-muted)]">
                {ent?.remoteRunsToday ?? 0} / {ent?.remoteRunsLimit ?? 0}
              </span>
            </div>
            <CardProgressBar
              valuePct={remotePct}
              label={`Remote sandbox runs used today: ${ent?.remoteRunsToday ?? 0} of ${ent?.remoteRunsLimit ?? 0}`}
            />
          </div>
        </div>
      </section>

      {/* GST Invoices Table */}
      <section className="cadence-card p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileText size={16} className="text-[var(--text-muted)]" />
            <h2 className="type-h3 m-0 text-[var(--text-ink)]">Invoices &amp; GST Receipts</h2>
          </div>
          <span className="font-mono text-[11px] text-[var(--text-muted)]">SAC 999293</span>
        </div>

        {invoices.length === 0 ? (
          <p className="m-0 text-[13px] text-[var(--text-muted)]">
            No paid invoices recorded yet. Completed Razorpay UPI and Stripe payments appear here
            automatically with 18% GST breakdown.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                  <th className="py-2 pr-4 font-medium">Invoice</th>
                  <th className="py-2 pr-4 font-medium">Date</th>
                  <th className="py-2 pr-4 font-medium">Plan</th>
                  <th className="py-2 pr-4 font-medium">Subtotal</th>
                  <th className="py-2 pr-4 font-medium">GST</th>
                  <th className="py-2 pr-4 font-medium">Total</th>
                  <th className="py-2 font-medium">Receipt</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.invoiceId} className="border-b border-[var(--border-hairline)]">
                    <td className="py-2.5 pr-4 font-mono text-[11.5px] text-[var(--text-ink)]">
                      {inv.invoiceId}
                    </td>
                    <td className="py-2.5 pr-4 text-[var(--text-secondary)]">
                      {new Date(inv.issuedAt).toLocaleDateString()}
                    </td>
                    <td className="py-2.5 pr-4 capitalize text-[var(--text-ink)]">
                      {inv.tier} ({inv.billingCycle})
                    </td>
                    <td className="py-2.5 pr-4 font-mono">
                      {formatMinorCurrency(inv.subtotalMinor, inv.currency)}
                    </td>
                    <td className="py-2.5 pr-4 font-mono">
                      {formatMinorCurrency(inv.gstMinor, inv.currency)}
                    </td>
                    <td className="py-2.5 pr-4 font-mono font-semibold text-[var(--text-ink)]">
                      {formatMinorCurrency(inv.totalMinor, inv.currency)}
                    </td>
                    <td className="py-2.5">
                      <a
                        href={`/api/billing/invoices/${encodeURIComponent(inv.invoiceId)}/pdf`}
                        className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--brand-text)] hover:underline no-underline"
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
