import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { POST as attemptsPostHandler } from "../../src/app/api/attempts/route";
import { POST as judgeSubmitPostHandler } from "../../src/app/api/judge/submit/route";
import { POST as signupPostHandler } from "../../src/app/api/auth/signup/route";
import { POST as bridgeCompilePostHandler } from "../../src/app/api/bridge/compile/route";
import { POST as bridgeImportPostHandler } from "../../src/app/api/bridge/import/route";
import { GET as practiceGetHandler } from "../../src/app/api/practice/route";
import {
  bindRequestContext,
  createAppContext,
  type AppContext,
} from "../../src/app/api/_lib/runtime";
import {
  runSqlDrillQuery,
  type SqlDrillSpec,
  type SqlExecutor,
} from "../../src/app/_components/sql-runner-utils";
import { createFileContentCatalog } from "../../src/infrastructure/adapters/content-catalog";
import { parseEnv } from "../../src/infrastructure/config/env";
import { createPgliteDb } from "../../src/infrastructure/db/client";
import { runMigrations } from "../../src/infrastructure/db/migrate";

function makeReq(
  ctx: AppContext,
  urlPath: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
    csrf?: string;
  } = {},
): Request {
  const headers = new Headers({
    origin: "http://localhost:3000",
    host: "localhost:3000",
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

describe("In-browser PGlite SQL runner, /api/practice & Bridge import preview", () => {
  it("verifies order-sensitive and order-insensitive SQL drills in PGlite and recovers from syntax errors", async () => {
    const client = new PGlite();
    try {
      const executor = client as unknown as SqlExecutor;
      const catalog = createFileContentCatalog();

      const orderedDrill = catalog.sqlDrills.find((d) => d.id === "sql.sf.active_users");
      const secondDrill = catalog.sqlDrills.find((d) => d.id === "sql.jn.inner_orders");
      expect(orderedDrill).toBeDefined();
      expect(secondDrill).toBeDefined();

      // 1. Order-sensitive reference query passes
      const passRes = await runSqlDrillQuery(
        executor,
        orderedDrill!,
        orderedDrill!.reference_query,
      );
      expect(passRes.ok).toBe(true);
      if (passRes.ok) {
        expect(passRes.matched).toBe(true);
        expect(passRes.actualCount).toBe(orderedDrill!.expected_rows.length);
        expect(passRes.firstMismatch).toBeNull();
      }

      // 2. Reversed order fails on order_sensitive: true drill
      const wrongOrderSql =
        "SELECT id, email FROM users WHERE plan = 'pro' AND active = true ORDER BY id DESC;";
      const orderMismatchRes = await runSqlDrillQuery(executor, orderedDrill!, wrongOrderSql);
      expect(orderMismatchRes.ok).toBe(true);
      if (orderMismatchRes.ok) {
        expect(orderMismatchRes.matched).toBe(false);
        expect(orderMismatchRes.firstMismatch).toBeTruthy();
      }

      // 3. Reversed order passes on order_sensitive: false variant
      const unorderedDrill: SqlDrillSpec = {
        ...orderedDrill!,
        order_sensitive: false,
      };
      const unorderedPass = await runSqlDrillQuery(executor, unorderedDrill, wrongOrderSql);
      expect(unorderedPass.ok).toBe(true);
      if (unorderedPass.ok) {
        expect(unorderedPass.matched).toBe(true);
        expect(unorderedPass.firstMismatch).toBeNull();
      }

      // 4. Syntax error returns ok: false without poisoning subsequent drills
      const syntaxErrRes = await runSqlDrillQuery(
        executor,
        orderedDrill!,
        "SELEC broken syntax FROM;",
      );
      expect(syntaxErrRes.ok).toBe(false);
      if (!syntaxErrRes.ok) {
        expect(syntaxErrRes.error.length).toBeGreaterThan(0);
      }

      const recoverRes = await runSqlDrillQuery(
        executor,
        secondDrill!,
        secondDrill!.reference_query,
      );
      expect(recoverRes.ok).toBe(true);
      if (recoverRes.ok) {
        expect(recoverRes.matched).toBe(true);
      }
    } finally {
      await client.close();
    }
  });

  it(
    "enforces tenant isolation on /api/practice, computes FSRS due items, and validates bridge bundle dry-run/commit",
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

        let seq = 0;
        const ctx = createAppContext({
          db,
          env,
          catalog,
          clock: { nowMs: () => nowMs },
          idGen: { nextId: () => `ui-p2-${++seq}` },
        });

        const signupARes = await signupPostHandler(
          makeReq(ctx, "/api/auth/signup", {
            method: "POST",
            body: { email: "practice-a@example.com", password: "password-a-123", timezone: "UTC" },
          }),
        );
        expect(signupARes.status).toBe(201);
        const cookieA = extractCookiePair(signupARes.headers.get("set-cookie"));
        const csrfA = ((await signupARes.json()) as { csrfToken: string }).csrfToken;

        const signupBRes = await signupPostHandler(
          makeReq(ctx, "/api/auth/signup", {
            method: "POST",
            body: { email: "practice-b@example.com", password: "password-b-123", timezone: "UTC" },
          }),
        );
        expect(signupBRes.status).toBe(201);
        const cookieB = extractCookiePair(signupBRes.headers.get("set-cookie"));

        // Both fixtures move to Pro. This test is about tenant isolation, FSRS due-dating and the
        // bridge bundle, and it drives them through real SQL drills. Starter now only reaches ten
        // preview nodes, and sql.jn.* and sql.sf.active_users are outside that window, so a Starter
        // fixture would 402 on the second logged drill and the isolation assertions would never run.
        // The gate itself is covered by attempt-tier-scope and plan-tier-scope.
        await db.execSql(
          `INSERT INTO user_entitlements (user_id, tier, status, updated_at)
           SELECT id, 'pro', 'active', 0 FROM users
           ON CONFLICT (user_id) DO UPDATE SET tier = 'pro'`,
        );

        // User A submits a failing SQL query and logs the attempt
        const failSub = await judgeSubmitPostHandler(
          makeReq(ctx, "/api/judge/submit", {
            method: "POST",
            cookie: cookieA,
            csrf: csrfA,
            body: {
              itemId: "sql.jn.left_anti_never_ordered",
              language: "sql",
              code: "SELECT 1 AS wrong_col;",
            },
          }),
        );
        expect(failSub.status).toBe(200);

        const failRes = await attemptsPostHandler(
          makeReq(ctx, "/api/attempts", {
            method: "POST",
            cookie: cookieA,
            csrf: csrfA,
            body: {
              clientEventId: "att-fail-sql",
              itemId: "sql.jn.left_anti_never_ordered",
              elapsedMinutes: 12,
              failureTags: ["sql_join_logic"],
              patternCorrect: false,
            },
          }),
        );
        expect(failRes.status).toBe(200);

        // User A submits the passing reference SQL query and logs the attempt
        const activeUsersDrill = ctx.catalog.sqlDrills.find((d) => d.id === "sql.sf.active_users");
        expect(activeUsersDrill).toBeDefined();
        const passSub = await judgeSubmitPostHandler(
          makeReq(ctx, "/api/judge/submit", {
            method: "POST",
            cookie: cookieA,
            csrf: csrfA,
            body: {
              itemId: "sql.sf.active_users",
              language: "sql",
              code: activeUsersDrill!.reference_query,
            },
          }),
        );
        expect(passSub.status).toBe(200);

        const passRes = await attemptsPostHandler(
          makeReq(ctx, "/api/attempts", {
            method: "POST",
            cookie: cookieA,
            csrf: csrfA,
            body: {
              clientEventId: "att-pass-sql",
              itemId: "sql.sf.active_users",
              elapsedMinutes: 6,
            },
          }),
        );
        expect(passRes.status).toBe(200);

        // Advance clock by 10 days (within 30-day session lifetime) so reviewed cards drop below R < 0.85
        nowMs += 10 * 86_400_000;

        const practiceARes = await practiceGetHandler(
          makeReq(ctx, "/api/practice", { cookie: cookieA }),
        );
        expect(practiceARes.status).toBe(200);
        const practiceA = (await practiceARes.json()) as {
          mistakes: Array<{ item_id: string; failure_tags: string[] }>;
          dueRecallItems: Array<{ item_id: string; retrievability: number }>;
          reviewedCards: Array<{ item_id: string }>;
          stats: { mistakeCount: number; dueCount: number; reviewedCount: number };
        };
        expect(practiceA.stats.mistakeCount).toBe(1);
        expect(practiceA.mistakes[0]?.item_id).toBe("sql.jn.left_anti_never_ordered");
        expect(practiceA.mistakes[0]?.failure_tags).toContain("sql_join_logic");
        expect(practiceA.stats.reviewedCount).toBe(2);
        expect(practiceA.stats.dueCount).toBeGreaterThanOrEqual(1);

        // User B must be strictly isolated
        const practiceBRes = await practiceGetHandler(
          makeReq(ctx, "/api/practice", { cookie: cookieB }),
        );
        expect(practiceBRes.status).toBe(200);
        const practiceB = (await practiceBRes.json()) as {
          mistakes: unknown[];
          dueRecallItems: unknown[];
          reviewedCards: unknown[];
        };
        expect(practiceB.mistakes).toHaveLength(0);
        expect(practiceB.dueRecallItems).toHaveLength(0);
        expect(practiceB.reviewedCards).toHaveLength(0);

        // Compile bridge prompt & validate dry-run error vs valid preview
        const compileRes = await bridgeCompilePostHandler(
          makeReq(ctx, "/api/bridge/compile", {
            method: "POST",
            cookie: cookieA,
            csrf: csrfA,
            body: { topicQuery: "fenwick tree" },
          }),
        );
        expect(compileRes.status).toBe(200);
        const compiled = (await compileRes.json()) as {
          request: { prompt_id: string };
          prompt: string;
        };

        const badDryRun = await bridgeImportPostHandler(
          makeReq(ctx, "/api/bridge/import", {
            method: "POST",
            cookie: cookieA,
            csrf: csrfA,
            body: {
              mode: "dry_run",
              payloadJson: JSON.stringify({
                prompt_id: compiled.request.prompt_id,
                items: [
                  {
                    id: "bad.item",
                    domain: "dsa",
                    title: "Bad Score Injection",
                    url: "http://insecure.example.com/p",
                    subskills: ["ah.frequency_maps"],
                    archetype: "test",
                    difficulty_elo: 1400,
                    par_minutes: 20,
                    tags: ["test"],
                    elo: 2000,
                  },
                ],
              }),
            },
          }),
        );
        expect(badDryRun.status).toBe(400);
        const badJson = (await badDryRun.json()) as { ok: boolean; errors: string[] };
        expect(badJson.ok).toBe(false);
        expect(badJson.errors.length).toBeGreaterThan(0);

        const validDryRun = await bridgeImportPostHandler(
          makeReq(ctx, "/api/bridge/import", {
            method: "POST",
            cookie: cookieA,
            csrf: csrfA,
            body: {
              mode: "dry_run",
              payloadJson: JSON.stringify({
                prompt_id: compiled.request.prompt_id,
                nodes: [
                  {
                    id: "user.fenwick",
                    name: "Fenwick Tree",
                    domain: "dsa",
                    category: "Trees",
                    prerequisites: ["ah.prefix_sums"],
                    aliases: ["bit", "binary indexed tree"],
                  },
                ],
                edges: [],
                items: [
                  {
                    id: "user.fenwick_1",
                    domain: "dsa",
                    title: "Range Sum Query Mutable",
                    url: "https://leetcode.com/problems/range-sum-query-mutable/",
                    subskills: ["user.fenwick"],
                    archetype: "fenwick",
                    difficulty_elo: 1650,
                    par_minutes: 30,
                    tags: ["fenwick"],
                  },
                ],
                cards: [],
                plan_hints: [],
              }),
            },
          }),
        );
        expect(validDryRun.status).toBe(200);
        const previewJson = (await validDryRun.json()) as {
          ok: boolean;
          diffPreview: { added_nodes: string[]; added_items: string[] };
        };
        expect(previewJson.ok).toBe(true);
        expect(previewJson.diffPreview.added_nodes).toEqual(["user.fenwick"]);
        expect(previewJson.diffPreview.added_items).toEqual(["user.fenwick_1"]);
      } finally {
        await db.close();
      }
    },
  );
});
