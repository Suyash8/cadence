import { describe, expect, it } from "vitest";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { POST as attemptsPostHandler } from "@/app/api/attempts/route";
import { POST as signupPostHandler } from "@/app/api/auth/signup/route";
import { POST as diagnosticPostHandler } from "@/app/api/diagnostic/route";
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

/**
 * /api/attempts derives solved/hints/tier from the stored judge submission. The client always
 * judges first, so a second POST for the same item (a double click, or a retry after a timeout
 * with a fresh clientEventId) finds the submission already bound to the first attempt. It must not
 * read that as "no submission therefore a miss": that records a phantom failure against the
 * learner's skill state.
 */
describe("repeat attempt submission for an already-judged item", () => {
  it(
    "does not record a failure when the judged submission was already consumed",
    { timeout: 60_000 },
    async () => {
      const db = createPgliteDb();
      const env = parseEnv({
        DATABASE_URL: "pglite://memory",
        ALLOW_SIGNUP: "true",
        NODE_ENV: "test",
        APP_ORIGIN: "http://localhost:3000",
        COOKIE_SECURE: "false",
        SESSION_SECRET: "repeat-attempt-secret-at-least-32-ch",
      });
      const ctx = createAppContext({ db, env });
      try {
        await runMigrations(db);
        const signupRes = await signupPostHandler(
          makeReq(ctx, "/api/auth/signup", {
            method: "POST",
            body: {
              email: "repeat-attempt@example.com",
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
              clientEventId: "ra-diag-1",
            },
          }),
        );
        expect(diagRes.status).toBe(200);
        const diagJson = (await diagRes.json()) as {
          plan: { items: Array<{ item_id: string }> };
        };

        const cardItem = diagJson.plan.items.find((i) => i.item_id.startsWith("cs."));
        expect(cardItem).toBeDefined();
        const itemId = cardItem!.item_id;

        const judgeRes = await judgeSubmitPostHandler(
          makeReq(ctx, "/api/judge/submit", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: {
              itemId,
              language: "core_cs",
              code: "self-recall",
              selfReportedPassed: true,
            },
          }),
        );
        expect(judgeRes.status).toBe(200);

        const first = await attemptsPostHandler(
          makeReq(ctx, "/api/attempts", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: { clientEventId: "ra-att-1", itemId, elapsedMinutes: 3 },
          }),
        );
        expect(first.status).toBe(200);
        const firstJson = (await first.json()) as {
          duplicate: boolean;
          recorded: string;
          feedback?: { skillDeltas: Array<{ subskillId: string; eloAfter: number }> };
        };
        expect(firstJson.duplicate).toBe(false);
        expect(firstJson.recorded).toBe("unverified-pass");
        const eloAfterFirst = firstJson.feedback?.skillDeltas[0]?.eloAfter;

        // A double click / retry: same item, fresh client event id.
        const second = await attemptsPostHandler(
          makeReq(ctx, "/api/attempts", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: { clientEventId: "ra-att-2", itemId, elapsedMinutes: 3 },
          }),
        );
        expect(second.status).toBe(200);
        const secondJson = (await second.json()) as {
          duplicate: boolean;
          recorded: string;
          feedback?: { skillDeltas: Array<{ eloAfter: number }> };
        };
        expect(secondJson.recorded).not.toBe("miss");
        expect(secondJson.duplicate).toBe(true);
        expect(secondJson.feedback).toBeUndefined();
        expect(eloAfterFirst).toBeDefined();

        // A genuine second attempt is judged again, so it still records.
        const rejudge = await judgeSubmitPostHandler(
          makeReq(ctx, "/api/judge/submit", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: { itemId, language: "core_cs", code: "self-recall", selfReportedPassed: false },
          }),
        );
        expect(rejudge.status).toBe(200);

        const third = await attemptsPostHandler(
          makeReq(ctx, "/api/attempts", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: { clientEventId: "ra-att-3", itemId, elapsedMinutes: 4 },
          }),
        );
        expect(third.status).toBe(200);
        const thirdJson = (await third.json()) as { duplicate: boolean; recorded: string };
        expect(thirdJson.duplicate).toBe(false);
        expect(thirdJson.recorded).toBe("miss");
      } finally {
        await db.close?.();
      }
    },
  );
});
