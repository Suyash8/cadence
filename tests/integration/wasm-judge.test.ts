import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  bindRequestContext,
  createAppContext,
  type AppContext,
} from "../../src/app/api/_lib/runtime";
import { POST as attemptsPostHandler } from "../../src/app/api/attempts/route";
import { POST as signupPostHandler } from "../../src/app/api/auth/signup/route";
import { POST as judgeSubmitPostHandler } from "../../src/app/api/judge/submit/route";
import { parseEnv } from "../../src/infrastructure/config/env";
import { createPgliteDb } from "../../src/infrastructure/db/client";
import { runMigrations } from "../../src/infrastructure/db/migrate";
import {
  executeDsaServerJudge,
  probeJudgeBackend,
  resolveJudgeBackend,
  type ServerJudgeSpec,
  type ServerJudgeTestCase,
} from "../../src/infrastructure/sandbox/server-judge";
import {
  disposeWasmPythonRuntime,
  isWasmPythonRuntimeWarm,
} from "../../src/infrastructure/sandbox/pyodide-runner";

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

const SPEC: ServerJudgeSpec = { entry_fn: "solve", comparator: "exact" };
const CASES: ServerJudgeTestCase[] = [
  { name: "public_case_1", args: [2], expected: 4, visibility: "public" },
  { name: "hidden_case_2", args: [5], expected: 10, visibility: "hidden" },
  { name: "hidden_case_3", args: [11], expected: "SECRET-HIDDEN-ANSWER", visibility: "hidden" },
];

const PASSING = "def solve(x):\n    return x * 2 if x != 11 else 'SECRET-HIDDEN-ANSWER'\n";
const FAILING = "def solve(x):\n    return x\n";

describe("wasm judge: backend selection", () => {
  const saved = process.env.JUDGE_BACKEND;
  afterEach(() => {
    if (saved === undefined) delete process.env.JUDGE_BACKEND;
    else process.env.JUDGE_BACKEND = saved;
  });

  it("selects the wasm backend without a host URL, and leaves piston and disabled untouched", () => {
    expect(resolveJudgeBackend({ JUDGE_BACKEND: "wasm" }).backend).toBe("wasm");
    expect(resolveJudgeBackend({ JUDGE_BACKEND: "WASM" }).backend).toBe("wasm");
    expect(resolveJudgeBackend({ JUDGE_BACKEND: "pyodide" }).backend).toBe("wasm");
    expect(resolveJudgeBackend({ JUDGE_BACKEND: "disabled" }).backend).toBe("disabled");
    expect(resolveJudgeBackend({ JUDGE_BACKEND: "piston" }).backend).toBe("disabled");
    expect(
      resolveJudgeBackend({ JUDGE_BACKEND: "piston", PISTON_URL: "http://piston:2000/" }),
    ).toEqual({ backend: "piston", url: "http://piston:2000", apiKey: "" });
    expect(resolveJudgeBackend({})).toEqual({ backend: "disabled", url: "", apiKey: "" });
  });

  it("probes wasm as configured, reachable, and Python-only", async () => {
    const probe = await probeJudgeBackend({ JUDGE_BACKEND: "wasm" });
    expect(probe.backend).toBe("wasm");
    expect(probe.configured).toBe(true);
    expect(probe.reachable).toBe(true);
    expect(probe.availableLanguages).toEqual(["python"]);
  });

  it("refuses C++, Java and Go with a typed flag instead of running them", async () => {
    process.env.JUDGE_BACKEND = "wasm";
    const result = await executeDsaServerJudge({
      language: "cpp",
      code: "int main(){}",
      spec: SPEC,
      testCases: CASES,
    });
    expect(result.verdict).toBe("UNCONFIGURED");
    expect(result.unsupportedLanguage).toBe(true);
    expect(result.verified).toBe(false);
    expect(result.totalCases).toBe(3);
  });
});

describe("wasm judge: real Pyodide execution", () => {
  const saved = process.env.JUDGE_BACKEND;

  beforeAll(() => {
    process.env.JUDGE_BACKEND = "wasm";
  });

  afterEach(() => {
    process.env.JUDGE_BACKEND = "wasm";
  });

  afterAll(async () => {
    if (saved === undefined) delete process.env.JUDGE_BACKEND;
    else process.env.JUDGE_BACKEND = saved;
    await disposeWasmPythonRuntime();
  });

  it(
    "passes a correct Python solution and fails a wrong one, in the same warm interpreter",
    { timeout: 60_000 },
    async () => {
      const pass = await executeDsaServerJudge({
        language: "python",
        code: PASSING,
        spec: SPEC,
        testCases: CASES,
      });
      expect(pass.verdict).toBe("PASS");
      expect(pass.passedCases).toBe(3);
      expect(pass.totalCases).toBe(3);
      expect(pass.failureSummary).toBeNull();
      expect(pass.verified).toBe(true);
      expect(isWasmPythonRuntimeWarm()).toBe(true);

      const fail = await executeDsaServerJudge({
        language: "python",
        code: FAILING,
        spec: SPEC,
        testCases: CASES,
      });
      expect(fail.verdict).toBe("WA");
      expect(fail.passedCases).toBe(0);
      expect(fail.verified).toBe(true);
      expect(fail.failureSummary).toContain("Wrong Answer");
      // The failing case named in the summary is the public one; hidden case bodies stay hidden.
      expect(fail.failureSummary).not.toContain("SECRET-HIDDEN-ANSWER");
    },
  );

  it(
    "never returns a hidden case's expected value, even when it fails on that case",
    { timeout: 60_000 },
    async () => {
      const result = await executeDsaServerJudge({
        language: "python",
        code: "def solve(x):\n    return 'nope'\n",
        spec: SPEC,
        testCases: CASES,
      });
      expect(result.verdict).toBe("WA");
      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain("SECRET-HIDDEN-ANSWER");
      expect(serialized).not.toContain('"expected"');
      expect(serialized).not.toContain('"args"');
      expect(Object.keys(result).sort()).toEqual([
        "failureSummary",
        "passedCases",
        "runtimeMs",
        "totalCases",
        "verdict",
        "verified",
      ]);
    },
  );

  it("kills a run that overruns the wall clock and reports TLE", { timeout: 60_000 }, async () => {
    const result = await executeDsaServerJudge({
      language: "python",
      code: "def solve(x):\n    while True:\n        pass\n",
      spec: { ...SPEC, time_limit_ms: 500 },
      testCases: CASES,
    });
    expect(result.verdict).toBe("TLE");
    expect(result.verified).toBe(true);
    expect(result.failureSummary).toBe("Time Limit Exceeded.");
    // The killed interpreter is gone; the next request boots a fresh one and still works.
    expect(isWasmPythonRuntimeWarm()).toBe(false);
    const after = await executeDsaServerJudge({
      language: "python",
      code: PASSING,
      spec: SPEC,
      testCases: CASES,
    });
    expect(after.verdict).toBe("PASS");
  });

  it(
    "has no host bridge and no host filesystem inside the sandbox",
    { timeout: 60_000 },
    async () => {
      const jsEscape = await executeDsaServerJudge({
        language: "python",
        code: "import js\ndef solve(x):\n    return x\n",
        spec: SPEC,
        testCases: [CASES[0]!],
      });
      // A module-level import failure is a compile error to the harness, the same as on Piston.
      expect(["CE", "RE"]).toContain(jsEscape.verdict);
      expect(jsEscape.failureSummary).toContain("ImportError");

      const fsEscape = await executeDsaServerJudge({
        language: "python",
        code: "def solve(x):\n    return open('/etc/passwd').read()\n",
        spec: SPEC,
        testCases: [CASES[0]!],
      });
      expect(fsEscape.verdict).toBe("RE");
      expect(fsEscape.failureSummary).toMatch(/FileNotFoundError|No such file/);
    },
  );

  it("survives a submission that poisons the interpreter", { timeout: 60_000 }, async () => {
    const poison = await executeDsaServerJudge({
      language: "python",
      code: "import sys\nsys.modules['json'] = None\nsys.stdout = None\ndef solve(x):\n    return x * 2 if x != 11 else 'SECRET-HIDDEN-ANSWER'\n",
      spec: SPEC,
      testCases: CASES,
    });
    expect(["PASS", "RE", "UNCONFIGURED"]).toContain(poison.verdict);
    const after = await executeDsaServerJudge({
      language: "python",
      code: PASSING,
      spec: SPEC,
      testCases: CASES,
    });
    expect(after.verdict).toBe("PASS");
  });
});

describe("wasm judge: submit route", () => {
  const saved = process.env.JUDGE_BACKEND;

  afterAll(async () => {
    if (saved === undefined) delete process.env.JUDGE_BACKEND;
    else process.env.JUDGE_BACKEND = saved;
    await disposeWasmPythonRuntime();
  });

  it(
    "records the server's verdict, derives solved from it, and refuses an unsupported language",
    { timeout: 90_000 },
    async () => {
      process.env.JUDGE_BACKEND = "wasm";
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
              email: "wasm-judge@example.com",
              password: "correct-horse-battery",
              timezone: "UTC",
            },
          }),
        );
        expect(signupRes.status).toBe(201);
        const cookie = (signupRes.headers.get("set-cookie") ?? "").split(";")[0]!;
        const { csrfToken } = (await signupRes.json()) as { csrfToken: string };

        // A wrong answer is the server's verdict, and the response carries nothing but the verdict.
        const wrong = await judgeSubmitPostHandler(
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
        expect(wrong.status).toBe(200);
        const wrongJson = (await wrong.json()) as Record<string, unknown>;
        expect(wrongJson.verdict).toBe("WA");
        expect(Object.keys(wrongJson).sort()).toEqual([
          "failureSummary",
          "passedCases",
          "runtimeMs",
          "totalCases",
          "verdict",
        ]);
        expect(JSON.stringify(wrongJson)).not.toContain('"expected"');

        const missAttempt = await attemptsPostHandler(
          makeReq(ctx, "/api/attempts", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: { clientEventId: "wasm-miss-1", itemId: "dsa.two-sum" },
          }),
        );
        expect(missAttempt.status).toBe(200);
        const missJson = (await missAttempt.json()) as {
          attempt: { solved: boolean; tier: string };
        };
        expect(missJson.attempt.solved).toBe(false);

        // A correct answer is a verified pass, and /api/attempts derives solved from it.
        const right = await judgeSubmitPostHandler(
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
        expect(right.status).toBe(200);
        const rightJson = (await right.json()) as {
          verdict: string;
          passedCases: number;
          totalCases: number;
        };
        expect(rightJson.verdict).toBe("PASS");
        expect(rightJson.passedCases).toBe(rightJson.totalCases);

        const hitAttempt = await attemptsPostHandler(
          makeReq(ctx, "/api/attempts", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: { clientEventId: "wasm-hit-1", itemId: "dsa.two-sum" },
          }),
        );
        expect(hitAttempt.status).toBe(200);
        const hitJson = (await hitAttempt.json()) as { attempt: { solved: boolean; tier: string } };
        expect(hitJson.attempt.solved).toBe(true);
        expect(hitJson.attempt.tier).toBe("T1");

        // C++ is refused plainly, and the refusal is not recorded as a submission.
        const cpp = await judgeSubmitPostHandler(
          makeReq(ctx, "/api/judge/submit", {
            method: "POST",
            cookie,
            csrf: csrfToken,
            body: { itemId: "dsa.two-sum", language: "cpp", code: "int main(){}" },
          }),
        );
        expect(cpp.status).toBe(503);
        const cppJson = (await cpp.json()) as { code: string };
        expect(cppJson.code).toBe("SANDBOX_LANGUAGE_UNSUPPORTED");
      } finally {
        await db.close();
      }
    },
  );

  it("leaves the disabled backend exactly as it was", { timeout: 60_000 }, async () => {
    process.env.JUDGE_BACKEND = "disabled";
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
            email: "wasm-disabled@example.com",
            password: "correct-horse-battery",
            timezone: "UTC",
          },
        }),
      );
      const cookie = (signupRes.headers.get("set-cookie") ?? "").split(";")[0]!;
      const { csrfToken } = (await signupRes.json()) as { csrfToken: string };
      const res = await judgeSubmitPostHandler(
        makeReq(ctx, "/api/judge/submit", {
          method: "POST",
          cookie,
          csrf: csrfToken,
          body: {
            itemId: "dsa.two-sum",
            language: "python",
            code: "def two_sum(n, t):\n    return []\n",
          },
        }),
      );
      expect(res.status).toBe(503);
      expect(((await res.json()) as { code: string }).code).toBe("SANDBOX_NOT_CONFIGURED");
    } finally {
      await db.close();
    }
  });
});
