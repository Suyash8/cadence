import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { POST as aiGeneratePostHandler } from "@/app/api/ai/generate/route";
import { POST as signupPostHandler } from "@/app/api/auth/signup/route";
import { POST as bridgeImportPostHandler } from "@/app/api/bridge/import/route";
import { GET as catalogGetHandler } from "@/app/api/catalog/route";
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

describe("Item 2: Generate -> validate -> commit -> catalog round-trip", () => {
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

  it("returns 400 SKILL_REQUIRED without burning quota, and returns valid ContentBundleV2 that dry_runs, commits, and exposes statement_md + 2 hints in /api/catalog", async () => {
    process.env.AI_PROVIDER = "openai_compatible";
    process.env.AI_API_KEY = "test-key";
    process.env.AI_BASE_URL = "https://mock-ai.local/v1";
    process.env.AI_MODEL = "mock-model";

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: "Subarray Sum Equals K Drill",
                  prompt:
                    "Given an array of integers nums and an integer k, count subarrays summing to k.\n\n```python\ndef count_subarrays(nums, k):\n    pass\n```",
                  hints: [
                    "Track prefix sums in a hash map.",
                    "Initialize the map with {0: 1} before iterating.",
                  ],
                  archetype: "prefix_sum",
                  difficulty_elo: 1450,
                  par_minutes: 20,
                  complexity_target: { time: "O(n)", space: "O(n)" },
                  test_cases: [
                    {
                      id: "tc_1",
                      input_json: '{"nums":[1,1,1],"k":2}',
                      expected_json: "2",
                      is_sample: true,
                    },
                    {
                      id: "tc_2",
                      input_json: '{"nums":[1,2,3],"k":3}',
                      expected_json: "2",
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

    const db = createPgliteDb();
    await runMigrations(db);
    const env = parseEnv({
      DATABASE_URL: "pglite://memory",
      ALLOW_SIGNUP: "true",
      NODE_ENV: "test",
      APP_ORIGIN: "http://localhost:3000",
      COOKIE_SECURE: "false",
      SESSION_SECRET: "gen-commit-test-secret-at-least-32-chars",
    });
    const ctx = createAppContext({ db, env });

    try {
      const signupRes = await signupPostHandler(
        makeReq(ctx, "/api/auth/signup", {
          method: "POST",
          body: {
            email: "gencommit@example.com",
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

      // 1. Unresolvable skill returns 400 SKILL_REQUIRED and burns 0 quota
      const entBefore = await getUserEntitlement(ctx.db.orm, userId);
      const badSkillRes = await aiGeneratePostHandler(
        makeReq(ctx, "/api/ai/generate", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: {
            mode: "drill_pack",
            topicName: "completely nonexistent quantum noodle skill",
            targetLanguage: "python",
            difficultyLabel: "medium",
          },
        }),
      );
      expect(badSkillRes.status).toBe(400);
      expect(((await badSkillRes.json()) as { code: string }).code).toBe("SKILL_REQUIRED");
      const entAfterBad = await getUserEntitlement(ctx.db.orm, userId);
      expect(entAfterBad.aiGenerationsUsed).toBe(entBefore.aiGenerationsUsed);

      // 2. Valid generate returns 200 with ContentBundleV2
      const validSkillId = ctx.catalog.dag.nodes[0]!.id;
      const genRes = await aiGeneratePostHandler(
        makeReq(ctx, "/api/ai/generate", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: {
            mode: "drill_pack",
            topicName: "Prefix Sum",
            subskillId: validSkillId,
            targetLanguage: "python",
            difficultyLabel: "medium",
          },
        }),
      );
      expect(genRes.status).toBe(200);
      const genJson = (await genRes.json()) as {
        persistedItemId: string;
        bundle: { bundle_version: number; dsa_problems: Array<{ id: string }> };
      };
      expect(genJson.bundle.bundle_version).toBe(2);
      expect(genJson.bundle.dsa_problems).toHaveLength(1);

      // 3. Dry run succeeds with empty errors
      const dryRes = await bridgeImportPostHandler(
        makeReq(ctx, "/api/bridge/import", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: { mode: "dry_run", payloadJson: JSON.stringify(genJson.bundle) },
        }),
      );
      expect(dryRes.status).toBe(200);
      const dryJson = (await dryRes.json()) as { ok: boolean; errors: string[] };
      expect(dryJson.ok).toBe(true);
      expect(dryJson.errors).toEqual([]);

      // 4. Commit succeeds with 200
      const commitRes = await bridgeImportPostHandler(
        makeReq(ctx, "/api/bridge/import", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: { mode: "commit", payloadJson: JSON.stringify(genJson.bundle) },
        }),
      );
      expect(commitRes.status).toBe(200);

      // 5. Catalog exposes the item with non-empty statement_md and 2 hints
      const catRes = await catalogGetHandler(makeReq(ctx, "/api/catalog", { cookie }));
      expect(catRes.status).toBe(200);
      const catJson = (await catRes.json()) as {
        items: Array<{ id: string; statement_md?: string; hints?: string[] }>;
      };
      const found = catJson.items.find((it) => it.id === genJson.persistedItemId);
      expect(found).toBeDefined();
      expect(found!.statement_md).toContain("```python");
      expect(found!.hints).toHaveLength(2);
    } finally {
      await db.close();
    }
  }, 30_000);
});
