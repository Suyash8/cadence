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
  plan: {
    local_date: string;
    closed: boolean;
    slipped: boolean;
    planned_minutes: number;
    items: Array<{ item_id: string; mandatory: boolean; completed: boolean }>;
  } | null;
  reason?: string;
}

/**
 * The common real path: nobody ever closes a day, every day ends with a full queue of unfinished
 * mandatory items. The workspace still has to have a plan every morning.
 */
describe("a learner who never closes a day", () => {
  it(
    "gets a fresh, non-empty plan every day for a week, with each abandoned day slipping once",
    { timeout: 120_000 },
    async () => {
      const db = createPgliteDb();
      const env = parseEnv({
        DATABASE_URL: "pglite://memory",
        ALLOW_SIGNUP: "true",
        NODE_ENV: "test",
        APP_ORIGIN: "http://localhost:3000",
        COOKIE_SECURE: "false",
        SESSION_SECRET: "never-close-secret-at-least-32-chars",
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
              email: "neverclose@example.com",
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
              clientEventId: "nc-diag-1",
            },
          }),
        );
        expect(diag.status).toBe(200);

        const repos = createPerUserRepositories(db);
        const seenDates: string[] = [];

        for (let day = 1; day <= 6; day += 1) {
          nowMs = day1 + (day - 1) * MS_PER_DAY;
          const res = await planTodayGetHandler(makeReq(ctx, "/api/plan/today", { cookie }));
          expect(res.status).toBe(200);
          const payload = (await res.json()) as TodayPayload;
          const expectedDate = `2026-01-0${day}`;

          expect(payload.localDate).toBe(expectedDate);
          expect(payload.reason).toBeUndefined();
          expect(payload.plan).not.toBeNull();
          expect(payload.plan!.local_date).toBe(expectedDate);
          // A throttled or recovery day still has work in it.
          expect(payload.plan!.items.length).toBeGreaterThan(0);
          expect(payload.plan!.planned_minutes).toBeGreaterThan(0);

          // Day one's queue is left untouched: every mandatory item unfinished.
          if (day === 1) {
            expect(payload.plan!.items.some((i) => i.mandatory)).toBe(true);
            expect(payload.plan!.items.every((i) => !i.completed)).toBe(true);
          }
          seenDates.push(expectedDate);

          const rows = (await repos.plans.listPlanDays(userId)).filter(
            (p) => p.local_date === expectedDate,
          );
          expect(rows).toHaveLength(1);
        }

        expect(seenDates).toEqual([
          "2026-01-01",
          "2026-01-02",
          "2026-01-03",
          "2026-01-04",
          "2026-01-05",
          "2026-01-06",
        ]);

        // Each abandoned day was closed on the next day's first load, and each slipped once.
        const plans = await repos.plans.listPlanDays(userId);
        const closed = plans.filter((p) => p.local_date !== "2026-01-06");
        expect(closed).toHaveLength(5);
        for (const plan of closed) {
          expect(plan.closed).toBe(true);
          expect(plan.slipped).toBe(true);
        }
        expect(plans.find((p) => p.local_date === "2026-01-06")!.closed).toBe(false);

        const snapshot = await repos.snapshot.getSnapshot(userId);
        expect(snapshot?.consecutiveSlips).toBe(5);
        expect(snapshot?.throttlePercent).toBe(40);
      } finally {
        await db.close?.();
      }
    },
  );
});
