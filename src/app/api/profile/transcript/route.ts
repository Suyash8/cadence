// src/app/api/profile/transcript/route.ts — BUG-09: Elite-Only Verified Skill Transcript PDF
import { createHmac } from "node:crypto";
import { NextResponse } from "next/server";
import { canAccessFeature } from "@/domain/engine/entitlements";
import { getUserEntitlement } from "@/infrastructure/billing/entitlement-service";
import { buildSinglePagePdf } from "@/infrastructure/billing/pdf-builder";
import { requireAuth } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

export async function GET(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const auth = await requireAuth(req, ctx, { mutate: false });
  if (!auth.ok) return auth.response;

  const entitlement = await getUserEntitlement(ctx.db.orm, auth.session.userId);
  if (!canAccessFeature(entitlement.tier, "verified_skill_transcript")) {
    return NextResponse.json(
      {
        code: "ENTITLEMENT_REQUIRED",
        requiredTier: "elite",
        feature: "verified_skill_transcript",
        message:
          "Verifiable Skill Transcript PDF export is included in Cadence Elite.",
        upgradeUrl: "/pricing",
      },
      { status: 402 },
    );
  }

  const view = await ctx.runSimulation.execute(auth.session.userId);
  const skills = (view as unknown as { skills?: Array<{ id: string; p_mastery: number; verification_state: string; counted_solves?: number }> }).skills ?? [];
  // Only include skills confirmed via verified T1 evidence (never self-reported synced solves).
  const confirmed = skills.filter(
    (s) => s.verification_state === "CONFIRMED" && (s.counted_solves ?? 0) > 0,
  );
  const avgPct =
    skills.length > 0
      ? Math.round((skills.reduce((a, s) => a + s.p_mastery, 0) / skills.length) * 100)
      : 0;

  const issuedIso = new Date().toISOString();
  const signingSecret = process.env.TRANSCRIPT_SIGNING_SECRET ?? process.env.SESSION_SECRET;
  if (!signingSecret) {
    return NextResponse.json(
      { error: "Transcript signing secret is not configured." },
      { status: 503 },
    );
  }
  const payload = `${auth.session.userId}|${confirmed.length}|${avgPct}|${issuedIso.slice(0, 10)}`;
  const verificationCode = createHmac("sha256", signingSecret)
    .update(payload)
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();

  const topSkills =
    confirmed.length > 0
      ? [...confirmed]
          .sort((a, b) => b.p_mastery - a.p_mastery)
          .slice(0, 12)
          .map(
            (s) =>
              `  - ${s.id.padEnd(36)} ${String(Math.round(s.p_mastery * 100)).padStart(3)}% (${s.verification_state})`,
          )
      : ["  (No server-verified CONFIRMED skills yet; self-reported synced solves are excluded.)"];

  const pdfBytes = buildSinglePagePdf("CADENCE — VERIFIED SKILL TRANSCRIPT", [
    "================================================================",
    `Account ID:          ${auth.session.userId}`,
    `Issued (UTC):        ${issuedIso}`,
    `Verification HMAC:   CAD-${verificationCode}`,
    `Plan Tier:           ${entitlement.tier.toUpperCase()}`,
    "----------------------------------------------------------------",
    `Confirmed Skills:    ${confirmed.length} / ${skills.length}`,
    `Overall Mastery:     ${avgPct}% (FSRS-6 + BKT-F Telemetry)`,
    "----------------------------------------------------------------",
    "Top Verified Competencies:",
    ...topSkills,
    "================================================================",
    `Issued by Cadence. Verification code: CAD-${verificationCode}. This document is not a qualified digital signature.`,
  ]);

  return new Response(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="cadence-skill-transcript-${issuedIso.slice(0, 10)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
