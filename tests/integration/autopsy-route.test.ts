import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { POST as aiGeneratePostHandler } from "@/app/api/ai/generate/route";
import { POST as signupPostHandler } from "@/app/api/auth/signup/route";
import { parseEnv } from "@/infrastructure/config/env";
import { createPgliteDb } from "@/infrastructure/db/client";
import { runMigrations } from "@/infrastructure/db/migrate";
import { userEntitlements } from "@/infrastructure/db/schema";
import { ContentBundleV2Schema } from "@/lib/schemas/content-v3";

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

describe("Item 4: AI Mistake Autopsy route and gating", () => {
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

  it("gates mistake_autopsy to Pro (402 on Starter), includes userCode first line in prompt on Pro, and emits valid ContentBundleV2", async () => {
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
                  title: "Off-By-One Window Fix Drill",
                  prompt:
                    "Your sliding window returned one element too early. Fix the right-pointer boundary condition and handle empty arrays. The inputs are nums, the array of integers, and target, the window sum to reach.",
                  hints: [
                    "Shrink while sum >= target.",
                    "Update best length inside the while loop.",
                  ],
                  archetype: "mistake_autopsy",
                  difficulty_elo: 1400,
                  par_minutes: 15,
                  complexity_target: { time: "O(n)", space: "O(1)" },
                  test_cases: [
                    {
                      id: "tc_1",
                      input_json: '{"nums":[2,3,1,2,4,3],"target":7}',
                      expected_json: "2",
                      is_sample: true,
                    },
                    {
                      id: "tc_2",
                      input_json: '{"nums":[1,4,4],"target":4}',
                      expected_json: "1",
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
      SESSION_SECRET: "autopsy-route-test-secret-at-least-32-chars",
    });
    const ctx = createAppContext({ db, env });

    try {
      const signupRes = await signupPostHandler(
        makeReq(ctx, "/api/auth/signup", {
          method: "POST",
          body: {
            email: "autopsy@example.com",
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
      const userCode = "def broken_window_unique_marker(nums, k):\n    return 0\n";

      // 1. Starter -> 402 requiredTier: "pro", feature: "ai_mistake_autopsy"
      const starterRes = await aiGeneratePostHandler(
        makeReq(ctx, "/api/ai/generate", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: {
            mode: "mistake_autopsy",
            topicName: "Sliding Window",
            subskillId: validSkillId,
            userCode,
          },
        }),
      );
      expect(starterRes.status).toBe(402);
      const starterJson = (await starterRes.json()) as { requiredTier: string; feature: string };
      expect(starterJson.requiredTier).toBe("pro");
      expect(starterJson.feature).toBe("ai_mistake_autopsy");

      // 2. Pro -> 200, captured prompt contains first line of userCode, bundle parses cleanly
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
            mode: "mistake_autopsy",
            topicName: "Sliding Window",
            subskillId: validSkillId,
            userCode,
          },
        }),
      );
      expect(proRes.status).toBe(200);
      expect(capturedUserPrompt).toContain(userCode.split("\n")[0]!);
      const proJson = (await proRes.json()) as { bundle: unknown };
      expect(ContentBundleV2Schema.safeParse(proJson.bundle).success).toBe(true);
    } finally {
      await db.close();
    }
  }, 30_000);
});
