import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DELETE as accountDeleteHandler } from "../../src/app/api/account/route";
import { GET as exportGetHandler } from "../../src/app/api/account/export/route";
import { POST as attemptsPostHandler } from "../../src/app/api/attempts/route";
import { POST as judgeSubmitPostHandler } from "../../src/app/api/judge/submit/route";
import { POST as loginPostHandler } from "../../src/app/api/auth/login/route";
import { POST as logoutPostHandler } from "../../src/app/api/auth/logout/route";
import { GET as meGetHandler } from "../../src/app/api/auth/me/route";
import { POST as signupPostHandler } from "../../src/app/api/auth/signup/route";
import { GET as healthGetHandler } from "../../src/app/api/health/route";
import { POST as leetcodeSyncPostHandler } from "../../src/app/api/leetcode/sync/route";
import { GET as planTodayGetHandler } from "../../src/app/api/plan/today/route";
import { GET as profileGetHandler } from "../../src/app/api/profile/route";
import {
  GET as settingsGetHandler,
  PATCH as settingsPatchHandler,
} from "../../src/app/api/settings/route";
import {
  POST as timerPhasePostHandler,
  GET as timerPhaseGetHandler,
} from "../../src/app/api/timer/phase/route";
import {
  bindRequestContext,
  createAppContext,
  type AppContext,
} from "../../src/app/api/_lib/runtime";
import { createFileContentCatalog } from "../../src/infrastructure/adapters/content-catalog";
import { LeetCodeGraphQLAdapter } from "../../src/infrastructure/adapters/leetcode-adapter";
import { parseEnv } from "../../src/infrastructure/config/env";
import { createPgliteDb } from "../../src/infrastructure/db/client";
import { runMigrations } from "../../src/infrastructure/db/migrate";

function readFixture(name: string): unknown {
  return JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "tests", "fixtures", name), "utf8"),
  ) as unknown;
}

function makeReq(
  ctx: AppContext,
  urlPath: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
    csrf?: string;
    origin?: string;
    host?: string;
  } = {},
): Request {
  const headers = new Headers({
    origin: options.origin ?? "http://localhost:3000",
    host: options.host ?? "localhost:3000",
  });
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.csrf) headers.set("x-csrf-token", options.csrf);
  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
  }

  const init: RequestInit = {
    method: options.method ?? "GET",
    headers,
  };
  if (options.body !== undefined) {
    init.body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
  }
  const req = new Request(`http://localhost:3000${urlPath}`, init);
  return bindRequestContext(req, ctx);
}

function extractCookiePair(setCookieHeader: string | null): string {
  if (!setCookieHeader) throw new Error("Missing Set-Cookie header");
  return setCookieHeader.split(";")[0]!;
}

describe("API route handlers (/api/*)", () => {
  it(
    "enforces health, signup/login/logout session cookies, CSRF/Origin checks, Zod 400s, LeetCode fixture sync, export & delete",
    { timeout: 30_000 },
    async () => {
      const db = createPgliteDb();
      try {
        await runMigrations(db);
        let nowMs = 1_767_260_000_000;
        const catalog = createFileContentCatalog();
        const env = parseEnv({
          DATABASE_URL: "pglite://mem",
          APP_URL: "http://localhost:3000",
          COOKIE_SECURE: "false",
          ALLOW_SIGNUP: "true",
        });

        const leetcodeAdapter = new LeetCodeGraphQLAdapter({
          fetchFn: async () =>
            new Response(JSON.stringify(readFixture("leetcode-sync-success.json")), {
              status: 200,
              headers: { "content-type": "application/json" },
            }),
          retryDelayMs: 0,
        });

        const ctx = createAppContext({
          db,
          env,
          catalog,
          leetcodeAdapter,
          clock: { nowMs: () => nowMs },
        });

        // Health check
        const healthRes = await healthGetHandler(makeReq(ctx, "/api/health"));
        expect(healthRes.status).toBe(200);
        expect((await healthRes.json()) as { status: string }).toMatchObject({ status: "ok" });

        // Zod validation 400 on signup
        const badSignup = await signupPostHandler(
          makeReq(ctx, "/api/auth/signup", {
            method: "POST",
            body: { email: "not-an-email", password: "short" },
          }),
        );
        expect(badSignup.status).toBe(400);

        // Origin mismatch -> 403
        const badOriginSignup = await signupPostHandler(
          makeReq(ctx, "/api/auth/signup", {
            method: "POST",
            origin: "https://evil.example",
            body: { email: "a@example.com", password: "password-long-enough" },
          }),
        );
        expect(badOriginSignup.status).toBe(403);

        // Valid signup User A
        const signupA = await signupPostHandler(
          makeReq(ctx, "/api/auth/signup", {
            method: "POST",
            body: { email: "alice@example.com", password: "alice-password-123" },
          }),
        );
        expect(signupA.status).toBe(201);
        const cookieA = extractCookiePair(signupA.headers.get("set-cookie"));
        const bodyA = (await signupA.json()) as { userId: string; csrfToken: string };

        // Authenticated GET /api/auth/me
        const meA = await meGetHandler(makeReq(ctx, "/api/auth/me", { cookie: cookieA }));
        expect(meA.status).toBe(200);

        // Mutating route without CSRF token -> 403
        const missingCsrfRes = await settingsPatchHandler(
          makeReq(ctx, "/api/settings", {
            method: "PATCH",
            cookie: cookieA,
            body: { sprint_days: 20 },
          }),
        );
        expect(missingCsrfRes.status).toBe(403);

        // Valid settings PATCH
        const patchSettings = await settingsPatchHandler(
          makeReq(ctx, "/api/settings", {
            method: "PATCH",
            cookie: cookieA,
            csrf: bodyA.csrfToken,
            body: { sprint_days: 21, leetcode_username: "cadence_tester", target_language: "go" },
          }),
        );
        expect(patchSettings.status).toBe(200);
        const patchedJson = (await patchSettings.json()) as {
          profile: { sprint_days: number; target_language: string };
        };
        expect(patchedJson.profile.sprint_days).toBe(21);
        expect(patchedJson.profile.target_language).toBe("go");

        // Invalid timezone rejected cleanly
        const badTz = await settingsPatchHandler(
          makeReq(ctx, "/api/settings", {
            method: "PATCH",
            cookie: cookieA,
            csrf: bodyA.csrfToken,
            body: { timezone: "Invalid/Zone_123" },
          }),
        );
        expect(badTz.status).toBe(400);

        // Start timer session, log attempt, and sync LeetCode via fixture
        nowMs += 5_000;
        const timerPost = await timerPhasePostHandler(
          makeReq(ctx, "/api/timer/phase", {
            method: "POST",
            cookie: cookieA,
            csrf: bodyA.csrfToken,
            body: {
              sessionId: "api-sess-1",
              itemId: "dsa.two-sum",
              action: "phase_start",
              phase: "think",
              clientEventId: "api-tm-1",
            },
          }),
        );
        expect(timerPost.status).toBe(200);

        nowMs += 20_000;
        const activeSql = ctx.catalog.sqlDrills.find((d) => d.id === "sql.sf.active_users");
        const submitPost = await judgeSubmitPostHandler(
          makeReq(ctx, "/api/judge/submit", {
            method: "POST",
            cookie: cookieA,
            csrf: bodyA.csrfToken,
            body: {
              itemId: "sql.sf.active_users",
              language: "sql",
              code: activeSql!.reference_query,
              timerSessionId: "api-sess-1",
            },
          }),
        );
        expect(submitPost.status).toBe(200);

        const attemptPost = await attemptsPostHandler(
          makeReq(ctx, "/api/attempts", {
            method: "POST",
            cookie: cookieA,
            csrf: bodyA.csrfToken,
            body: {
              clientEventId: "api-att-1",
              itemId: "sql.sf.active_users",
              elapsedMinutes: 10,
            },
          }),
        );
        expect(attemptPost.status).toBe(200);

        nowMs += 5_000;
        const syncRes = await leetcodeSyncPostHandler(
          makeReq(ctx, "/api/leetcode/sync", {
            method: "POST",
            cookie: cookieA,
            csrf: bodyA.csrfToken,
            body: {},
          }),
        );
        expect(syncRes.status).toBe(200);
        const syncJson = (await syncRes.json()) as {
          synced: boolean;
          newlySynced: Array<{ slug: string; tier: string }>;
        };
        expect(syncJson.synced).toBe(true);
        expect(syncJson.newlySynced.map((s) => `${s.slug}:${s.tier}`)).toEqual([
          "two-sum:T2",
          "group-anagrams:T4",
        ]);

        // Signup User B and verify cross-tenant isolation through API endpoints
        nowMs += 5_000;
        const signupB = await signupPostHandler(
          makeReq(ctx, "/api/auth/signup", {
            method: "POST",
            body: { email: "bob@example.com", password: "bob-password-123" },
          }),
        );
        expect(signupB.status).toBe(201);
        const cookieB = extractCookiePair(signupB.headers.get("set-cookie"));

        const getTimerAsB = await timerPhaseGetHandler(
          makeReq(ctx, "/api/timer/phase?sessionId=api-sess-1", { cookie: cookieB }),
        );
        expect(getTimerAsB.status).toBe(404);

        const settingsB = await settingsGetHandler(
          makeReq(ctx, "/api/settings", { cookie: cookieB }),
        );
        expect(settingsB.status).toBe(200);
        const settingsBJson = (await settingsB.json()) as { profile: { sprint_days: number } };
        expect(settingsBJson.profile.sprint_days).toBe(15);

        // Profile, Plan Today & Account Export for Alice
        const profA = await profileGetHandler(makeReq(ctx, "/api/profile", { cookie: cookieA }));
        expect(profA.status).toBe(200);
        const todayA = await planTodayGetHandler(
          makeReq(ctx, "/api/plan/today", { cookie: cookieA }),
        );
        expect(todayA.status).toBe(200);
        const exportA = await exportGetHandler(
          makeReq(ctx, "/api/account/export", { cookie: cookieA }),
        );
        expect(exportA.status).toBe(200);
        const exportedJson = (await exportA.json()) as {
          telemetry_events: unknown[];
          profile: { email: string };
        };
        expect(exportedJson.profile.email).toBe("alice@example.com");
        expect(exportedJson.telemetry_events.length).toBeGreaterThanOrEqual(3);

        // Logout invalidates session, login creates fresh session, deleteAccount removes Alice
        const logoutRes = await logoutPostHandler(
          makeReq(ctx, "/api/auth/logout", {
            method: "POST",
            cookie: cookieA,
            csrf: bodyA.csrfToken,
          }),
        );
        expect(logoutRes.status).toBe(200);

        const meAfterLogout = await meGetHandler(makeReq(ctx, "/api/auth/me", { cookie: cookieA }));
        expect(meAfterLogout.status).toBe(401);

        const loginAgain = await loginPostHandler(
          makeReq(ctx, "/api/auth/login", {
            method: "POST",
            body: { email: "alice@example.com", password: "alice-password-123" },
          }),
        );
        expect(loginAgain.status).toBe(200);
        const cookieA2 = extractCookiePair(loginAgain.headers.get("set-cookie"));
        const bodyA2 = (await loginAgain.json()) as { csrfToken: string };

        const badLoopRes = await profileGetHandler(
          makeReq(ctx, "/api/profile?loopProfileId=does-not-exist", { cookie: cookieA2 }),
        );
        expect(badLoopRes.status).toBe(400);

        const delWrongPw = await accountDeleteHandler(
          makeReq(ctx, "/api/account", {
            method: "DELETE",
            cookie: cookieA2,
            csrf: bodyA2.csrfToken,
            body: { password: "wrong-password" },
          }),
        );
        expect(delWrongPw.status).toBe(401);

        const delRes = await accountDeleteHandler(
          makeReq(ctx, "/api/account", {
            method: "DELETE",
            cookie: cookieA2,
            csrf: bodyA2.csrfToken,
            body: { password: "alice-password-123" },
          }),
        );
        expect(delRes.status).toBe(200);

        const meAfterDelete = await meGetHandler(
          makeReq(ctx, "/api/auth/me", { cookie: cookieA2 }),
        );
        expect(meAfterDelete.status).toBe(401);
      } finally {
        await db.close();
      }
    },
  );
});
