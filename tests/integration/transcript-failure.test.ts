import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { POST as signupPostHandler } from "@/app/api/auth/signup/route";
import { GET as transcriptGetHandler } from "@/app/api/profile/transcript/route";
import { GET as verifyGetHandler } from "@/app/api/profile/transcript/verify/route";
import { parseEnv } from "@/infrastructure/config/env";
import { createPgliteDb } from "@/infrastructure/db/client";
import { runMigrations } from "@/infrastructure/db/migrate";
import { userEntitlements } from "@/infrastructure/db/schema";

function makeReq(
  ctx: AppContext,
  urlPath: string,
  opts: { method?: string; body?: unknown; cookie?: string; csrf?: string } = {},
): Request {
  const headers = new Headers({ origin: "http://localhost:3000" });
  if (opts.cookie) headers.set("cookie", opts.cookie);
  if (opts.csrf) headers.set("x-csrf-token", opts.csrf);
  if (opts.body !== undefined) headers.set("content-type", "application/json");
  return bindRequestContext(
    new Request(`http://localhost:3000${urlPath}`, {
      method: opts.method ?? "GET",
      headers,
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    }),
    ctx,
  );
}

describe("Item 7B: Transcript PDF failure handling and stateless verifier", () => {
  const prevSecret = process.env.TRANSCRIPT_SIGNING_SECRET;

  afterEach(() => {
    if (prevSecret === undefined) delete process.env.TRANSCRIPT_SIGNING_SECRET;
    else process.env.TRANSCRIPT_SIGNING_SECRET = prevSecret;
    vi.restoreAllMocks();
  });

  it("returns 500 JSON TRANSCRIPT_FAILED with requestId when projection read throws, and verifies valid vs tampered codes", async () => {
    process.env.TRANSCRIPT_SIGNING_SECRET = "transcript-verify-test-secret-32chars";

    const db = createPgliteDb();
    await runMigrations(db);
    const env = parseEnv({
      DATABASE_URL: "pglite://memory",
      ALLOW_SIGNUP: "true",
      NODE_ENV: "test",
      APP_ORIGIN: "http://localhost:3000",
      COOKIE_SECURE: "false",
      SESSION_SECRET: "transcript-verify-session-secret-32ch",
    });
    const ctx = createAppContext({ db, env });

    try {
      const signupRes = await signupPostHandler(
        makeReq(ctx, "/api/auth/signup", {
          method: "POST",
          body: { email: "txpdf@example.com", password: "correct-horse-battery", timezone: "UTC" },
        }),
      );
      expect(signupRes.status).toBe(201);
      const cookie = (signupRes.headers.get("set-cookie") ?? "").split(";")[0]!;
      const { userId } = (await signupRes.json()) as { userId: string };

      await ctx.db.orm
        .insert(userEntitlements)
        .values({
          userId,
          tier: "elite",
          status: "active",
          billingRail: "stripe",
          billingCycle: "monthly",
          currency: "USD",
          aiGenerationsLimit: 150,
          updatedAt: Date.now(),
        })
        .onConflictDoUpdate({
          target: userEntitlements.userId,
          set: { tier: "elite", status: "active" },
        });
      await ctx.db.orm
        .update(userEntitlements)
        .set({ tier: "elite" })
        .where(eq(userEntitlements.userId, userId));

      // 1. Valid PDF generated without running simulation, contains Verify at: URL
      const okRes = await transcriptGetHandler(makeReq(ctx, "/api/profile/transcript", { cookie }));
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get("content-type")).toBe("application/pdf");
      const pdfText = Buffer.from(await okRes.arrayBuffer()).toString("latin1");
      expect(pdfText).toContain("Verify at:");
      expect(pdfText).not.toContain("Cryptographically signed");
      expect(pdfText).not.toContain("0 / 120");
      const tjLines = [...pdfText.matchAll(/\(([^)]*)\) Tj/g)].map((m) => m[1] ?? "");
      const joinedPlain = tjLines.join(" ");
      expect(joinedPlain).toContain("not a qualified digital signature.");
      const verifyLineIdx = tjLines.findIndex((l) => l.includes("Verify at:"));
      expect(verifyLineIdx).toBeGreaterThanOrEqual(0);
      const joinedVerify = tjLines
        .slice(verifyLineIdx, verifyLineIdx + 3)
        .join("")
        .replace(/\s+/g, "");
      const urlMatch = joinedVerify.match(
        /\/api\/profile\/transcript\/verify\?u=[^&]+&d=\d{4}-\d{2}-\d{2}&n=\d+&m=\d+&c=CAD-[A-F0-9]{16}/,
      );
      expect(urlMatch).not.toBeNull();
      const verifyPath = urlMatch![0]!;

      // 2. Valid verification -> 200
      const verifyOk = await verifyGetHandler(makeReq(ctx, verifyPath));
      expect(verifyOk.status).toBe(200);
      const verifyOkJson = (await verifyOk.json()) as {
        valid: boolean;
        algorithm: string;
        confirmedCount: number;
      };
      expect(verifyOkJson.valid).toBe(true);
      expect(verifyOkJson.algorithm).toBe("HMAC-SHA256");
      expect(verifyOkJson.confirmedCount).toBe(0);

      // 3. Tampered code -> 404
      const tamperedPath = `${verifyPath.slice(0, -1)}${verifyPath.endsWith("0") ? "1" : "0"}`;
      const verifyBad = await verifyGetHandler(makeReq(ctx, tamperedPath));
      expect(verifyBad.status).toBe(404);
      expect(((await verifyBad.json()) as { valid: boolean }).valid).toBe(false);

      // 4. Malformed query -> 400
      const verifyInvalid = await verifyGetHandler(
        makeReq(ctx, "/api/profile/transcript/verify?u=not-a-uuid&d=bad&n=x&m=y&c=nope"),
      );
      expect(verifyInvalid.status).toBe(400);

      // 5. Stubbed projection throw -> 500 JSON with TRANSCRIPT_FAILED and requestId
      vi.spyOn(ctx.uow, "withTransaction").mockRejectedValueOnce(new Error("boom projection read"));
      const failRes = await transcriptGetHandler(
        makeReq(ctx, "/api/profile/transcript", { cookie }),
      );
      expect(failRes.status).toBe(500);
      expect(failRes.headers.get("content-type")).toContain("application/json");
      const failJson = (await failRes.json()) as { code: string; requestId: string };
      expect(failJson.code).toBe("TRANSCRIPT_FAILED");
      expect(typeof failJson.requestId).toBe("string");
      expect(failJson.requestId.length).toBeGreaterThan(0);
    } finally {
      await db.close();
    }
  }, 30_000);
});
