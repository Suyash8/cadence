import { describe, expect, it } from "vitest";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { POST as attemptsPostHandler } from "@/app/api/attempts/route";
import { POST as signupPostHandler } from "@/app/api/auth/signup/route";
import { GET as bootstrapGetHandler } from "@/app/api/bootstrap/route";
import { POST as diagnosticPostHandler } from "@/app/api/diagnostic/route";
import { POST as judgeSubmitPostHandler } from "@/app/api/judge/submit/route";
import { parseEnv } from "@/infrastructure/config/env";
import { createPgliteDb } from "@/infrastructure/db/client";
import { runMigrations } from "@/infrastructure/db/migrate";
import { userEntitlements } from "@/infrastructure/db/schema";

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

describe("Item 9A: Universal daily drill counter across tiers", () => {
  it("increments drillsToday on Pro for each fresh attempt, leaves it unchanged on replay, and caps Starter at 3/day with 402 DAILY_DRILL_LIMIT", async () => {
    const db = createPgliteDb();
    await runMigrations(db);
    const env = parseEnv({
      DATABASE_URL: "pglite://memory",
      ALLOW_SIGNUP: "true",
      NODE_ENV: "test",
      APP_ORIGIN: "http://localhost:3000",
      COOKIE_SECURE: "false",
      SESSION_SECRET: "drill-counter-secret-at-least-32-chars",
    });
    const ctx = createAppContext({ db, env });

    try {
      const sqlItemId = ctx.catalog.sqlDrills[0]!.id;
      // The Starter half has to use a drill a Starter can actually open. sqlDrills[0] sits on a
      // tier-1 node outside the ten-node preview window, so it 402s on ENTITLEMENT_REQUIRED before
      // the daily cap is ever reached. This one maps to a foundation node.
      const starterItemId = ctx.catalog.sqlDrills.find(
        (d) => d.id === "sql.found.select_where_null",
      )!.id;

      // Helper to submit a Core CS/SQL self-check so judge_submissions exists (works on both 9A and 1B)
      const submitOne = async (cookie: string, csrf: string, itemId: string) => {
        const res = await judgeSubmitPostHandler(
          makeReq(ctx, "/api/judge/submit", {
            method: "POST",
            cookie,
            csrf,
            body: {
              itemId,
              language: "sql",
              code: "SELECT 1;",
              selfReportedPassed: true,
            },
          }),
        );
        expect(res.status).toBe(200);
      };

      const logOne = async (cookie: string, csrf: string, clientEventId: string, itemId: string) =>
        attemptsPostHandler(
          makeReq(ctx, "/api/attempts", {
            method: "POST",
            cookie,
            csrf,
            body: { clientEventId, itemId, elapsedMinutes: 5 },
          }),
        );

      const getDrillsToday = async (cookie: string) => {
        const res = await bootstrapGetHandler(makeReq(ctx, "/api/bootstrap", { cookie }));
        expect(res.status).toBe(200);
        const json = (await res.json()) as {
          entitlementSummary: { drillsToday: number };
        };
        return json.entitlementSummary.drillsToday;
      };

      // --- PRO ACCOUNT ---
      const proSignup = await signupPostHandler(
        makeReq(ctx, "/api/auth/signup", {
          method: "POST",
          body: {
            email: "pro-drill@example.com",
            password: "correct-horse-battery",
            timezone: "UTC",
          },
        }),
      );
      expect(proSignup.status).toBe(201);
      const proCookie = (proSignup.headers.get("set-cookie") ?? "").split(";")[0]!;
      const { csrfToken: proCsrf, userId: proUserId } = (await proSignup.json()) as {
        csrfToken: string;
        userId: string;
      };
      await diagnosticPostHandler(
        makeReq(ctx, "/api/diagnostic", {
          method: "POST",
          cookie: proCookie,
          csrf: proCsrf,
          body: {
            action: "complete",
            skippedDomains: ["core_cs"],
            skipCoding: true,
            clientEventId: "pro-diag",
          },
        }),
      );
      await ctx.db.orm
        .insert(userEntitlements)
        .values({
          userId: proUserId,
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
          set: { tier: "pro", status: "active", aiGenerationsLimit: 40 },
        });

      for (const expected of [1, 2, 3]) {
        await submitOne(proCookie, proCsrf, sqlItemId);
        const attRes = await logOne(proCookie, proCsrf, `pro-att-${expected}`, sqlItemId);
        expect(attRes.status).toBe(200);
        expect(await getDrillsToday(proCookie)).toBe(expected);
      }

      // Replay first attempt clientEventId -> counter stays at 3
      const replayRes = await logOne(proCookie, proCsrf, "pro-att-1", sqlItemId);
      expect(replayRes.status).toBe(200);
      expect(((await replayRes.json()) as { duplicate: boolean }).duplicate).toBe(true);
      expect(await getDrillsToday(proCookie)).toBe(3);

      // --- STARTER ACCOUNT ---
      const starterSignup = await signupPostHandler(
        makeReq(ctx, "/api/auth/signup", {
          method: "POST",
          body: {
            email: "starter-drill@example.com",
            password: "correct-horse-battery",
            timezone: "UTC",
          },
        }),
      );
      expect(starterSignup.status).toBe(201);
      const starterCookie = (starterSignup.headers.get("set-cookie") ?? "").split(";")[0]!;
      const { csrfToken: starterCsrf } = (await starterSignup.json()) as { csrfToken: string };
      await diagnosticPostHandler(
        makeReq(ctx, "/api/diagnostic", {
          method: "POST",
          cookie: starterCookie,
          csrf: starterCsrf,
          body: {
            action: "complete",
            skippedDomains: ["core_cs"],
            skipCoding: true,
            clientEventId: "st-diag",
          },
        }),
      );

      for (const n of [1, 2, 3]) {
        await submitOne(starterCookie, starterCsrf, starterItemId);
        const attRes = await logOne(starterCookie, starterCsrf, `st-att-${n}`, starterItemId);
        expect(attRes.status).toBe(200);
      }
      expect(await getDrillsToday(starterCookie)).toBe(3);

      await submitOne(starterCookie, starterCsrf, starterItemId);
      const fourthRes = await logOne(starterCookie, starterCsrf, "st-att-4", starterItemId);
      expect(fourthRes.status).toBe(402);
      const fourthJson = (await fourthRes.json()) as { code: string };
      expect(fourthJson.code).toBe("DAILY_DRILL_LIMIT");
      expect(await getDrillsToday(starterCookie)).toBe(3);
    } finally {
      await db.close();
    }
  }, 60_000);
});
