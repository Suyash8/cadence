// src/app/api/billing/invoices/[invoiceId]/pdf/route.ts
// Printable Tax Invoice (when CADENCE_SELLER_GSTIN is set) or Payment Receipt / Bill of Supply
// (when operating without GST registration — 0% GST, never printing placeholder GSTINs or raw UUIDs).
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import type { CurrencyCode } from "@/domain/engine/entitlements";
import { getInvoiceByIdForUser } from "@/infrastructure/billing/entitlement-service";
import { buildSinglePagePdf } from "@/infrastructure/billing/pdf-builder";
import { users } from "@/infrastructure/db/schema";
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
  const [invoice, userRows] = await Promise.all([
    getInvoiceByIdForUser(ctx.db.orm, invoiceId, auth.session.userId),
    ctx.db.orm
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, auth.session.userId))
      .limit(1),
  ]);
  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  const buyerEmail = userRows[0]?.email ?? "Registered Account Holder";
  const currency: CurrencyCode = invoice.currency === "USD" ? "USD" : "INR";
  const sellerGstin = process.env.CADENCE_SELLER_GSTIN?.trim() || null;
  const issuedDate = new Date(invoice.issuedAt).toISOString().slice(0, 10);

  const lines: string[] = sellerGstin
    ? [
        "========================================================================",
        `Invoice ID:          ${invoice.invoiceId}`,
        `Issued Date (UTC):   ${issuedDate}`,
        `Payment Provider:    ${invoice.provider.toUpperCase()} (${invoice.providerPaymentId})`,
        `Status:              ${invoice.status.toUpperCase()}`,
        "------------------------------------------------------------------------",
        "Seller:              Cadence Labs",
        `Seller GSTIN:        ${sellerGstin}`,
        `SAC Code:            ${invoice.sacCode} (Online Technical Education Services)`,
        `Buyer Email:         ${buyerEmail}`,
        `Buyer GSTIN:         ${invoice.buyerGstin ?? "N/A (B2C Consumer)"}`,
        "------------------------------------------------------------------------",
        `Plan:                Cadence ${invoice.tier.toUpperCase()} (${invoice.billingCycle})`,
        `Taxable Subtotal:    ${formatExactMinor(invoice.subtotalMinor, currency)}`,
        `${currency === "INR" ? "GST (18% Incl.):   " : "Tax (0% Export LUT):"} ${formatExactMinor(invoice.gstMinor, currency)}`,
        `TOTAL PAID:          ${formatExactMinor(invoice.totalMinor, currency)}`,
        "========================================================================",
        "Computer-generated tax invoice. No physical signature required.",
      ]
    : [
        "========================================================================",
        `Receipt ID:          ${invoice.invoiceId}`,
        `Issued Date (UTC):   ${issuedDate}`,
        `Payment Provider:    ${invoice.provider.toUpperCase()} (${invoice.providerPaymentId})`,
        `Status:              ${invoice.status.toUpperCase()}`,
        "------------------------------------------------------------------------",
        "Seller:              Cadence Labs",
        "Tax Status:          Unregistered supplier (GST not applicable)",
        `Buyer Email:         ${buyerEmail}`,
        "------------------------------------------------------------------------",
        `Plan:                Cadence ${invoice.tier.toUpperCase()} (${invoice.billingCycle})`,
        `Subtotal:            ${formatExactMinor(invoice.totalMinor, currency)}`,
        `Tax (0%):            ${formatExactMinor(0, currency)}`,
        `TOTAL PAID:          ${formatExactMinor(invoice.totalMinor, currency)}`,
        "========================================================================",
        "Computer-generated payment receipt / bill of supply.",
      ];

  const title = sellerGstin
    ? "CADENCE LABS - TAX INVOICE"
    : "CADENCE LABS - PAYMENT RECEIPT";
  const pdfBytes = buildSinglePagePdf(title, lines);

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
