import { afterEach, describe, expect, it } from "vitest";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { POST as attemptsPostHandler } from "@/app/api/attempts/route";
import { POST as signupPostHandler } from "@/app/api/auth/signup/route";
import { POST as diagnosticPostHandler } from "@/app/api/diagnostic/route";
import { POST as judgeSubmitPostHandler } from "@/app/api/judge/submit/route";
import { GET as profileGetHandler } from "@/app/api/profile/route";
import { parseEnv } from "@/infrastructure/config/env";
import { createPgliteDb } from "@/infrastructure/db/client";
import { runMigrations } from "@/infrastructure/db/migrate";
import { eq } from "drizzle-orm";
import { telemetryEvents } from "@/infrastructure/db/schema";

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

describe("Item 1B: Recording misses without a sandbox submission", () => {
  const prevJudgeBackend = process.env.JUDGE_BACKEND;

  afterEach(() => {
    if (prevJudgeBackend === undefined) delete process.env.JUDGE_BACKEND;
    else process.env.JUDGE_BACKEND = prevJudgeBackend;
  });

  it("returns 503 on judge/submit, records T3 miss on /api/attempts without submission, deduplicates replay, rejects unknown item with 404, and updates assessedSkillCount", async () => {
    process.env.JUDGE_BACKEND = "disabled";

    const db = createPgliteDb();
    await runMigrations(db);
    const env = parseEnv({
      DATABASE_URL: "pglite://memory",
      ALLOW_SIGNUP: "true",
      NODE_ENV: "test",
      APP_ORIGIN: "http://localhost:3000",
      COOKIE_SECURE: "false",
      SESSION_SECRET: "no-sandbox-test-secret-at-least-32-chars",
    });
    const ctx = createAppContext({ db, env });

    try {
      const signupRes = await signupPostHandler(
        makeReq(ctx, "/api/auth/signup", {
          method: "POST",
          body: {
            email: "nosandbox@example.com",
            password: "correct-horse-battery",
            timezone: "UTC",
          },
        }),
      );
      expect(signupRes.status).toBe(201);
      const cookie = (signupRes.headers.get("set-cookie") ?? "").split(";")[0]!;
      const { csrfToken, userId } = (await signupRes.json()) as {
        csrfToken: string;
        userId: string;
      };

      const diagRes = await diagnosticPostHandler(
        makeReq(ctx, "/api/diagnostic", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: {
            action: "complete",
            skippedDomains: ["core_cs"],
            skipCoding: true,
            clientEventId: "ns-diag-1",
          },
        }),
      );
      expect(diagRes.status).toBe(200);

      const dsaItem = ctx.catalog.dsaProblems.find((p) =>
        Boolean((p as unknown as { judge_spec?: unknown }).judge_spec),
      )!;
      expect(dsaItem).toBeDefined();

      // 1. Judge submit returns 503 SANDBOX_NOT_CONFIGURED
      const judgeRes = await judgeSubmitPostHandler(
        makeReq(ctx, "/api/judge/submit", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: { itemId: dsaItem.id, language: "python", code: "def f():\n    return 1\n" },
        }),
      );
      expect(judgeRes.status).toBe(503);
      const judgeJson = (await judgeRes.json()) as { code: string };
      expect(judgeJson.code).toBe("SANDBOX_NOT_CONFIGURED");

      // 2. Attempt without submission succeeds as a T3 miss
      const attRes = await attemptsPostHandler(
        makeReq(ctx, "/api/attempts", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: { clientEventId: "ns-miss-1", itemId: dsaItem.id, elapsedMinutes: 4 },
        }),
      );
      expect(attRes.status).toBe(200);
      const attJson = (await attRes.json()) as {
        duplicate: boolean;
        evidenceTier: string;
        recorded: string;
        attempt: { event_id: string; solved: boolean; tier: string };
      };
      expect(attJson.duplicate).toBe(false);
      expect(attJson.evidenceTier).toBe("T3");
      expect(attJson.recorded).toBe("miss");
      expect(attJson.attempt.event_id).toBeTruthy();
      expect(attJson.attempt.solved).toBe(false);

      const beforeReplayRows = await ctx.db.orm
        .select({ id: telemetryEvents.id })
        .from(telemetryEvents)
        .where(eq(telemetryEvents.userId, userId));

      // 3. Replaying same clientEventId returns duplicate: true with no second telemetry row
      const replayRes = await attemptsPostHandler(
        makeReq(ctx, "/api/attempts", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: { clientEventId: "ns-miss-1", itemId: dsaItem.id, elapsedMinutes: 4 },
        }),
      );
      expect(replayRes.status).toBe(200);
      const replayJson = (await replayRes.json()) as { duplicate: boolean };
      expect(replayJson.duplicate).toBe(true);

      const afterReplayRows = await ctx.db.orm
        .select({ id: telemetryEvents.id })
        .from(telemetryEvents)
        .where(eq(telemetryEvents.userId, userId));
      expect(afterReplayRows.length).toBe(beforeReplayRows.length);

      // 4. Unknown itemId returns 404 ITEM_NOT_FOUND
      const missingRes = await attemptsPostHandler(
        makeReq(ctx, "/api/attempts", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: { clientEventId: "ns-missing-1", itemId: "does-not-exist", elapsedMinutes: 2 },
        }),
      );
      expect(missingRes.status).toBe(404);
      const missingJson = (await missingRes.json()) as { code: string };
      expect(missingJson.code).toBe("ITEM_NOT_FOUND");

      // 5. Profile reports assessedSkillCount >= 1
      const profRes = await profileGetHandler(makeReq(ctx, "/api/profile", { cookie }));
      expect(profRes.status).toBe(200);
      const profJson = (await profRes.json()) as {
        measurement: { assessedSkillCount: number; meanAssessedMasteryPct: number | null };
      };
      expect(profJson.measurement.assessedSkillCount).toBeGreaterThanOrEqual(1);
      expect(profJson.measurement.meanAssessedMasteryPct).not.toBeNull();
    } finally {
      await db.close();
    }
  }, 30_000);
});
