import { afterEach, describe, expect, it } from "vitest";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { POST as signupPostHandler } from "@/app/api/auth/signup/route";
import { POST as diagnosticPostHandler } from "@/app/api/diagnostic/route";
import { POST as attemptsPostHandler } from "@/app/api/attempts/route";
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

async function signIn(ctx: AppContext, email: string) {
  const res = await signupPostHandler(
    makeReq(ctx, "/api/auth/signup", {
      method: "POST",
      body: { email, password: "correct-horse-battery", timezone: "UTC" },
    }),
  );
  expect(res.status).toBe(201);
  const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0]!;
  const { csrfToken } = (await res.json()) as { csrfToken: string };
  const diag = await diagnosticPostHandler(
    makeReq(ctx, "/api/diagnostic", {
      method: "POST",
      cookie,
      csrf: csrfToken,
      body: {
        action: "complete",
        skippedDomains: ["core_cs"],
        skipCoding: true,
        clientEventId: `diag-${email}`,
      },
    }),
  );
  expect(diag.status).toBe(200);
  return { cookie, csrf: csrfToken };
}

describe("a logged miss reaches the Today surface", () => {
  const prevJudgeBackend = process.env.JUDGE_BACKEND;

  afterEach(() => {
    if (prevJudgeBackend === undefined) delete process.env.JUDGE_BACKEND;
    else process.env.JUDGE_BACKEND = prevJudgeBackend;
  });

  it(
    "shows the skill in recentFailuresBySkill straight after the attempt, without a reload",
    { timeout: 120_000 },
    async () => {
      process.env.JUDGE_BACKEND = "disabled";
      const db = createPgliteDb();
      await runMigrations(db);
      const env = parseEnv({
        DATABASE_URL: "pglite://memory",
        ALLOW_SIGNUP: "true",
        NODE_ENV: "test",
        APP_ORIGIN: "http://localhost:3000",
        COOKIE_SECURE: "false",
        SESSION_SECRET: "recent-failures-secret-at-least-32-chars",
      });
      const ctx = createAppContext({ db, env });
      const { cookie, csrf } = await signIn(ctx, "recentfailures@example.com");

      const item = ctx.catalog.dsaProblems.find((p) =>
        Boolean((p as unknown as { judge_spec?: unknown }).judge_spec),
      )!;
      expect(item).toBeDefined();

      const attRes = await attemptsPostHandler(
        makeReq(ctx, "/api/attempts", {
          method: "POST",
          cookie,
          csrf,
          body: {
            clientEventId: "recent-failures-1",
            itemId: item.id,
            elapsedMinutes: 4,
            failureTags: ["wrong_pattern"],
          },
        }),
      );
      expect(attRes.status).toBe(200);
      expect(((await attRes.json()) as { recorded: string }).recorded).toBe("miss");

      // The same read the client makes after a write (refreshPlan -> GET /api/plan/today).
      const planRes = await planTodayGetHandler(makeReq(ctx, "/api/plan/today", { cookie }));
      expect(planRes.status).toBe(200);
      const plan = (await planRes.json()) as {
        recentFailuresBySkill: Record<string, { tag: string; daysAgo: number }>;
      };
      const recordedSkills = Object.keys(plan.recentFailuresBySkill);
      expect(recordedSkills.length).toBeGreaterThan(0);
      expect(recordedSkills.some((s) => item.subskills.includes(s))).toBe(true);
    },
  );
});
