// src/app/api/profile/transcript/route.ts — Verifiable Skill Transcript PDF (zero simulation on request path)
import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { canAccessFeature } from "@/domain/engine/entitlements";
import { getUserEntitlement } from "@/infrastructure/billing/entitlement-service";
import { buildSinglePagePdf } from "@/infrastructure/billing/pdf-builder";
import { userEngineStateV3 } from "@/infrastructure/db/schema";
import { computeMeasurementSummary } from "@/lib/ux/measurement";
import { requireAuth, serverErrorResponse } from "../../_lib/http";
import { resolveAppContext } from "../../_lib/runtime";

export async function GET(req: Request): Promise<Response> {
  try {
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
          message: "Transcript PDF export is part of Elite.",
          upgradeUrl: "/pricing",
        },
        { status: 402 },
      );
    }

    const signingSecret = process.env.TRANSCRIPT_SIGNING_SECRET ?? process.env.SESSION_SECRET;
    if (!signingSecret) {
      return NextResponse.json(
        { error: "Transcript signing secret is not configured." },
        { status: 503 },
      );
    }

    const skills = await ctx.uow.withTransaction(async (repos) => {
      return repos.skills.getAllSkills(auth.session.userId);
    });

    // Optional projection read (non-blocking if v3 row is not initialized yet)
    await ctx.db.orm
      .select({
        confirmedCount: userEngineStateV3.confirmedCount,
        overallMasteryBp: userEngineStateV3.overallMasteryBp,
        streakDays: userEngineStateV3.streakDays,
      })
      .from(userEngineStateV3)
      .where(eq(userEngineStateV3.userId, auth.session.userId))
      .limit(1)
      .catch(() => []);

    // Only include skills confirmed via verified T1 evidence (never self-reported synced solves).
    const confirmed = skills.filter(
      (s) => s.verification_state === "CONFIRMED" && (s.counted_solves ?? 0) > 0,
    );
    const measurement = computeMeasurementSummary(skills);
    const avgPct = measurement.meanAssessedMasteryPct ?? 0;

    const issuedIso = new Date().toISOString();
    const issuedDate = issuedIso.slice(0, 10);
    const payload = `${auth.session.userId}|${confirmed.length}|${avgPct}|${issuedDate}`;
    const verificationCode = createHmac("sha256", signingSecret)
      .update(payload)
      .digest("hex")
      .slice(0, 16)
      .toUpperCase();

    const appUrl = (ctx.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
    const verifyUrl = `${appUrl}/api/profile/transcript/verify?u=${encodeURIComponent(auth.session.userId)}&d=${issuedDate}&n=${confirmed.length}&m=${avgPct}&c=CAD-${verificationCode}`;

    const isEmpty = confirmed.length === 0;
    const title = isEmpty
      ? "CADENCE SKILL TRANSCRIPT (NO VERIFIED SKILLS YET)"
      : "CADENCE SKILL TRANSCRIPT";

    const provenanceFooter = [
      "This transcript lists skills you solved against hidden test cases that ran on Cadence's servers. Skills you reported yourself, and solves imported from LeetCode, are excluded.",
      "The code is an HMAC-SHA256 over the account ID, issue date, confirmed skill count and average mastery shown above. Verifying it confirms those four values for this account on this date. It does not cover the skill list, it does not identify the person holding the account, and it is not a qualified digital signature.",
    ];

    const bodyLines = isEmpty
      ? [
          "No skill has server-verified evidence yet. Verified evidence requires a graded submission on a server-side sandbox.",
          "----------------------------------------------------------------",
          `Account ID:          ${auth.session.userId}`,
          `Issued (UTC):        ${issuedIso}`,
          `Verification code:   CAD-${verificationCode}`,
          `Verify at:           ${verifyUrl}`,
          `Plan Tier:           ${entitlement.tier.toUpperCase()}`,
          `Assessed Skills:     ${measurement.assessedSkillCount}`,
          `Average mastery:     ${measurement.meanAssessedMasteryPct === null ? "Not assessed yet" : `${avgPct}% (model estimate)`}`,
          "================================================================",
          ...provenanceFooter,
        ]
      : [
          "================================================================",
          `Account ID:          ${auth.session.userId}`,
          `Issued (UTC):        ${issuedIso}`,
          `Verification code:   CAD-${verificationCode}`,
          `Verify at:           ${verifyUrl}`,
          `Plan Tier:           ${entitlement.tier.toUpperCase()}`,
          "----------------------------------------------------------------",
          `Confirmed Skills:    ${confirmed.length} / ${skills.length}`,
          `Average mastery:     ${avgPct}% (model estimate)`,
          "----------------------------------------------------------------",
          "Skills passed against hidden tests:",
          ...[...confirmed]
            .sort((a, b) => b.p_mastery - a.p_mastery)
            .slice(0, 12)
            .map(
              (s) =>
                `  - ${s.id.padEnd(36)} ${String(Math.round(s.p_mastery * 100)).padStart(3)}% (${s.verification_state})`,
            ),
          "================================================================",
          ...provenanceFooter,
        ];

    const pdfBytes = buildSinglePagePdf(title, bodyLines);

    return new Response(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="cadence-skill-transcript-${issuedDate}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return serverErrorResponse(req, err, {
      code: "TRANSCRIPT_FAILED",
      publicMessage:
        "Transcript generation failed. Nothing was charged. Retry, or quote the reference below.",
    });
  }
}
