import { describe, expect, it } from "vitest";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { POST as attemptsPostHandler } from "@/app/api/attempts/route";
import { POST as signupPostHandler } from "@/app/api/auth/signup/route";
import { POST as bridgePostHandler } from "@/app/api/bridge/route";
import { POST as flagPostHandler } from "@/app/api/content/flag/route";
import { POST as diagnosticPostHandler } from "@/app/api/diagnostic/route";
import { PATCH as settingsPatchHandler } from "@/app/api/settings/route";
import { POST as timerPostHandler } from "@/app/api/timer/phase/route";
import { parseEnv } from "@/infrastructure/config/env";
import { createPgliteDb } from "@/infrastructure/db/client";
import { runMigrations } from "@/infrastructure/db/migrate";

function makeReq(
  ctx: AppContext,
  path: string,
  opts: { method?: string; body?: unknown; cookie?: string; csrf?: string } = {},
): Request {
  const headers = new Headers({ origin: "http://localhost:3000" });
  if (opts.cookie) headers.set("cookie", opts.cookie);
  if (opts.csrf) headers.set("x-csrf-token", opts.csrf);
  if (opts.body !== undefined) headers.set("content-type", "application/json");
  return bindRequestContext(
    new Request(`http://localhost:3000${path}`, {
      method: opts.method ?? "GET",
      headers,
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    }),
    ctx,
  );
}

/**
 * A mutation that throws must answer with the JSON error envelope every other route uses, not
 * escape as an unhandled rejection that leaves the client with an opaque non-JSON 500.
 */
describe("mutating routes answer failures with the JSON error envelope", () => {
  it("wraps attempts, timer, settings, flag and bridge failures", { timeout: 60_000 }, async () => {
    const db = createPgliteDb();
    const env = parseEnv({
      DATABASE_URL: "pglite://memory",
      ALLOW_SIGNUP: "true",
      NODE_ENV: "test",
      APP_ORIGIN: "http://localhost:3000",
      COOKIE_SECURE: "false",
      SESSION_SECRET: "route-envelope-secret-at-least-32-c",
    });
    const ctx = createAppContext({ db, env });
    try {
      await runMigrations(db);
      const signupRes = await signupPostHandler(
        makeReq(ctx, "/api/auth/signup", {
          method: "POST",
          body: {
            email: "envelope@example.com",
            password: "correct-horse-battery",
            timezone: "UTC",
          },
        }),
      );
      expect(signupRes.status).toBe(201);
      const cookie = (signupRes.headers.get("set-cookie") ?? "").split(";")[0]!;
      const { csrfToken } = (await signupRes.json()) as { csrfToken: string };

      const diag = await diagnosticPostHandler(
        makeReq(ctx, "/api/diagnostic", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: {
            action: "complete",
            skippedDomains: [],
            skipCoding: true,
            clientEventId: "env-diag-1",
          },
        }),
      );
      expect(diag.status).toBe(200);
      const plan = (await diag.json()) as { plan: { items: Array<{ item_id: string }> } };
      const itemId = plan.plan.items[0]!.item_id;

      const boom = () => Promise.reject(new Error("storage exploded"));

      const attempts = ctx.logAttempt;
      ctx.logAttempt = { ...attempts, execute: boom } as unknown as typeof ctx.logAttempt;
      const attemptsRes = await attemptsPostHandler(
        makeReq(ctx, "/api/attempts", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: { clientEventId: "env-att-1", itemId },
        }),
      );
      expect(attemptsRes.status).toBe(500);
      expect(attemptsRes.headers.get("content-type")).toContain("application/json");
      expect(((await attemptsRes.json()) as { code?: string }).code).toBe("ATTEMPT_LOG_ERROR");
      ctx.logAttempt = attempts;

      const timer = ctx.startTimerPhase;
      ctx.startTimerPhase = { ...timer, execute: boom } as unknown as typeof ctx.startTimerPhase;
      const timerRes = await timerPostHandler(
        makeReq(ctx, "/api/timer/phase", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: { itemId, action: "phase_start", clientEventId: "env-timer-1" },
        }),
      );
      expect(timerRes.status).toBe(500);
      expect(((await timerRes.json()) as { code?: string }).code).toBe("TIMER_PHASE_ERROR");
      ctx.startTimerPhase = timer;

      const settingsRes = await settingsPatchHandler(
        makeReq(ctx, "/api/settings", {
          method: "PATCH",
          cookie,
          csrf: csrfToken,
          body: { timezone: "not/a-zone" },
        }),
      );
      // validation rejects before the write path
      expect(settingsRes.status).toBe(400);

      const flag = ctx.compileBridgePrompt;
      ctx.compileBridgePrompt = {
        ...flag,
        flagItem: boom,
        dismissRequest: boom,
      } as unknown as typeof ctx.compileBridgePrompt;
      const flagRes = await flagPostHandler(
        makeReq(ctx, "/api/content/flag", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: { itemId, reason: "broken statement" },
        }),
      );
      expect(flagRes.status).toBe(500);
      expect(((await flagRes.json()) as { code?: string }).code).toBe("CONTENT_FLAG_ERROR");

      const bridgeRes = await bridgePostHandler(
        makeReq(ctx, "/api/bridge", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: { action: "dismiss", promptId: "does-not-exist" },
        }),
      );
      expect(bridgeRes.status).toBe(500);
      expect(((await bridgeRes.json()) as { code?: string }).code).toBe("BRIDGE_ACTION_ERROR");
      ctx.compileBridgePrompt = flag;
    } finally {
      await db.close?.();
    }
  });
});
