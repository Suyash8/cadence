import { describe, expect, it } from "vitest";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { GET as bootstrapGetHandler } from "@/app/api/bootstrap/route";
import { POST as signupPostHandler } from "@/app/api/auth/signup/route";
import { POST as diagnosticPostHandler } from "@/app/api/diagnostic/route";
import { GET as planTodayGetHandler } from "@/app/api/plan/today/route";
import { MS_PER_DAY } from "@/domain/engine";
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

interface TodayPayload {
  plan: { items: Array<{ item_id: string; subskills: string[] }> } | null;
  reason?: string;
}

/**
 * The diagnostic's first plan has always been scoped to the plan tier (tier 0 plus ten tier-1
 * previews for Starter). Every later day has to be scoped the same way, or the queue offers items
 * the learner cannot open - the day-2 dead end again, with a paywall in front of it.
 */
describe("a plan never offers nodes the plan tier cannot open", () => {
  it(
    "a Starter's day-2 plan stays inside the same tier scope as day 1",
    { timeout: 90_000 },
    async () => {
      const db = createPgliteDb();
      const env = parseEnv({
        DATABASE_URL: "pglite://memory",
        ALLOW_SIGNUP: "true",
        NODE_ENV: "test",
        APP_ORIGIN: "http://localhost:3000",
        COOKIE_SECURE: "false",
        SESSION_SECRET: "tier-scope-secret-at-least-32-char",
      });
      const day1 = 1_767_261_600_000; // 2026-01-01T10:00:00Z
      let nowMs = day1;
      const ctx = createAppContext({ db, env, clock: { nowMs: () => nowMs } });
      try {
        await runMigrations(db);
        const signupRes = await signupPostHandler(
          makeReq(ctx, "/api/auth/signup", {
            method: "POST",
            body: {
              email: "tierscope@example.com",
              password: "correct-horse-battery",
              timezone: "UTC",
            },
          }),
        );
        expect(signupRes.status).toBe(201);
        const cookie = (signupRes.headers.get("set-cookie") ?? "").split(";")[0]!;
        const { csrfToken } = (await signupRes.json()) as { csrfToken: string };
        await bootstrapGetHandler(makeReq(ctx, "/api/bootstrap", { cookie }));

        const diag = await diagnosticPostHandler(
          makeReq(ctx, "/api/diagnostic", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: {
              action: "complete",
              skippedDomains: [],
              skipCoding: true,
              clientEventId: "ts-diag-1",
            },
          }),
        );
        expect(diag.status).toBe(200);

        const allowed = allowedSubskillsForTier(ctx.catalog.dag, "starter");
        const nodeTier = new Map<string, number>(
          ctx.catalog.dag.nodes.map((n) => [n.id, (n as unknown as { tier?: number }).tier ?? 0]),
        );
        const outsideScope = (items: Array<{ item_id: string; subskills: string[] }>) =>
          items.filter((item) => item.subskills.some((s) => !allowed.has(s)));

        const dayOne = (await (
          await planTodayGetHandler(makeReq(ctx, "/api/plan/today", { cookie }))
        ).json()) as TodayPayload;
        expect(dayOne.plan).not.toBeNull();
        expect(dayOne.plan!.items.length).toBeGreaterThan(0);
        expect(outsideScope(dayOne.plan!.items)).toEqual([]);

        nowMs = day1 + MS_PER_DAY;
        const dayTwo = (await (
          await planTodayGetHandler(makeReq(ctx, "/api/plan/today", { cookie }))
        ).json()) as TodayPayload;
        expect(dayTwo.reason).toBeUndefined();
        expect(dayTwo.plan).not.toBeNull();
        expect(dayTwo.plan!.items.length).toBeGreaterThan(0);

        const outside = outsideScope(dayTwo.plan!.items);
        expect(outside.map((i) => i.item_id)).toEqual([]);
        for (const item of dayTwo.plan!.items) {
          for (const subskill of item.subskills) {
            expect(nodeTier.get(subskill) ?? 0).toBeLessThanOrEqual(1);
          }
        }
      } finally {
        await db.close?.();
      }
    },
  );
});
