import { describe, expect, it } from "vitest";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { GET as bootstrapGetHandler } from "@/app/api/bootstrap/route";
import { POST as signupPostHandler } from "@/app/api/auth/signup/route";
import { POST as diagnosticPostHandler } from "@/app/api/diagnostic/route";
import { GET as planTodayGetHandler } from "@/app/api/plan/today/route";
import { PATCH as settingsPatchHandler } from "@/app/api/settings/route";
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
  plan: {
    day_number: number;
    phase: "sprint" | "maintenance";
    planned_minutes: number;
    items: Array<{ item_id: string; completed: boolean }>;
  } | null;
}

describe("changing the sprint length", () => {
  it(
    "refuses a length that ends the sprint in the past and rebuilds today's plan when it moves",
    { timeout: 90_000 },
    async () => {
      const db = createPgliteDb();
      const env = parseEnv({
        DATABASE_URL: "pglite://memory",
        ALLOW_SIGNUP: "true",
        NODE_ENV: "test",
        APP_ORIGIN: "http://localhost:3000",
        COOKIE_SECURE: "false",
        SESSION_SECRET: "sprint-settings-secret-at-least-32-c",
      });
      const nowMs = 1_767_261_600_000; // 2026-01-01T10:00:00Z
      const ctx = createAppContext({ db, env, clock: { nowMs: () => nowMs } });
      try {
        await runMigrations(db);
        const signupRes = await signupPostHandler(
          makeReq(ctx, "/api/auth/signup", {
            method: "POST",
            body: {
              email: "sprintdays@example.com",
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
              clientEventId: "sd-diag-1",
            },
          }),
        );
        expect(diag.status).toBe(200);

        const first = (await (
          await planTodayGetHandler(makeReq(ctx, "/api/plan/today", { cookie }))
        ).json()) as TodayPayload;
        expect(first.plan?.phase).toBe("sprint");

        // Put the learner on day 16 of a 15-day sprint: the sprint is over, and today's stored plan
        // still carries the maintenance phase and the smaller budget.
        const repos = createPerUserRepositories(db);
        const plans = await repos.plans.listPlanDays(userId);
        const today = plans[0]!;
        await repos.plans.upsertPlanDay(userId, {
          ...today,
          day_number: 16,
          phase: "maintenance",
          planned_minutes: Math.min(60, today.planned_minutes),
        });
        const snapshot = await repos.snapshot.getSnapshot(userId);
        expect(snapshot).not.toBeNull();
        await repos.snapshot.upsertSnapshot(userId, { ...snapshot!, sprintDayCounter: 16 });

        // Ending the sprint in the past is refused.
        const tooShort = await settingsPatchHandler(
          makeReq(ctx, "/api/settings", {
            method: "PATCH",
            cookie,
            csrf: csrfToken,
            body: { sprint_days: 12 },
          }),
        );
        expect(tooShort.status).toBe(400);
        const tooShortBody = (await tooShort.json()) as {
          code?: string;
          earliestAllowed?: number;
          elapsedDays?: number;
        };
        expect(tooShortBody.code).toBe("SPRINT_DAYS_TOO_LOW");
        expect(tooShortBody.elapsedDays).toBe(16);
        expect(tooShortBody.earliestAllowed).toBe(17);

        // Lengthening it back over the elapsed day count is allowed, and today's plan is rebuilt so
        // the page and the setting agree immediately.
        const longer = await settingsPatchHandler(
          makeReq(ctx, "/api/settings", {
            method: "PATCH",
            cookie,
            csrf: csrfToken,
            body: { sprint_days: 30 },
          }),
        );
        expect(longer.status).toBe(200);

        const after = (await (
          await planTodayGetHandler(makeReq(ctx, "/api/plan/today", { cookie }))
        ).json()) as TodayPayload;
        expect(after.plan?.phase).toBe("sprint");
        expect(after.plan?.day_number).toBe(16);
        expect(after.plan!.planned_minutes).toBeGreaterThan(60);
        expect(after.plan!.planned_minutes).toBeLessThanOrEqual(120);
        expect(after.plan!.items.length).toBeGreaterThan(0);
      } finally {
        await db.close?.();
      }
    },
  );
});
