import { afterEach, describe, expect, it } from "vitest";
import {
  bindRequestContext,
  createAppContext,
  type AppContext,
} from "../../src/app/api/_lib/runtime";
import { POST as signupPostHandler } from "../../src/app/api/auth/signup/route";
import { GET as catalogGetHandler } from "../../src/app/api/catalog/route";
import { POST as diagnosticPostHandler } from "../../src/app/api/diagnostic/route";
import { POST as judgeSubmitPostHandler } from "../../src/app/api/judge/submit/route";
import { canAccessNodeTier } from "../../src/domain/engine/entitlements";
import { parseEnv } from "../../src/infrastructure/config/env";
import { createPgliteDb } from "../../src/infrastructure/db/client";
import { runMigrations } from "../../src/infrastructure/db/migrate";
import { probeJudgeBackend } from "../../src/infrastructure/sandbox/server-judge";

function makeReq(
  ctx: AppContext,
  urlPath: string,
  options: { method?: string; cookie?: string; csrf?: string; body?: unknown } = {},
): Request {
  const headers = new Headers({ origin: "http://localhost:3000" });
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.csrf) headers.set("x-csrf-token", options.csrf);
  if (options.body !== undefined) headers.set("content-type", "application/json");
  const req = new Request(`http://localhost:3000${urlPath}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  return bindRequestContext(req, ctx);
}

describe("Block 3: Env-driven judge backend, 120-node coverage, planner entitlement & SQL Starter access", () => {
  const savedBackend = process.env.JUDGE_BACKEND;
  const savedPiston = process.env.PISTON_URL;

  afterEach(() => {
    if (savedBackend === undefined) delete process.env.JUDGE_BACKEND;
    else process.env.JUDGE_BACKEND = savedBackend;
    if (savedPiston === undefined) delete process.env.PISTON_URL;
    else process.env.PISTON_URL = savedPiston;
  });

  it("enforces disabled judge backend (no host python3 fallback), Starter plan tier filtering, SQL prompt/schema readability, and 120-node coverage", async () => {
    process.env.JUDGE_BACKEND = "disabled";
    delete process.env.PISTON_URL;

    const probe = await probeJudgeBackend(process.env);
    expect(probe).toEqual({
      backend: "disabled",
      configured: false,
      reachable: false,
      availableLanguages: [],
    });

    const db = createPgliteDb();
    await runMigrations(db);
    const env = parseEnv({
      DATABASE_URL: "pglite://memory",
      ALLOW_SIGNUP: "true",
      NODE_ENV: "test",
      APP_ORIGIN: "http://localhost:3000",
      COOKIE_SECURE: "false",
    });
    const ctx = createAppContext({ db, env });

    try {
      const signupRes = await signupPostHandler(
        makeReq(ctx, "/api/auth/signup", {
          method: "POST",
          body: { email: "block3@example.com", password: "correct-horse-battery", timezone: "UTC" },
        }),
      );
      expect(signupRes.status).toBe(201);
      const cookie = (signupRes.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
      const { csrfToken } = (await signupRes.json()) as { csrfToken: string };

      // 3.1: Disabled judge backend returns honest 503 SANDBOX_NOT_CONFIGURED (never runs host python3)
      const subRes = await judgeSubmitPostHandler(
        makeReq(ctx, "/api/judge/submit", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: {
            itemId: "dsa.two-sum",
            language: "python",
            code: "def two_sum(a,b): return [0,1]",
          },
        }),
      );
      expect(subRes.status).toBe(503);
      expect(((await subRes.json()) as { code: string }).code).toBe("SANDBOX_NOT_CONFIGURED");

      // 3.4: Fresh Starter diagnostic plan contains NO items above Starter's allowed tier
      const completeRes = await diagnosticPostHandler(
        makeReq(ctx, "/api/diagnostic", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: {
            action: "complete",
            skippedDomains: [],
            skipCoding: true,
            clientEventId: "b3-comp-1",
          },
        }),
      );
      expect(completeRes.status).toBe(200);
      const completeJson = (await completeRes.json()) as {
        plan: { items: Array<{ item_id: string; subskills: string[] }> };
      };
      const allowedStarter = new Set<string>();
      let preview = 0;
      for (const n of ctx.catalog.dag.nodes) {
        const tier = (n as unknown as { tier?: number }).tier ?? 0;
        const isPrev = tier === 1 && preview < 10;
        if (tier === 1) preview += 1;
        if (canAccessNodeTier("starter", tier, isPrev)) allowedStarter.add(n.id);
      }
      for (const item of completeJson.plan.items) {
        if (item.subskills.length > 0) {
          expect(item.subskills.some((s) => allowedStarter.has(s))).toBe(true);
        }
      }

      // 3.3 + 3.6: Catalog covers all 120 DAG nodes & Starter SQL drills keep prompt + schema readable
      const catRes = await catalogGetHandler(makeReq(ctx, "/api/catalog", { cookie }));
      expect(catRes.status).toBe(200);
      const cat = (await catRes.json()) as {
        dagNodes: Array<{ id: string }>;
        items: Array<{ subskills: string[] }>;
        sqlDrills: Array<{
          id: string;
          subskills: string[];
          prompt: string;
          schema_sql: string;
          locked?: boolean;
          reference_query: string;
        }>;
        coreCsCards: Array<{ subskill_id: string }>;
      };
      const covered = new Set<string>();
      for (const i of cat.items) for (const s of i.subskills) covered.add(s);
      for (const d of cat.sqlDrills) for (const s of d.subskills) covered.add(s);
      for (const c of cat.coreCsCards) covered.add(c.subskill_id);
      expect(cat.dagNodes.filter((n) => !covered.has(n.id))).toEqual([]);

      for (const d of cat.sqlDrills) {
        expect(d.prompt.length).toBeGreaterThan(15);
        expect(d.prompt).not.toContain("Upgrade to unlock");
        expect(d.schema_sql.length).toBeGreaterThan(10);
        if (d.locked) {
          expect(d.reference_query).toBe("");
        }
      }
    } finally {
      await db.close();
    }
  });
});
