// src/app/api/billing/invoices/[invoiceId]/pdf/route.ts — Printable GST Tax Invoice PDF (exact paise + USD LUT export)
import { NextResponse } from "next/server";
import type { CurrencyCode } from "@/domain/engine/entitlements";
import { getInvoiceByIdForUser } from "@/infrastructure/billing/entitlement-service";
import { buildSinglePagePdf } from "@/infrastructure/billing/pdf-builder";
import { requireAuth } from "../../../../_lib/http";
import { resolveAppContext } from "../../../../_lib/runtime";

function formatExactMinor(amountMinor: number, currency: CurrencyCode): string {
  const major = (amountMinor / 100).toFixed(2);
  return currency === "INR" ? `INR ${major}` : `USD ${major}`;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ invoiceId: string }> },
): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  const { invoiceId } = await context.params;
  const invoice = await getInvoiceByIdForUser(ctx.db.orm, invoiceId, auth.session.userId);
  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  const currency: CurrencyCode = invoice.currency === "USD" ? "USD" : "INR";
  const sellerGstin = process.env.CADENCE_SELLER_GSTIN?.trim();
  const sellerGstinLine = sellerGstin
    ? sellerGstin
    : process.env.NODE_ENV === "production"
      ? "NOT_CONFIGURED (contact billing@cadencelabs.in)"
      : "DEV-UNREGISTERED";
  const issuedDate = new Date(invoice.issuedAt).toISOString().slice(0, 10);
  const taxLabel =
    currency === "INR" ? "GST (18% Incl.):   " : "Tax (0% Export LUT):";

  const pdfBytes = buildSinglePagePdf("CADENCE LABS - TAX INVOICE", [
    "========================================================================",
    `Invoice ID:          ${invoice.invoiceId}`,
    `Issued Date (UTC):   ${issuedDate}`,
    `Payment Provider:    ${invoice.provider.toUpperCase()} (${invoice.providerPaymentId})`,
    `Status:              ${invoice.status.toUpperCase()}`,
    "------------------------------------------------------------------------",
    "Seller:              Cadence Labs Technologies Pvt. Ltd.",
    `Seller GSTIN:        ${sellerGstinLine}`,
    `SAC Code:            ${invoice.sacCode} (Online Technical Education Services)`,
    `Buyer Account ID:    ${invoice.userId}`,
    `Buyer GSTIN:         ${invoice.buyerGstin ?? "N/A (B2C Consumer)"}`,
    "------------------------------------------------------------------------",
    `Plan:                Cadence ${invoice.tier.toUpperCase()} (${invoice.billingCycle})`,
    `Taxable Subtotal:    ${formatExactMinor(invoice.subtotalMinor, currency)}`,
    `${taxLabel} ${formatExactMinor(invoice.gstMinor, currency)}`,
    `TOTAL PAID:          ${formatExactMinor(invoice.totalMinor, currency)}`,
    "========================================================================",
    "Computer-generated invoice. No physical signature required.",
  ]);

  const safeFilename = invoice.invoiceId.replace(/[^a-zA-Z0-9_-]/g, "_");
  return new Response(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${safeFilename}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
