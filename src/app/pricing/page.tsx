// src/app/pricing/page.tsx — Geo-aware Commercial Pricing Page (INR ₹ UPI + Global USD $)
import { headers } from "next/headers";
import Link from "next/link";
import type { CurrencyCode } from "@/domain/engine/entitlements";
import { isAiConfigured, isTranscriptConfigured } from "@/infrastructure/ai/provider";
import { getPaymentCapabilities } from "../api/capabilities/route";
import { CadenceMark } from "../_components/CadenceMark";
import { ThemeToggle } from "../_components/ThemeToggle";
import { PricingClient } from "./PricingClient";

export default async function PricingPage() {
  const hdrs = await headers();
  const country = (
    hdrs.get("x-vercel-ip-country") ??
    hdrs.get("cf-ipcountry") ??
    "IN"
  ).toUpperCase();
  const initialCurrency: CurrencyCode = country === "IN" ? "INR" : "USD";
  const aiConfigured = isAiConfigured();
  const transcriptConfigured = isTranscriptConfigured();
  const payments = getPaymentCapabilities();

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-ink)]">
      <header className="sticky top-0 z-[var(--z-sticky)] h-14 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/95">
        <div className="mx-auto flex h-full max-w-[1120px] items-center justify-between gap-4 px-5 md:px-8">
          <Link
            href="/"
            className="flex items-center gap-2 no-underline font-semibold text-[14px] tracking-tight text-[var(--text-ink)]"
          >
            <CadenceMark size={16} />
            <span>Cadence</span>
          </Link>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <Link
              href="/today"
              className="cadence-btn-secondary inline-flex h-8 items-center px-3 text-[12.5px] no-underline"
            >
              Workspace
            </Link>
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto w-full max-w-[1120px] flex-1 px-5 py-12 md:px-8 md:py-16">
        <PricingClient
          initialCurrency={initialCurrency}
          aiConfigured={aiConfigured}
          transcriptConfigured={transcriptConfigured}
          razorpayConfigured={payments.razorpayConfigured}
          stripeConfigured={payments.stripeConfigured}
          gstinConfigured={payments.gstinConfigured}
        />
      </main>
    </div>
  );
}
