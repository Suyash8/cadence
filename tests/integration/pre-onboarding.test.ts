import { describe, expect, it } from "vitest";
import {
  bindRequestContext,
  createAppContext,
  type AppContext,
} from "../../src/app/api/_lib/runtime";
import { POST as signupPostHandler } from "../../src/app/api/auth/signup/route";
import { GET as bootstrapGetHandler } from "../../src/app/api/bootstrap/route";
import { GET as planTodayGetHandler } from "../../src/app/api/plan/today/route";
import { parseEnv } from "../../src/infrastructure/config/env";
import { createPgliteDb } from "../../src/infrastructure/db/client";
import { runMigrations } from "../../src/infrastructure/db/migrate";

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

describe("P0-5: Pre-onboarding workspace fast-path", () => {
  it("returns defined empty state promptly for both /api/plan/today and /api/bootstrap before onboarding completes", async () => {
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
            email: "pre-onb@example.com",
            password: "correct-horse-battery",
            timezone: "UTC",
          },
        }),
      );
      expect(signupRes.status).toBe(201);
      const cookie = extractCookiePair(signupRes.headers.get("set-cookie"));

      const t0 = Date.now();
      const [bootRes, planRes] = await Promise.all([
        bootstrapGetHandler(makeReq(ctx, "/api/bootstrap", { cookie })),
        planTodayGetHandler(makeReq(ctx, "/api/plan/today", { cookie })),
      ]);
      const elapsedMs = Date.now() - t0;

      expect(bootRes.status).toBe(200);
      expect(planRes.status).toBe(200);
      expect(elapsedMs).toBeLessThan(3000);

      const bootJson = (await bootRes.json()) as {
        plan: unknown;
        reason: string;
        dashboard: { todayPlan: unknown; reason: string };
      };
      expect(bootJson.plan).toBeNull();
      expect(bootJson.reason).toBe("onboarding_incomplete");
      expect(bootJson.dashboard.todayPlan).toBeNull();
      expect(bootJson.dashboard.reason).toBe("onboarding_incomplete");

      const planJson = (await planRes.json()) as {
        plan: unknown;
        reason: string;
        plans: unknown[];
      };
      expect(planJson.plan).toBeNull();
      expect(planJson.reason).toBe("onboarding_incomplete");
      expect(planJson.plans).toEqual([]);
    } finally {
      await db.close();
    }
  });
});
