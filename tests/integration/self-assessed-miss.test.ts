import { afterEach, describe, expect, it } from "vitest";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { POST as signupPostHandler } from "@/app/api/auth/signup/route";
import { POST as diagnosticPostHandler } from "@/app/api/diagnostic/route";
import { POST as attemptsPostHandler } from "@/app/api/attempts/route";
import { POST as judgeSubmitPostHandler } from "@/app/api/judge/submit/route";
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

describe("a self-assessed miss is recorded over a stored pass", () => {
  const prevJudgeBackend = process.env.JUDGE_BACKEND;

  afterEach(() => {
    if (prevJudgeBackend === undefined) delete process.env.JUDGE_BACKEND;
    else process.env.JUDGE_BACKEND = prevJudgeBackend;
  });

  it(
    "records a miss when the learner rates a drill Again even though a PASS submission exists",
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
        SESSION_SECRET: "self-miss-secret-at-least-32-chars",
      });
      const ctx = createAppContext({ db, env });

      const signupRes = await signupPostHandler(
        makeReq(ctx, "/api/auth/signup", {
          method: "POST",
          body: {
            email: "selfmiss@example.com",
            password: "correct-horse-battery",
            timezone: "UTC",
          },
        }),
      );
      expect(signupRes.status).toBe(201);
      const cookie = (signupRes.headers.get("set-cookie") ?? "").split(";")[0]!;
      const { csrfToken: csrf } = (await signupRes.json()) as { csrfToken: string };
      const diag = await diagnosticPostHandler(
        makeReq(ctx, "/api/diagnostic", {
          method: "POST",
          cookie,
          csrf,
          body: {
            action: "complete",
            skippedDomains: ["core_cs"],
            skipCoding: true,
            clientEventId: "diag-selfmiss",
          },
        }),
      );
      expect(diag.status).toBe(200);

      const item = ctx.catalog.dsaProblems.find((p) =>
        Boolean((p as unknown as { judge_spec?: unknown }).judge_spec),
      )!;
      expect(item).toBeDefined();

      // The learner submitted and self-reported a pass: a PASS submission now exists.
      const judgeRes = await judgeSubmitPostHandler(
        makeReq(ctx, "/api/judge/submit", {
          method: "POST",
          cookie,
          csrf,
          body: {
            itemId: item.id,
            language: "python",
            code: "def f():\n    return 1\n",
            selfReportedPassed: true,
          },
        }),
      );
      expect(judgeRes.status).toBe(200);
      expect(((await judgeRes.json()) as { verdict: string }).verdict).toBe("PASS");

      // They then rate the drill Again: the miss must be what is recorded.
      const attRes = await attemptsPostHandler(
        makeReq(ctx, "/api/attempts", {
          method: "POST",
          cookie,
          csrf,
          body: {
            clientEventId: "self-miss-1",
            itemId: item.id,
            elapsedMinutes: 3,
            failureTags: ["wrong_pattern"],
            selfAssessedMiss: true,
          },
        }),
      );
      expect(attRes.status).toBe(200);
      const att = (await attRes.json()) as {
        recorded: string;
        evidenceTier: string;
        attempt: { solved: boolean };
      };
      expect(att.recorded).toBe("miss");
      expect(att.attempt.solved).toBe(false);
      expect(att.evidenceTier).toBe("T3");
    },
  );
});
