import { describe, expect, it } from "vitest";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { POST as attemptsPostHandler } from "@/app/api/attempts/route";
import { POST as signupPostHandler } from "@/app/api/auth/signup/route";
import { GET as bootstrapGetHandler } from "@/app/api/bootstrap/route";
import { POST as diagnosticPostHandler } from "@/app/api/diagnostic/route";
import { POST as judgeSubmitPostHandler } from "@/app/api/judge/submit/route";
import { GET as planTodayGetHandler } from "@/app/api/plan/today/route";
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

describe("Item 6: Plan order stability across attempts and bootstrap", () => {
  it("keeps item_id order and position identical after grading item 0, and bootstrap serves the updated plan", async () => {
    const db = createPgliteDb();
    await runMigrations(db);
    const env = parseEnv({
      DATABASE_URL: "pglite://memory",
      ALLOW_SIGNUP: "true",
      NODE_ENV: "test",
      APP_ORIGIN: "http://localhost:3000",
      COOKIE_SECURE: "false",
      SESSION_SECRET: "plan-stability-secret-at-least-32-chars",
    });
    const ctx = createAppContext({ db, env });

    try {
      const signupRes = await signupPostHandler(
        makeReq(ctx, "/api/auth/signup", {
          method: "POST",
          body: {
            email: "planstab@example.com",
            password: "correct-horse-battery",
            timezone: "UTC",
          },
        }),
      );
      expect(signupRes.status).toBe(201);
      const cookie = (signupRes.headers.get("set-cookie") ?? "").split(";")[0]!;
      const { csrfToken } = (await signupRes.json()) as { csrfToken: string };

      const diagRes = await diagnosticPostHandler(
        makeReq(ctx, "/api/diagnostic", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: {
            action: "complete",
            skippedDomains: [],
            skipCoding: true,
            clientEventId: "ps-diag-1",
          },
        }),
      );
      expect(diagRes.status).toBe(200);

      const beforeRes = await planTodayGetHandler(makeReq(ctx, "/api/plan/today", { cookie }));
      expect(beforeRes.status).toBe(200);
      const beforeJson = (await beforeRes.json()) as {
        localDate: string;
        plan: { items: Array<{ item_id: string; position: number; completed: boolean }> };
      };
      const beforeIds = beforeJson.plan.items.map((i) => i.item_id);
      const beforePos = beforeJson.plan.items.map((i) => i.position);
      expect(beforePos).toEqual(beforeIds.map((_, idx) => idx));

      // Pick a SQL or Core CS item at position 0 (or first available SQL/Core CS item) to log a solved attempt
      const target =
        beforeJson.plan.items.find(
          (i) => i.item_id.startsWith("sql.") || i.item_id.startsWith("cs."),
        ) ?? beforeJson.plan.items[0]!;
      const isSql = target.item_id.startsWith("sql.");
      const isCs = target.item_id.startsWith("cs.");
      if (isSql || isCs) {
        const subRes = await judgeSubmitPostHandler(
          makeReq(ctx, "/api/judge/submit", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: {
              itemId: target.item_id,
              language: isSql ? "sql" : "core_cs",
              code: isSql ? "SELECT 1;" : "self-check",
              selfReportedPassed: true,
            },
          }),
        );
        expect(subRes.status).toBe(200);
      }

      const attRes = await attemptsPostHandler(
        makeReq(ctx, "/api/attempts", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: { clientEventId: "ps-att-1", itemId: target.item_id, elapsedMinutes: 5 },
        }),
      );
      expect(attRes.status).toBe(200);

      const afterRes = await planTodayGetHandler(makeReq(ctx, "/api/plan/today", { cookie }));
      expect(afterRes.status).toBe(200);
      const afterJson = (await afterRes.json()) as {
        localDate: string;
        plan: { items: Array<{ item_id: string; position: number; completed: boolean }> };
      };
      expect(afterJson.plan.items.map((i) => i.item_id)).toEqual(beforeIds);
      expect(afterJson.plan.items.map((i) => i.position)).toEqual(beforePos);

      for (let i = 0; i < beforeIds.length; i += 1) {
        if (beforeIds[i] === target.item_id) {
          // "SELECT 1" is a wrong answer, so only a self-checked card finishes here.
          expect(afterJson.plan.items[i]!.completed).toBe(isCs);
        } else {
          expect(afterJson.plan.items[i]!.completed).toBe(beforeJson.plan.items[i]!.completed);
        }
      }

      const bootRes = await bootstrapGetHandler(makeReq(ctx, "/api/bootstrap", { cookie }));
      expect(bootRes.status).toBe(200);
      const bootJson = (await bootRes.json()) as {
        dashboard: {
          todayPlan: {
            localDate: string;
            plan: { items: Array<{ item_id: string; position: number; completed: boolean }> };
          } | null;
        };
      };
      expect(bootJson.dashboard.todayPlan).not.toBeNull();
      expect(bootJson.dashboard.todayPlan!.localDate).toBe(afterJson.localDate);
      expect(bootJson.dashboard.todayPlan!.plan.items.map((i) => i.item_id)).toEqual(beforeIds);
      expect(bootJson.dashboard.todayPlan!.plan.items.map((i) => i.completed)).toEqual(
        afterJson.plan.items.map((i) => i.completed),
      );
    } finally {
      await db.close();
    }
  }, 30_000);
});
