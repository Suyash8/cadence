import { afterEach, describe, expect, it, vi } from "vitest";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { POST as aiGeneratePostHandler } from "@/app/api/ai/generate/route";
import { POST as signupPostHandler } from "@/app/api/auth/signup/route";
import { parseEnv } from "@/infrastructure/config/env";
import { createPgliteDb } from "@/infrastructure/db/client";
import { runMigrations } from "@/infrastructure/db/migrate";
import { userEntitlements } from "@/infrastructure/db/schema";
import { probeJudgeBackend } from "@/infrastructure/sandbox/server-judge";

// Layer 3 only exists where a judge can execute code. The wasm backend runs in-process, so the
// probe reports whether this environment can actually run the check; where it cannot, the suite
// skips rather than pretending to have proven it.
const wasmProbe = await probeJudgeBackend({ JUDGE_BACKEND: "wasm" });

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

const drill = (referenceSolution: string) => ({
  title: "Truck loading drill",
  prompt: "Given Len and limit, return how many loads fit without exceeding the limit.",
  hints: ["Add one load at a time.", "Stop when the next load would overflow."],
  archetype: "greedy",
  difficulty_elo: 1300,
  par_minutes: 20,
  complexity_target: { time: "O(n)", space: "O(1)" },
  entry_fn: "count_loads",
  reference_solution: referenceSolution,
  test_cases: [
    { id: "tc_1", input_json: '{"Len":[3,1,2],"limit":5}', expected_json: "2", is_sample: true },
    { id: "tc_2", input_json: '{"Len":[1],"limit":1}', expected_json: "1", is_sample: true },
  ],
});

function useMockModel(output: unknown, capture?: (body: unknown) => void) {
  process.env.AI_PROVIDER = "openai_compatible";
  process.env.AI_API_KEY = "test-key";
  process.env.AI_BASE_URL = "https://mock-ai.local/v1";
  process.env.AI_MODEL = "mock-model";
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    capture?.(JSON.parse(String(init?.body ?? "{}")) as unknown);
    return new Response(
      JSON.stringify({ choices: [{ message: { content: JSON.stringify(output) } }] }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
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
  return { cookie, csrf: csrfToken };
}

async function makeContext() {
  const db = createPgliteDb();
  await runMigrations(db);
  return createAppContext({
    db,
    env: parseEnv({
      DATABASE_URL: "pglite://memory",
      ALLOW_SIGNUP: "true",
      NODE_ENV: "test",
      APP_ORIGIN: "http://localhost:3000",
      COOKIE_SECURE: "false",
      SESSION_SECRET: "reference-solution-secret-at-least-32",
    }),
  });
}

describe.skipIf(!wasmProbe.configured)(
  "layer 3: the reference solution runs on the wasm judge",
  () => {
    it(
      "asks for entry_fn and reference_solution once a judge exists",
      { timeout: 120_000 },
      async () => {
        process.env.JUDGE_BACKEND = "wasm";
        const ctx = await makeContext();
        const { cookie, csrf } = await proUser(ctx, "asks@example.com");
        let systemPrompt = "";
        useMockModel(drill("def count_loads(Len, limit):\n    return 0\n"), (payload) => {
          const messages = (payload as { messages?: Array<{ role: string; content: string }> })
            .messages;
          systemPrompt = messages?.find((m) => m.role === "system")?.content ?? "";
        });

        await aiGeneratePostHandler(
          makeReq(ctx, "/api/ai/generate", {
            method: "POST",
            cookie,
            csrf,
            body: {
              mode: "drill_pack",
              topicName: "Truck loading",
              targetLanguage: "python",
              subskillId: ctx.catalog.dag.nodes[0]!.id,
            },
          }),
        );

        expect(systemPrompt).toContain("reference_solution");
        expect(systemPrompt).toContain("entry_fn");
      },
    );

    it(
      "rejects a drill whose own reference solution fails its own cases",
      { timeout: 120_000 },
      async () => {
        process.env.JUDGE_BACKEND = "wasm";
        const ctx = await makeContext();
        const { cookie, csrf } = await proUser(ctx, "fails@example.com");
        // Returns 0 for both cases, so the generator's own solution cannot pass its own cases.
        useMockModel(drill("def count_loads(Len, limit):\n    return 0\n"));

        const res = await aiGeneratePostHandler(
          makeReq(ctx, "/api/ai/generate", {
            method: "POST",
            cookie,
            csrf,
            body: {
              mode: "drill_pack",
              topicName: "Truck loading",
              targetLanguage: "python",
              subskillId: ctx.catalog.dag.nodes[0]!.id,
            },
          }),
        );

        expect(res.status).toBe(502);
        const json = (await res.json()) as { code: string; issues: string[] };
        expect(json.code).toBe("AI_DRILL_INCONSISTENT");
        expect(json.issues.join(" ").toLowerCase()).toContain("reference solution");
      },
    );

    it(
      "accepts a drill whose own reference solution passes its own cases",
      { timeout: 120_000 },
      async () => {
        process.env.JUDGE_BACKEND = "wasm";
        const ctx = await makeContext();
        const { cookie, csrf } = await proUser(ctx, "passes@example.com");
        useMockModel(
          drill(
            [
              "def count_loads(Len, limit):",
              "    total = 0",
              "    loads = 0",
              "    for load in Len:",
              "        if total + load <= limit:",
              "            total += load",
              "            loads += 1",
              "    return loads",
              "",
            ].join("\n"),
          ),
        );

        const res = await aiGeneratePostHandler(
          makeReq(ctx, "/api/ai/generate", {
            method: "POST",
            cookie,
            csrf,
            body: {
              mode: "drill_pack",
              topicName: "Truck loading",
              targetLanguage: "python",
              subskillId: ctx.catalog.dag.nodes[0]!.id,
            },
          }),
        );

        expect(res.status).toBe(200);
        const text = await res.text();
        // The solution never leaves the route.
        expect(text).not.toContain("count_loads(Len, limit)");
        expect(text).not.toContain("reference_solution");
      },
    );
  },
);
