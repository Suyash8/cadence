import { afterEach, describe, expect, it, vi } from "vitest";
import {
  bindRequestContext,
  createAppContext,
  type AppContext,
} from "../../src/app/api/_lib/runtime";
import { POST as signupPostHandler } from "../../src/app/api/auth/signup/route";
import {
  GET as executeGetHandler,
  POST as executePostHandler,
} from "../../src/app/api/execute/route";
import { parseEnv } from "../../src/infrastructure/config/env";
import { createPgliteDb } from "../../src/infrastructure/db/client";
import { runMigrations } from "../../src/infrastructure/db/migrate";
import { userEntitlements } from "../../src/infrastructure/db/schema";
import { eq } from "drizzle-orm";

function makeReq(
  ctx: AppContext,
  urlPath: string,
  options: { method?: string; cookie?: string; csrf?: string; body?: unknown } = {},
): Request {
  const headers = new Headers({ origin: "http://localhost:3000" });
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.csrf) headers.set("x-csrf-token", options.csrf);
  if (options.body !== undefined) headers.set("content-type", "application/json");

  const req = new Request(`http://localhost:3000${urlPath}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  return bindRequestContext(req, ctx);
}

function extractCookiePair(setCookie: string | null): string {
  if (!setCookie) throw new Error("Missing set-cookie header");
  return setCookie.split(";")[0] ?? "";
}

describe("P0-2: Piston sandbox execution and unconfigured error handling", () => {
  const origPistonUrl = process.env.PISTON_URL;
  const origPistonApiUrl = process.env.PISTON_API_URL;

  afterEach(() => {
    if (origPistonUrl === undefined) delete process.env.PISTON_URL;
    else process.env.PISTON_URL = origPistonUrl;
    if (origPistonApiUrl === undefined) delete process.env.PISTON_API_URL;
    else process.env.PISTON_API_URL = origPistonApiUrl;
    vi.restoreAllMocks();
  });

  it("returns typed SANDBOX_NOT_CONFIGURED error when PISTON_URL is unset and executes C++ & Python when configured", async () => {
    delete process.env.PISTON_URL;
    delete process.env.PISTON_API_URL;

    const db = createPgliteDb();
    await runMigrations(db);
    const env = parseEnv({
      DATABASE_URL: "pglite://memory",
      ALLOW_SIGNUP: "true",
      NODE_ENV: "test",
      APP_ORIGIN: "http://localhost:3000",
      COOKIE_SECURE: "false",
    });
    const ctx = createAppContext({ db, env });

    try {
      const signupRes = await signupPostHandler(
        makeReq(ctx, "/api/auth/signup", {
          method: "POST",
          body: {
            email: "piston-pro@example.com",
            password: "correct-horse-battery",
            timezone: "UTC",
          },
        }),
      );
      expect(signupRes.status).toBe(201);
      const cookie = extractCookiePair(signupRes.headers.get("set-cookie"));
      const { csrfToken, userId } = (await signupRes.json()) as {
        csrfToken: string;
        userId: string;
      };

      // Unauthenticated GET /api/execute is rejected (5.8)
      const unauthStatus = await executeGetHandler(makeReq(ctx, "/api/execute"));
      expect(unauthStatus.status).toBe(401);

      // Authenticated GET /api/execute reports unconfigured
      const statusRes = await executeGetHandler(makeReq(ctx, "/api/execute", { cookie }));
      expect(statusRes.status).toBe(200);
      const statusJson = (await statusRes.json()) as {
        configured: boolean;
        reachable: boolean;
        availableLanguages: string[];
      };
      expect(statusJson.configured).toBe(false);
      expect(statusJson.reachable).toBe(false);
      expect(statusJson.availableLanguages).toEqual([]);

      // Upgrade user to Pro to test /api/execute
      await ctx.db.orm
        .insert(userEntitlements)
        .values({
          userId,
          tier: "pro",
          status: "active",
          billingRail: "stripe",
          billingCycle: "monthly",
          currency: "USD",
          aiGenerationsLimit: 40,
          updatedAt: Date.now(),
        })
        .onConflictDoUpdate({
          target: userEntitlements.userId,
          set: { tier: "pro", status: "active" },
        });
      await ctx.db.orm
        .update(userEntitlements)
        .set({ tier: "pro" })
        .where(eq(userEntitlements.userId, userId));

      // 1. Unconfigured path returns typed error, not raw 503 string
      const unconfRes = await executePostHandler(
        makeReq(ctx, "/api/execute", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: { language: "cpp", code: "int main(){return 0;}" },
        }),
      );
      expect(unconfRes.status).toBe(503);
      const unconfJson = (await unconfRes.json()) as { code: string; error: string };
      expect(unconfJson.code).toBe("SANDBOX_NOT_CONFIGURED");
      expect(unconfJson.error).toBe("Code execution is not set up on this deployment.");

      // 2. Configured Piston executes C++ and Python (pass + fail)
      process.env.PISTON_URL = "http://piston.local:2000";
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          language: string;
          files: Array<{ content: string }>;
        };
        const code = body.files[0]?.content ?? "";
        if (code.includes("FAIL")) {
          return new Response(
            JSON.stringify({
              compile: { code: 0, stderr: "" },
              run: { code: 1, stdout: "", stderr: "error" },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            compile: { code: 0, stderr: "" },
            run: { code: 0, stdout: "42\n", stderr: "" },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      });

      const cppOk = await executePostHandler(
        makeReq(ctx, "/api/execute", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: { language: "cpp", code: "#include <iostream>\nint main(){std::cout<<42;}" },
        }),
      );
      expect(cppOk.status).toBe(200);
      expect(((await cppOk.json()) as { ok: boolean }).ok).toBe(true);

      const pyFail = await executePostHandler(
        makeReq(ctx, "/api/execute", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: { language: "python", code: "raise RuntimeError('FAIL')" },
        }),
      );
      expect(pyFail.status).toBe(200);
      expect(((await pyFail.json()) as { ok: boolean }).ok).toBe(false);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    } finally {
      await db.close();
    }
  });
});
