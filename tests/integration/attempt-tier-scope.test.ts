import { describe, expect, it } from "vitest";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { GET as bootstrapGetHandler } from "@/app/api/bootstrap/route";
import { POST as attemptsPostHandler } from "@/app/api/attempts/route";
import { POST as signupPostHandler } from "@/app/api/auth/signup/route";
import { POST as diagnosticPostHandler } from "@/app/api/diagnostic/route";
import { GET as planTodayGetHandler } from "@/app/api/plan/today/route";
import { allowedSubskillsForTier } from "@/domain/engine/entitlements";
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
 * 0518 stopped the plan from offering nodes outside the plan tier. The attempt path still accepted
 * them, so a hand-crafted POST could record evidence for a drill the learner cannot open.
 */
describe("an attempt cannot record evidence for a node outside the plan tier", () => {
  it(
    "refuses a Starter's tier-5 drill with the entitlement error, and still records an in-scope one",
    { timeout: 90_000 },
    async () => {
      const db = createPgliteDb();
      const env = parseEnv({
        DATABASE_URL: "pglite://memory",
        ALLOW_SIGNUP: "true",
        NODE_ENV: "test",
        APP_ORIGIN: "http://localhost:3000",
        COOKIE_SECURE: "false",
        SESSION_SECRET: "attempt-tier-secret-at-least-32-ch",
      });
      const nowMs = 1_767_261_600_000;
      const ctx = createAppContext({ db, env, clock: { nowMs: () => nowMs } });
      try {
        await runMigrations(db);
        const signupRes = await signupPostHandler(
          makeReq(ctx, "/api/auth/signup", {
            method: "POST",
            body: {
              email: "attempttier@example.com",
              password: "correct-horse-battery",
              timezone: "UTC",
            },
          }),
        );
        expect(signupRes.status).toBe(201);
        const cookie = (signupRes.headers.get("set-cookie") ?? "").split(";")[0]!;
        const { csrfToken } = (await signupRes.json()) as { csrfToken: string };
        await bootstrapGetHandler(makeReq(ctx, "/api/bootstrap", { cookie }));
        await diagnosticPostHandler(
          makeReq(ctx, "/api/diagnostic", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: {
              action: "complete",
              skippedDomains: [],
              skipCoding: true,
              clientEventId: "at-diag-1",
            },
          }),
        );

        const allowed = allowedSubskillsForTier(ctx.catalog.dag, "starter");
        const items = ctx.catalog.buildEffectiveItems([], []);
        const blocked = items.find((it) => it.subskills.some((s) => !allowed.has(s)));
        expect(blocked).toBeDefined();
        const inScope = items.find((it) => it.subskills.every((s) => allowed.has(s)));
        expect(inScope).toBeDefined();

        // The first drill is grace, exactly like the judge: it still records.
        const first = await attemptsPostHandler(
          makeReq(ctx, "/api/attempts", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: { clientEventId: "at-att-1", itemId: inScope!.id, elapsedMinutes: 2 },
          }),
        );
        expect(first.status).toBe(200);

        // With the grace spent, a tier-5 drill is refused and nothing is written.
        const blockedRes = await attemptsPostHandler(
          makeReq(ctx, "/api/attempts", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: { clientEventId: "at-att-blocked", itemId: blocked!.id, elapsedMinutes: 2 },
          }),
        );
        expect(blockedRes.status).toBe(402);
        const body = (await blockedRes.json()) as { code?: string; requiredTier?: string };
        expect(body.code).toBe("ENTITLEMENT_REQUIRED");
        expect(["pro", "elite"]).toContain(body.requiredTier);

        // A second in-scope drill still records normally.
        const second = await attemptsPostHandler(
          makeReq(ctx, "/api/attempts", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: {
              clientEventId: "at-att-2",
              itemId: (
                await (
                  await planTodayGetHandler(makeReq(ctx, "/api/plan/today", { cookie }))
                ).json()
              ).plan.items[0].item_id,
              elapsedMinutes: 2,
            },
          }),
        );
        expect(second.status).toBe(200);
      } finally {
        await db.close?.();
      }
    },
  );
});
