import { afterEach, describe, expect, it, vi } from "vitest";
import {
  bindRequestContext,
  createAppContext,
  type AppContext,
} from "../../src/app/api/_lib/runtime";
import { POST as attemptsPostHandler } from "../../src/app/api/attempts/route";
import { POST as signupPostHandler } from "../../src/app/api/auth/signup/route";
import { POST as judgePostHandler } from "../../src/app/api/judge/route";
import { POST as judgeSubmitPostHandler } from "../../src/app/api/judge/submit/route";
import { parseEnv } from "../../src/infrastructure/config/env";
import { createPgliteDb } from "../../src/infrastructure/db/client";
import { runMigrations } from "../../src/infrastructure/db/migrate";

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

function extractCookiePair(setCookie: string | null): string {
  if (!setCookie) throw new Error("Missing set-cookie header");
  return setCookie.split(";")[0] ?? "";
}

describe("P0-1: Server-side judging and tamper-proof attempts", () => {
  const savedBackend = process.env.JUDGE_BACKEND;
  const savedPiston = process.env.PISTON_URL;

  afterEach(() => {
    if (savedBackend === undefined) delete process.env.JUDGE_BACKEND;
    else process.env.JUDGE_BACKEND = savedBackend;
    if (savedPiston === undefined) delete process.env.PISTON_URL;
    else process.env.PISTON_URL = savedPiston;
    vi.restoreAllMocks();
  });

  it(
    "never leaks hidden expected values, rejects client-forged solved:true or missing submissions, and verifies right vs wrong solutions server-side",
    { timeout: 30_000 },
    async () => {
      process.env.JUDGE_BACKEND = "piston";
      process.env.PISTON_URL = "http://piston.test:2000";
      vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as { stdin?: string };
        const payload = JSON.parse(body.stdin ?? "{}") as {
          code?: string;
          marker: string;
          cases: Array<{ args: [number[], number]; expected?: unknown }>;
        };
        expect(payload.cases.every((c) => !("expected" in c))).toBe(true);
        const isCorrect = Boolean(payload.code?.includes("target - x in seen"));
        // Stand in for the sandbox: it returns what the function produced, never a verdict.
        const results = payload.cases.map(({ args: [nums, target] }) => {
          const seen = new Map<number, number>();
          for (let i = 0; isCorrect && i < nums.length; i += 1) {
            const j = seen.get(target - nums[i]!);
            if (j !== undefined) return { ok: true, value: [j, i] };
            seen.set(nums[i]!, i);
          }
          return { ok: true, value: null };
        });
        const stdout = `\n${payload.marker} ${JSON.stringify({ results, runtimeMs: 12 })}\n`;
        return new Response(
          JSON.stringify({
            run: { stdout, stderr: "", code: 0, signal: null },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      });
      const db = createPgliteDb();
      await runMigrations(db);
      let nowMs = Date.UTC(2026, 6, 1, 10, 0, 0);
      const env = parseEnv({
        DATABASE_URL: "pglite://memory",
        ALLOW_SIGNUP: "true",
        NODE_ENV: "test",
        APP_ORIGIN: "http://localhost:3000",
        COOKIE_SECURE: "false",
      });

      const ctx = createAppContext({
        db,
        env,
        clock: { nowMs: () => nowMs },
      });

      try {
        // Sign up user
        const signupRes = await signupPostHandler(
          makeReq(ctx, "/api/auth/signup", {
            method: "POST",
            body: {
              email: "judge-test@example.com",
              password: "correct-horse-battery",
              timezone: "UTC",
            },
          }),
        );
        expect(signupRes.status).toBe(201);
        const cookie = extractCookiePair(signupRes.headers.get("set-cookie"));
        const { csrfToken } = (await signupRes.json()) as { csrfToken: string };

        // 1. POST /api/judge must NEVER expose hidden cases or any expected value for hidden cases
        const judgeCasesRes = await judgePostHandler(
          makeReq(ctx, "/api/judge", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: { itemId: "dsa.two-sum" },
          }),
        );
        expect(judgeCasesRes.status).toBe(200);
        const judgeCasesJson = (await judgeCasesRes.json()) as {
          test_cases: Array<Record<string, unknown>>;
          hiddenCaseCount: number;
        };
        expect(judgeCasesJson.hiddenCaseCount).toBeGreaterThan(0);
        for (const tc of judgeCasesJson.test_cases) {
          expect(tc.visibility).toBe("public");
          expect(tc).not.toHaveProperty("expected");
        }
        expect(JSON.stringify(judgeCasesJson)).not.toContain('"expected"');

        // 2. POST /api/attempts with client-supplied solved: true MUST return 4xx (400 strict schema)
        const forgedRes = await attemptsPostHandler(
          makeReq(ctx, "/api/attempts", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: {
              clientEventId: "forged-attempt-1",
              itemId: "dsa.two-sum",
              solved: true,
              hintsUsed: 0,
              timed: true,
              tier: "T1",
            },
          }),
        );
        expect(forgedRes.status).toBeGreaterThanOrEqual(400);
        expect(forgedRes.status).toBeLessThan(500);

        // 3. Item 1B: POST /api/attempts without any server-side submission record MUST record a T3 miss
        // (never a pass or T1 evidence), because a miss cannot inflate mastery or fake verification.
        const noSubRes = await attemptsPostHandler(
          makeReq(ctx, "/api/attempts", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: {
              clientEventId: "no-sub-attempt-1",
              itemId: "dsa.two-sum",
            },
          }),
        );
        expect(noSubRes.status).toBe(200);
        const noSubJson = (await noSubRes.json()) as {
          evidenceTier: string;
          recorded: string;
          attempt: { solved: boolean; tier: string };
        };
        expect(noSubJson.evidenceTier).toBe("T3");
        expect(noSubJson.recorded).toBe("miss");
        expect(noSubJson.attempt.solved).toBe(false);
        expect(noSubJson.attempt.tier).toBe("T3");

        // 4. Deliberately WRONG solution submitted server-side -> marked failed (WA), no expected/args in response
        const wrongSubmitRes = await judgeSubmitPostHandler(
          makeReq(ctx, "/api/judge/submit", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: {
              itemId: "dsa.two-sum",
              language: "python",
              code: "def two_sum(nums, target):\n    return [0, 0]\n",
            },
          }),
        );
        expect(wrongSubmitRes.status).toBe(200);
        const wrongJson = (await wrongSubmitRes.json()) as {
          verdict: string;
          passedCases: number;
          totalCases: number;
          runtimeMs: number;
          failureSummary: string | null;
        };
        expect(wrongJson.verdict).toBe("WA");
        expect(wrongJson.passedCases).toBeLessThan(wrongJson.totalCases);
        expect(wrongJson.totalCases).toBeGreaterThanOrEqual(8);
        expect(Object.keys(wrongJson).sort()).toEqual([
          "failureSummary",
          "passedCases",
          "runtimeMs",
          "totalCases",
          "verdict",
        ]);
        expect(JSON.stringify(wrongJson)).not.toContain('"expected"');
        expect(JSON.stringify(wrongJson)).not.toContain('"args"');

        // Logging attempt after wrong submission derives solved=false and tier=T3
        const wrongAttemptRes = await attemptsPostHandler(
          makeReq(ctx, "/api/attempts", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: {
              clientEventId: "wrong-att-1",
              itemId: "dsa.two-sum",
            },
          }),
        );
        expect(wrongAttemptRes.status).toBe(200);
        const wrongAttemptJson = (await wrongAttemptRes.json()) as {
          attempt: { solved: boolean; tier: string };
        };
        expect(wrongAttemptJson.attempt.solved).toBe(false);
        expect(wrongAttemptJson.attempt.tier).toBe("T3");

        // 5. CORRECT solution submitted server-side -> marked passed (PASS), all cases pass
        nowMs += 5000;
        const rightSubmitRes = await judgeSubmitPostHandler(
          makeReq(ctx, "/api/judge/submit", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: {
              itemId: "dsa.two-sum",
              language: "python",
              code: "def two_sum(nums, target):\n    seen = {}\n    for i, x in enumerate(nums):\n        if target - x in seen:\n            return [seen[target - x], i]\n        seen[x] = i\n    return []\n",
            },
          }),
        );
        expect(rightSubmitRes.status).toBe(200);
        const rightJson = (await rightSubmitRes.json()) as {
          verdict: string;
          passedCases: number;
          totalCases: number;
          runtimeMs: number;
          failureSummary: string | null;
        };
        expect(rightJson.verdict).toBe("PASS");
        expect(rightJson.passedCases).toBe(rightJson.totalCases);
        expect(rightJson.totalCases).toBeGreaterThanOrEqual(8);
        expect(rightJson.failureSummary).toBeNull();
        expect(JSON.stringify(rightJson)).not.toContain('"expected"');
        expect(JSON.stringify(rightJson)).not.toContain('"args"');

        // Logging attempt after passing server submission derives solved=true and tier=T1
        const rightAttemptRes = await attemptsPostHandler(
          makeReq(ctx, "/api/attempts", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: {
              clientEventId: "right-att-1",
              itemId: "dsa.two-sum",
            },
          }),
        );
        expect(rightAttemptRes.status).toBe(200);
        const rightAttemptJson = (await rightAttemptRes.json()) as {
          attempt: { solved: boolean; tier: string; hints_used: number };
        };
        expect(rightAttemptJson.attempt.solved).toBe(true);
        expect(rightAttemptJson.attempt.tier).toBe("T1");
        expect(rightAttemptJson.attempt.hints_used).toBe(0);
      } finally {
        await db.close();
      }
    },
  );
});
