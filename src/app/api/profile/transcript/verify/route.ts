// src/app/api/profile/transcript/verify/route.ts
// Stateless public HMAC-SHA256 verification endpoint for Skill Transcript PDFs.
import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { buildApiRateLimitKey } from "@/infrastructure/auth/rate-limiter";
import { enforceApiRateLimit } from "../../../_lib/http";
import { resolveAppContext } from "../../../_lib/runtime";

const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RX = /^\d{4}-\d{2}-\d{2}$/;
const INT_RX = /^\d+$/;
const CODE_RX = /^CAD-[A-F0-9]{16}$/;

function isValidIsoDate(value: string): boolean {
  if (!DATE_RX.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export async function GET(req: Request): Promise<Response> {
  const ctx = await resolveAppContext(req);
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip")?.trim() ||
    "direct";

  const limited = await enforceApiRateLimit(ctx, buildApiRateLimitKey("transcript_verify", ip), 30);
  if (limited) return limited;

  const url = new URL(req.url);
  const u = url.searchParams.get("u") ?? "";
  const d = url.searchParams.get("d") ?? "";
  const nRaw = url.searchParams.get("n") ?? "";
  const mRaw = url.searchParams.get("m") ?? "";
  const c = url.searchParams.get("c") ?? "";

  if (
    !UUID_RX.test(u) ||
    !isValidIsoDate(d) ||
    !INT_RX.test(nRaw) ||
    !INT_RX.test(mRaw) ||
    !CODE_RX.test(c)
  ) {
    return NextResponse.json(
      { valid: false, error: "Invalid verification parameters." },
      { status: 400 },
    );
  }

  const n = Number(nRaw);
  const m = Number(mRaw);
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(m) || n < 0 || m < 0 || m > 100) {
    return NextResponse.json(
      { valid: false, error: "Invalid numeric verification parameters." },
      { status: 400 },
    );
  }

  const signingSecret = process.env.TRANSCRIPT_SIGNING_SECRET ?? process.env.SESSION_SECRET;
  if (!signingSecret) {
    return NextResponse.json(
      { valid: false, error: "Transcript verification secret is not configured." },
      { status: 503 },
    );
  }

  const payload = `${u}|${n}|${m}|${d}`;
  const expectedHex = createHmac("sha256", signingSecret)
    .update(payload)
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();
  const expectedCode = `CAD-${expectedHex}`;

  const providedBuf = Buffer.from(c, "utf8");
  const expectedBuf = Buffer.from(expectedCode, "utf8");
  const valid =
    providedBuf.length === expectedBuf.length && timingSafeEqual(providedBuf, expectedBuf);

  if (!valid) {
    return NextResponse.json({ valid: false }, { status: 404 });
  }

  return NextResponse.json(
    {
      valid: true,
      issuedDate: d,
      confirmedCount: n,
      avgPct: m,
      algorithm: "HMAC-SHA256",
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
