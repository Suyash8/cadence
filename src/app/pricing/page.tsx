// src/app/pricing/page.tsx — Geo-aware Commercial Pricing Page (INR ₹ UPI + Global USD $)
import { headers } from "next/headers";
import Link from "next/link";
import { type CurrencyCode, isSignupTrialEnabled } from "@/domain/engine/entitlements";
import { isAiConfigured, isTranscriptConfigured } from "@/infrastructure/ai/provider";
import { getPaymentCapabilities } from "../api/capabilities/route";
import { CadenceMark } from "../_components/CadenceMark";
import { ThemeToggle } from "../_components/ThemeToggle";
import { PricingClient } from "./PricingClient";
import { Button } from "@/components/ui/Button";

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
  const trialEnabled = isSignupTrialEnabled(process.env.TRIAL_SIGNUP_ENABLED);

  return (
    <div className="min-h-screen flex flex-col bg-ground text-ink">
      <header className="sticky top-0 z-sticky h-12 border-b border-line bg-ground">
        <div className="mx-auto flex h-full max-w-290 items-center justify-between gap-4 px-5 md:px-8">
          <Link
            href="/"
            className="flex items-center gap-2 no-underline font-semibold text-body tracking-tight text-ink"
          >
            <CadenceMark size={14} />
            <span>Cadence</span>
          </Link>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <Button asChild variant="secondary" size="sm">
              <Link href="/today">Workspace</Link>
            </Button>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto w-full max-w-290 flex-1 px-5 py-12 md:px-8 md:py-16"
      >
        <PricingClient
          initialCurrency={initialCurrency}
          aiConfigured={aiConfigured}
          transcriptConfigured={transcriptConfigured}
          razorpayConfigured={payments.razorpayConfigured}
          stripeConfigured={payments.stripeConfigured}
          gstinConfigured={payments.gstinConfigured}
          trialEnabled={trialEnabled}
        />
      </main>
    </div>
  );
}
