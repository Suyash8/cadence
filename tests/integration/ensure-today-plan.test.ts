import { describe, expect, it } from "vitest";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { GET as bootstrapGetHandler } from "@/app/api/bootstrap/route";
import { POST as signupPostHandler } from "@/app/api/auth/signup/route";
import { POST as diagnosticPostHandler } from "@/app/api/diagnostic/route";
import { GET as planTodayGetHandler } from "@/app/api/plan/today/route";
import { MS_PER_DAY } from "@/domain/engine";
import { parseEnv } from "@/infrastructure/config/env";
import { createPgliteDb } from "@/infrastructure/db/client";
import { runMigrations } from "@/infrastructure/db/migrate";
import { createPerUserRepositories } from "@/infrastructure/repositories/registry";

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
  localDate: string;
  plan: { local_date: string; closed: boolean; items: unknown[] } | null;
  reason?: string;
}

describe("a new local day gets a plan", () => {
  it(
    "builds today's plan on the first /api/plan/today of the day, closes the day before it, and keeps date reads pure",
    { timeout: 90_000 },
    async () => {
      const db = createPgliteDb();
      const env = parseEnv({
        DATABASE_URL: "pglite://memory",
        ALLOW_SIGNUP: "true",
        NODE_ENV: "test",
        APP_ORIGIN: "http://localhost:3000",
        COOKIE_SECURE: "false",
        SESSION_SECRET: "ensure-today-secret-at-least-32-chars",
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
              email: "newday@example.com",
              password: "correct-horse-battery",
              timezone: "UTC",
            },
          }),
        );
        expect(signupRes.status).toBe(201);
        const cookie = (signupRes.headers.get("set-cookie") ?? "").split(";")[0]!;
        const { csrfToken } = (await signupRes.json()) as { csrfToken: string };
        const userId = (
          (await (
            await bootstrapGetHandler(makeReq(ctx, "/api/bootstrap", { cookie }))
          ).json()) as { userId: string }
        ).userId;

        const diag = await diagnosticPostHandler(
          makeReq(ctx, "/api/diagnostic", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: {
              action: "complete",
              skippedDomains: [],
              skipCoding: true,
              clientEventId: "nd-diag-1",
            },
          }),
        );
        expect(diag.status).toBe(200);

        const day1Plan = (await (
          await planTodayGetHandler(makeReq(ctx, "/api/plan/today", { cookie }))
        ).json()) as TodayPayload;
        expect(day1Plan.localDate).toBe("2026-01-01");
        expect(day1Plan.plan?.items.length).toBeGreaterThan(0);

        // Day 2, first request of the day: the plan is built on read.
        nowMs = day1 + MS_PER_DAY;
        const day2 = (await (
          await planTodayGetHandler(makeReq(ctx, "/api/plan/today", { cookie }))
        ).json()) as TodayPayload;
        expect(day2.localDate).toBe("2026-01-02");
        expect(day2.plan).not.toBeNull();
        expect(day2.plan?.items.length).toBeGreaterThan(0);
        expect(day2.plan?.local_date).toBe("2026-01-02");

        // The day before was closed on the way in, so slip accounting ran.
        const day1After = (await (
          await planTodayGetHandler(
            makeReq(ctx, "/api/plan/today?localDate=2026-01-01", { cookie }),
          )
        ).json()) as TodayPayload;
        expect(day1After.plan?.closed).toBe(true);

        // A date read stays pure: asking for a day with no plan builds nothing.
        const future = (await (
          await planTodayGetHandler(
            makeReq(ctx, "/api/plan/today?localDate=2026-01-09", { cookie }),
          )
        ).json()) as TodayPayload;
        expect(future.plan).toBeNull();
        expect(future.reason).toBe("no_plan_for_date");
        const repos = createPerUserRepositories(db);
        expect(await repos.plans.getPlanDay(userId, "2026-01-09")).toBeNull();

        // Bootstrap serves the same day without a second build.
        nowMs = day1 + 2 * MS_PER_DAY;
        const boot = (await (
          await bootstrapGetHandler(makeReq(ctx, "/api/bootstrap", { cookie }))
        ).json()) as {
          dashboard: { todayPlan: { localDate: string; plan: { items: unknown[] } | null } | null };
        };
        expect(boot.dashboard.todayPlan?.localDate).toBe("2026-01-03");
        expect(boot.dashboard.todayPlan?.plan?.items.length).toBeGreaterThan(0);
      } finally {
        await db.close?.();
      }
    },
  );

  it(
    "two concurrent loads of the same new day produce exactly one plan and one build event",
    { timeout: 90_000 },
    async () => {
      const db = createPgliteDb();
      const env = parseEnv({
        DATABASE_URL: "pglite://memory",
        ALLOW_SIGNUP: "true",
        NODE_ENV: "test",
        APP_ORIGIN: "http://localhost:3000",
        COOKIE_SECURE: "false",
        SESSION_SECRET: "ensure-race-secret-at-least-32-chars",
      });
      const day1 = 1_767_261_600_000;
      let nowMs = day1;
      const ctx = createAppContext({ db, env, clock: { nowMs: () => nowMs } });
      try {
        await runMigrations(db);
        const signupRes = await signupPostHandler(
          makeReq(ctx, "/api/auth/signup", {
            method: "POST",
            body: {
              email: "raceday@example.com",
              password: "correct-horse-battery",
              timezone: "UTC",
            },
          }),
        );
        const cookie = (signupRes.headers.get("set-cookie") ?? "").split(";")[0]!;
        const { csrfToken } = (await signupRes.json()) as { csrfToken: string };
        const userId = (
          (await (
            await bootstrapGetHandler(makeReq(ctx, "/api/bootstrap", { cookie }))
          ).json()) as { userId: string }
        ).userId;

        await diagnosticPostHandler(
          makeReq(ctx, "/api/diagnostic", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: {
              action: "complete",
              skippedDomains: [],
              skipCoding: true,
              clientEventId: "race-diag-1",
            },
          }),
        );

        nowMs = day1 + MS_PER_DAY;
        const [a, b] = await Promise.all([
          planTodayGetHandler(makeReq(ctx, "/api/plan/today", { cookie })),
          planTodayGetHandler(makeReq(ctx, "/api/plan/today", { cookie })),
        ]);
        expect(a.status).toBe(200);
        expect(b.status).toBe(200);
        const aJson = (await a.json()) as TodayPayload;
        const bJson = (await b.json()) as TodayPayload;
        expect(aJson.plan?.local_date).toBe("2026-01-02");
        expect(bJson.plan?.local_date).toBe("2026-01-02");

        const repos = createPerUserRepositories(db);
        const plans = await repos.plans.listPlanDays(userId);
        expect(plans.filter((p) => p.local_date === "2026-01-02")).toHaveLength(1);
        const events = await repos.telemetry.listEventsByType(userId, "plan_build");
        expect(events.filter((e) => e.clientEventId === "ensure_plan:2026-01-02")).toHaveLength(1);
      } finally {
        await db.close?.();
      }
    },
  );
});
