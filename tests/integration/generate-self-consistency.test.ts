import { and, eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { POST as aiGeneratePostHandler } from "@/app/api/ai/generate/route";
import { POST as signupPostHandler } from "@/app/api/auth/signup/route";
import { parseEnv } from "@/infrastructure/config/env";
import { createPgliteDb } from "@/infrastructure/db/client";
import { runMigrations } from "@/infrastructure/db/migrate";
import { userContentItems, userEntitlements } from "@/infrastructure/db/schema";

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

const savedEnv = {
  AI_PROVIDER: process.env.AI_PROVIDER,
  AI_API_KEY: process.env.AI_API_KEY,
  AI_BASE_URL: process.env.AI_BASE_URL,
  AI_MODEL: process.env.AI_MODEL,
  JUDGE_BACKEND: process.env.JUDGE_BACKEND,
};

afterEach(() => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  vi.restoreAllMocks();
});

function useMockModel(outputs: unknown[], capture?: (body: unknown) => void) {
  process.env.AI_PROVIDER = "openai_compatible";
  process.env.AI_API_KEY = "test-key";
  process.env.AI_BASE_URL = "https://mock-ai.local/v1";
  process.env.AI_MODEL = "mock-model";
  let call = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    const payload = JSON.parse(String(init?.body ?? "{}")) as unknown;
    capture?.(payload);
    const content = outputs[Math.min(call, outputs.length - 1)];
    call += 1;
    return new Response(
      JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
  return () => call;
}

async function proUser(ctx: AppContext, email: string) {
  const signupRes = await signupPostHandler(
    makeReq(ctx, "/api/auth/signup", {
      method: "POST",
      body: { email, password: "correct-horse-battery", timezone: "UTC" },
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
  return { cookie, csrf: csrfToken, userId };
}

const inconsistent = {
  title: "Box packing drill",
  prompt: "Pack as many boxes as possible.",
  hints: ["Sort the boxes.", "Pack greedily."],
  archetype: "greedy",
  difficulty_elo: 1300,
  par_minutes: 20,
  complexity_target: { time: "O(n log n)", space: "O(1)" },
  test_cases: [
    { id: "tc_1", input_json: '{"Len":[3,1,2],"limit":5}', expected_json: "2", is_sample: true },
  ],
};

const selfContradicting = {
  title: "Truck capacity drill",
  prompt:
    "Len is the capacity of the truck. Given Len and limit, return how many loads fit without exceeding the limit.",
  hints: ["Sum the loads.", "Stop at the limit."],
  archetype: "greedy",
  difficulty_elo: 1300,
  par_minutes: 20,
  complexity_target: { time: "O(n)", space: "O(1)" },
  test_cases: [
    { id: "tc_1", input_json: '{"Len":[3,1,2],"limit":5}', expected_json: "2", is_sample: true },
    { id: "tc_2", input_json: '{"Len":[1],"limit":1}', expected_json: "1", is_sample: true },
  ],
};

describe("a generated drill has to agree with itself", () => {
  it("regenerates once, then refuses honestly and refunds the quota", async () => {
    process.env.JUDGE_BACKEND = "disabled";
    const db = createPgliteDb();
    await runMigrations(db);
    const ctx = createAppContext({
      db,
      env: parseEnv({
        DATABASE_URL: "pglite://memory",
        ALLOW_SIGNUP: "true",
        NODE_ENV: "test",
        APP_ORIGIN: "http://localhost:3000",
        COOKIE_SECURE: "false",
        SESSION_SECRET: "self-consistency-secret-at-least-32",
      }),
    });
    const { cookie, csrf } = await proUser(ctx, "inconsistent@example.com");
    const calls = useMockModel([inconsistent]);

    const res = await aiGeneratePostHandler(
      makeReq(ctx, "/api/ai/generate", {
        method: "POST",
        cookie,
        csrf,
        body: {
          mode: "drill_pack",
          topicName: "Box packing",
          targetLanguage: "python",
          subskillId: ctx.catalog.dag.nodes[0]!.id,
        },
      }),
    );
    expect(res.status).toBe(502);
    const json = (await res.json()) as { code: string; error: string; issues: string[] };
    expect(json.code).toBe("AI_DRILL_INCONSISTENT");
    expect(json.error).toContain("contradicts its own test cases");
    expect(json.issues.length).toBeGreaterThan(0);
    // One original attempt plus exactly one regeneration.
    expect(calls()).toBe(2);

    // The refund: a later successful generation reports the failed one was not charged.
    const second = useMockModel([selfContradicting]);
    const okRes = await aiGeneratePostHandler(
      makeReq(ctx, "/api/ai/generate", {
        method: "POST",
        cookie,
        csrf,
        body: {
          mode: "drill_pack",
          topicName: "Truck capacity",
          targetLanguage: "python",
          subskillId: ctx.catalog.dag.nodes[0]!.id,
        },
      }),
    );
    expect(okRes.status).toBe(200);
    expect(second()).toBe(1);
    const okJson = (await okRes.json()) as { usedThisMonth: number };
    expect(okJson.usedThisMonth).toBe(1);
  });

  it("strips a false definition and ships the inputs built from the cases", async () => {
    process.env.JUDGE_BACKEND = "disabled";
    const db = createPgliteDb();
    await runMigrations(db);
    const ctx = createAppContext({
      db,
      env: parseEnv({
        DATABASE_URL: "pglite://memory",
        ALLOW_SIGNUP: "true",
        NODE_ENV: "test",
        APP_ORIGIN: "http://localhost:3000",
        COOKIE_SECURE: "false",
        SESSION_SECRET: "self-consistency-secret-at-least-32",
      }),
    });
    const { cookie, csrf, userId } = await proUser(ctx, "contradiction@example.com");
    useMockModel([selfContradicting]);

    const res = await aiGeneratePostHandler(
      makeReq(ctx, "/api/ai/generate", {
        method: "POST",
        cookie,
        csrf,
        body: {
          mode: "drill_pack",
          topicName: "Truck capacity",
          targetLanguage: "python",
          subskillId: ctx.catalog.dag.nodes[0]!.id,
        },
      }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      persistedItemId: string;
      bundle: { dsa_problems: Array<{ statement_md: string; constraints: string[] }> };
    };

    const statement = json.bundle.dsa_problems[0]!.statement_md;
    expect(statement).not.toContain("capacity of the truck");
    expect(statement).toContain("### Inputs");
    expect(statement).toContain("`Len` (array of integers)");
    expect(statement).toContain("### Example 1");
    expect(json.bundle.dsa_problems[0]!.constraints[0]).toBe(
      "Inputs: `Len` (array of integers), `limit` (integer).",
    );

    // The learner's copy carries the same statement.
    const [row] = await ctx.db.orm
      .select()
      .from(userContentItems)
      .where(
        and(eq(userContentItems.userId, userId), eq(userContentItems.itemId, json.persistedItemId)),
      )
      .limit(1);
    expect(row?.notes ?? "").not.toContain("capacity of the truck");
    expect(row?.notes ?? "").toContain("### Inputs");
  });

  it("does not ask for a reference solution when no judge is configured", async () => {
    process.env.JUDGE_BACKEND = "disabled";
    const db = createPgliteDb();
    await runMigrations(db);
    const ctx = createAppContext({
      db,
      env: parseEnv({
        DATABASE_URL: "pglite://memory",
        ALLOW_SIGNUP: "true",
        NODE_ENV: "test",
        APP_ORIGIN: "http://localhost:3000",
        COOKIE_SECURE: "false",
        SESSION_SECRET: "self-consistency-secret-at-least-32",
      }),
    });
    const { cookie, csrf } = await proUser(ctx, "nojudge@example.com");
    let systemPrompt = "";
    useMockModel([selfContradicting], (payload) => {
      const messages = (payload as { messages?: Array<{ role: string; content: string }> })
        .messages;
      systemPrompt = messages?.find((m) => m.role === "system")?.content ?? "";
    });

    const res = await aiGeneratePostHandler(
      makeReq(ctx, "/api/ai/generate", {
        method: "POST",
        cookie,
        csrf,
        body: {
          mode: "drill_pack",
          topicName: "Truck capacity",
          targetLanguage: "python",
          subskillId: ctx.catalog.dag.nodes[0]!.id,
        },
      }),
    );
    expect(res.status).toBe(200);
    expect(systemPrompt).not.toContain("reference_solution");
    const text = await res.text();
    expect(text).not.toContain("reference_solution");
    expect(text).not.toContain("entry_fn");
  });
});
