import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  bindRequestContext,
  createAppContext,
  type AppContext,
} from "../../src/app/api/_lib/runtime";
import { POST as aiGeneratePostHandler } from "../../src/app/api/ai/generate/route";
import { POST as signupPostHandler } from "../../src/app/api/auth/signup/route";
import { GET as capabilitiesGetHandler } from "../../src/app/api/capabilities/route";
import { GET as transcriptGetHandler } from "../../src/app/api/profile/transcript/route";
import { createAiProvider } from "../../src/infrastructure/ai/provider";
import { parseEnv } from "../../src/infrastructure/config/env";
import { createPgliteDb } from "../../src/infrastructure/db/client";
import { runMigrations } from "../../src/infrastructure/db/migrate";
import { userEntitlements } from "../../src/infrastructure/db/schema";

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

describe("P0-3: Paid feature gating, switchable AI provider, and transcript signing", () => {
  const savedEnv = {
    AI_PROVIDER: process.env.AI_PROVIDER,
    AI_BASE_URL: process.env.AI_BASE_URL,
    AI_MODEL: process.env.AI_MODEL,
    AI_API_KEY: process.env.AI_API_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    TRANSCRIPT_SIGNING_SECRET: process.env.TRANSCRIPT_SIGNING_SECRET,
    SESSION_SECRET: process.env.SESSION_SECRET,
  };

  afterEach(() => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    vi.restoreAllMocks();
  });

  it("reports unconfigured capabilities accurately, switches AI providers via env, and enforces transcript secret & tier", async () => {
    delete process.env.AI_PROVIDER;
    delete process.env.AI_BASE_URL;
    delete process.env.AI_MODEL;
    delete process.env.AI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.TRANSCRIPT_SIGNING_SECRET;
    delete process.env.SESSION_SECRET;

    // 1. Capabilities when unconfigured
    const capOff = (await (await capabilitiesGetHandler()).json()) as {
      aiConfigured: boolean;
      transcriptConfigured: boolean;
    };
    expect(capOff.aiConfigured).toBe(false);
    expect(capOff.transcriptConfigured).toBe(false);
    expect(createAiProvider(process.env)).toBeNull();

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
          body: {
            email: "paid-gate@example.com",
            password: "correct-horse-battery",
            timezone: "UTC",
          },
        }),
      );
      expect(signupRes.status).toBe(201);
      const cookie = extractCookiePair(signupRes.headers.get("set-cookie"));
      const { csrfToken, userId } = (await signupRes.json()) as {
        csrfToken: string;
        userId: string;
      };

      // Starter transcript returns 402
      const starterTranscript = await transcriptGetHandler(
        makeReq(ctx, "/api/profile/transcript", { cookie }),
      );
      expect(starterTranscript.status).toBe(402);

      // Upgrade to Elite
      await ctx.db.orm
        .insert(userEntitlements)
        .values({
          userId,
          tier: "elite",
          status: "active",
          billingRail: "stripe",
          billingCycle: "monthly",
          currency: "USD",
          aiGenerationsLimit: 150,
          updatedAt: Date.now(),
        })
        .onConflictDoUpdate({
          target: userEntitlements.userId,
          set: { tier: "elite", status: "active", aiGenerationsLimit: 150 },
        });
      await ctx.db.orm
        .update(userEntitlements)
        .set({ tier: "elite", aiGenerationsLimit: 150 })
        .where(eq(userEntitlements.userId, userId));

      // Elite AI generate without key -> 503 AI_NOT_CONFIGURED
      const aiOffRes = await aiGeneratePostHandler(
        makeReq(ctx, "/api/ai/generate", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: { mode: "drill_pack", topicName: "Sliding Window" },
        }),
      );
      expect(aiOffRes.status).toBe(503);
      expect(((await aiOffRes.json()) as { code: string }).code).toBe("AI_NOT_CONFIGURED");

      // Elite transcript without secret -> 503
      const trOffRes = await transcriptGetHandler(
        makeReq(ctx, "/api/profile/transcript", { cookie }),
      );
      expect(trOffRes.status).toBe(503);

      // Configure OpenAI-compatible provider (e.g., Z.ai) + transcript secret
      process.env.AI_PROVIDER = "openai_compatible";
      process.env.AI_BASE_URL = "https://api.z.ai/api/paas/v4";
      process.env.AI_MODEL = "glm-5.3-flash";
      process.env.AI_REASONING_EFFORT = "low";
      process.env.AI_API_KEY = "test-key";
      process.env.TRANSCRIPT_SIGNING_SECRET = "a".repeat(64);

      const capOn = (await (await capabilitiesGetHandler()).json()) as {
        aiConfigured: boolean;
        aiProvider: string;
        aiModel: string;
        transcriptConfigured: boolean;
      };
      expect(capOn.aiConfigured).toBe(true);
      expect(capOn.aiProvider).toBe("openai_compatible");
      expect(capOn.aiModel).toBe("glm-5.3-flash");
      expect(capOn.transcriptConfigured).toBe(true);

      // Mock OpenAI-compatible response
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    title: "Sliding Window Max Sum",
                    prompt:
                      "Given an integer array nums and an integer k, find the maximum subarray sum of size k in nums.",
                    hints: [
                      "Use a running window sum",
                      "Slide by subtracting left and adding right",
                    ],
                    archetype: "fixed_window",
                    difficulty_elo: 1350,
                    par_minutes: 15,
                    complexity_target: { time: "O(n)", space: "O(1)" },
                    test_cases: [
                      {
                        id: "tc_1",
                        input_json: '{"nums":[2,1,5,1,3,2],"k":3}',
                        expected_json: "9",
                        is_sample: true,
                      },
                      {
                        id: "tc_2",
                        input_json: '{"nums":[1,2,3],"k":2}',
                        expected_json: "5",
                        is_sample: true,
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );

      const aiOnRes = await aiGeneratePostHandler(
        makeReq(ctx, "/api/ai/generate", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: {
            mode: "drill_pack",
            topicName: "Sliding Window",
            subskillId: ctx.catalog.dag.nodes[0]!.id,
          },
        }),
      );
      expect(aiOnRes.status).toBe(200);
      const aiOnJson = (await aiOnRes.json()) as {
        ok: boolean;
        generatedVia: string;
        bundle: { bundle_version: number; dsa_problems: Array<{ title: string }> };
      };
      expect(aiOnJson.ok).toBe(true);
      expect(aiOnJson.generatedVia).toBe("openai_compatible:glm-5.3-flash");
      expect(aiOnJson.bundle.bundle_version).toBe(2);
      expect(aiOnJson.bundle.dsa_problems[0]!.title).toBe("Sliding Window Max Sum");

      // Elite transcript with secret -> 200 PDF
      const trOnRes = await transcriptGetHandler(
        makeReq(ctx, "/api/profile/transcript", { cookie }),
      );
      expect(trOnRes.status).toBe(200);
      expect(trOnRes.headers.get("content-type")).toBe("application/pdf");
    } finally {
      await db.close();
    }
  });
});
