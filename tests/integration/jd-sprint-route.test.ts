import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { POST as aiGeneratePostHandler } from "@/app/api/ai/generate/route";
import { POST as signupPostHandler } from "@/app/api/auth/signup/route";
import { getUserEntitlement } from "@/infrastructure/billing/entitlement-service";
import { parseEnv } from "@/infrastructure/config/env";
import { createPgliteDb } from "@/infrastructure/db/client";
import { runMigrations } from "@/infrastructure/db/migrate";
import { userEntitlements } from "@/infrastructure/db/schema";

function makeReq(
  ctx: AppContext,
  urlPath: string,
  opts: { method?: string; body?: unknown; cookie?: string; csrf?: string } = {},
): Request {
  const headers = new Headers({ origin: "http://localhost:3000" });
  if (opts.cookie) headers.set("cookie", opts.cookie);
  if (opts.csrf) headers.set("x-csrf-token", opts.csrf);
  if (opts.body !== undefined) headers.set("content-type", "application/json");
  return bindRequestContext(
    new Request(`http://localhost:3000${urlPath}`, {
      method: opts.method ?? "GET",
      headers,
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    }),
    ctx,
  );
}

describe("Item 3: JD Sprint API route", () => {
  const savedEnv = {
    AI_PROVIDER: process.env.AI_PROVIDER,
    AI_API_KEY: process.env.AI_API_KEY,
    AI_BASE_URL: process.env.AI_BASE_URL,
    AI_MODEL: process.env.AI_MODEL,
  };

  afterEach(() => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    vi.restoreAllMocks();
  });

  it("gates jd_sprint to Elite (402 on Pro), rejects missing jobDescription with 400 JD_REQUIRED without charging quota, and interpolates jobDescription into prompt on Elite", async () => {
    process.env.AI_PROVIDER = "openai_compatible";
    process.env.AI_API_KEY = "test-key";
    process.env.AI_BASE_URL = "https://mock-ai.local/v1";
    process.env.AI_MODEL = "mock-model";

    let capturedUserPrompt = "";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const payload = JSON.parse(String(init?.body ?? "{}")) as {
        messages?: Array<{ role: string; content: string }>;
      };
      capturedUserPrompt = payload.messages?.find((m) => m.role === "user")?.content ?? "";
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: "Stripe Payment Idempotency Drill",
                  prompt:
                    "Design an idempotent payment retry queue handling concurrent duplicate requests cleanly. Each request is described by its key, and the drill returns ok once the request is accepted.",
                  hints: [
                    "Use idempotency keys with unique constraints.",
                    "Persist response payloads.",
                  ],
                  archetype: "jd_sprint",
                  difficulty_elo: 1600,
                  par_minutes: 25,
                  complexity_target: { time: "O(1)", space: "O(n)" },
                  test_cases: [
                    {
                      id: "tc_1",
                      input_json: '{"key":"req-1"}',
                      expected_json: '"ok"',
                      is_sample: true,
                    },
                    {
                      id: "tc_2",
                      input_json: '{"key":"req-2"}',
                      expected_json: '"ok"',
                      is_sample: true,
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    const db = createPgliteDb();
    await runMigrations(db);
    const env = parseEnv({
      DATABASE_URL: "pglite://memory",
      ALLOW_SIGNUP: "true",
      NODE_ENV: "test",
      APP_ORIGIN: "http://localhost:3000",
      COOKIE_SECURE: "false",
      SESSION_SECRET: "jd-sprint-test-secret-at-least-32-chars",
    });
    const ctx = createAppContext({ db, env });

    try {
      const signupRes = await signupPostHandler(
        makeReq(ctx, "/api/auth/signup", {
          method: "POST",
          body: {
            email: "jdsprint@example.com",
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
      const validSkillId = ctx.catalog.dag.nodes[0]!.id;

      // 1. Pro account -> 402 requiredTier: "elite"
      await ctx.db.orm
        .insert(userEntitlements)
        .values({
          userId,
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
      await ctx.db.orm
        .update(userEntitlements)
        .set({ tier: "pro", aiGenerationsLimit: 40 })
        .where(eq(userEntitlements.userId, userId));

      const proRes = await aiGeneratePostHandler(
        makeReq(ctx, "/api/ai/generate", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: {
            mode: "jd_sprint",
            topicName: "Senior Backend Engineer",
            subskillId: validSkillId,
            jobDescription:
              "We are hiring a Senior Backend Engineer to build low-latency payment ledgers, distributed queues, and PostgreSQL pipelines at massive global scale.",
          },
        }),
      );
      expect(proRes.status).toBe(402);
      expect(((await proRes.json()) as { requiredTier: string }).requiredTier).toBe("elite");

      // 2. Upgrade to Elite -> missing jobDescription returns 400 JD_REQUIRED and burns 0 quota
      await ctx.db.orm
        .update(userEntitlements)
        .set({ tier: "elite", aiGenerationsLimit: 150 })
        .where(eq(userEntitlements.userId, userId));

      const beforeQuota = (await getUserEntitlement(ctx.db.orm, userId)).aiGenerationsUsed;
      const missingJdRes = await aiGeneratePostHandler(
        makeReq(ctx, "/api/ai/generate", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: {
            mode: "jd_sprint",
            topicName: "Senior Backend Engineer",
            subskillId: validSkillId,
          },
        }),
      );
      expect(missingJdRes.status).toBe(400);
      expect(((await missingJdRes.json()) as { code: string }).code).toBe("JD_REQUIRED");
      expect((await getUserEntitlement(ctx.db.orm, userId)).aiGenerationsUsed).toBe(beforeQuota);

      // 3. Elite with 400-char jobDescription -> 200 and prompt contains first 60 chars
      const jd =
        "Staff Distributed Systems Engineer owning multi-region PostgreSQL replication, idempotent Stripe-grade webhook processing, high-throughput Kafka event pipelines, strict P99 latency SLOs, observability, incident response, and mentoring senior engineers across core platform teams. Must have deep fluency in Go, Rust, SQL query plans, and distributed consensus protocols including Raft and Paxos.";
      const okRes = await aiGeneratePostHandler(
        makeReq(ctx, "/api/ai/generate", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: {
            mode: "jd_sprint",
            topicName: "Staff Distributed Systems Engineer",
            subskillId: validSkillId,
            jobDescription: jd,
          },
        }),
      );
      expect(okRes.status).toBe(200);
      expect(capturedUserPrompt).toContain(jd.slice(0, 60));
    } finally {
      await db.close();
    }
  }, 30_000);
});
