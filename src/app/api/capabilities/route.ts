// src/app/api/capabilities/route.ts — Reports which optional paid integrations are configured on this instance.
import { createAiProvider, isAiConfigured, isTranscriptConfigured } from "@/infrastructure/ai/provider";
import { jsonResponse } from "../_lib/http";
import { getConfiguredPistonUrl } from "../execute/route";

export function getPaymentCapabilities(env: Record<string, string | undefined> = process.env): {
  razorpayConfigured: boolean;
  stripeConfigured: boolean;
  paymentsConfigured: boolean;
  gstinConfigured: boolean;
} {
  const razorpayConfigured = Boolean(
    env.RAZORPAY_KEY_ID?.trim() && env.RAZORPAY_KEY_SECRET?.trim(),
  );
  const stripeConfigured = Boolean(env.STRIPE_SECRET_KEY?.trim());
  return {
    razorpayConfigured,
    stripeConfigured,
    paymentsConfigured: razorpayConfigured || stripeConfigured,
    gstinConfigured: Boolean(env.CADENCE_SELLER_GSTIN?.trim()),
  };
}

export async function GET(): Promise<Response> {
  const aiConfigured = isAiConfigured();
  const provider = aiConfigured ? createAiProvider() : null;
  const payments = getPaymentCapabilities();
  const emailConfigured = Boolean(
    process.env.RESEND_API_KEY?.trim() || process.env.SMTP_HOST?.trim(),
  );
  return jsonResponse({
    aiConfigured,
    aiProvider: provider?.name ?? null,
    aiModel: provider?.model ?? null,
    transcriptConfigured: isTranscriptConfigured(),
    sandboxConfigured: Boolean(getConfiguredPistonUrl()),
    ...payments,
    emailConfigured,
  });
}
