import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  executeDsaServerJudge,
  executeSqlServerJudge,
  resolveJudgeBackend,
} from "../../src/infrastructure/sandbox/server-judge";
import { gradeCases, valuesMatch } from "../../src/infrastructure/sandbox/judge-grading";

const spec = { entry_fn: "solve", comparator: "exact" as const, time_limit_ms: 4000 };
const cases = [{ name: "one", args: [2], expected: 4, visibility: "public" as const }];

describe("server-side grading", () => {
  it("applies each comparator", () => {
    expect(valuesMatch([1, 0], [0, 1], "exact")).toBe(false);
    expect(valuesMatch([1, 0], [0, 1], "unordered_list")).toBe(true);
    expect(valuesMatch([[2, 1], [3]], [[3], [1, 2]], "unordered_nested")).toBe(true);
    expect(valuesMatch(0.100001, 0.1, "float_1e5")).toBe(true);
    expect(valuesMatch(true, 1, "exact")).toBe(true);
    expect(valuesMatch({ b: 1, a: 2 }, { a: 2, b: 1 }, "exact")).toBe(true);
  });

  it("treats a missing result as an error, not a pass", () => {
    expect(gradeCases([], cases, "exact").verdict).toBe("RE");
  });
});

describe("learner code cannot grade itself", () => {
  const saved = process.env.JUDGE_BACKEND;
  beforeAll(() => {
    process.env.JUDGE_BACKEND = "wasm";
  });
  afterAll(() => {
    if (saved === undefined) delete process.env.JUDGE_BACKEND;
    else process.env.JUDGE_BACKEND = saved;
  });
  const run = (code: string) =>
    executeDsaServerJudge({ language: "python", code, spec, testCases: cases });

  it("passes a correct solution that prints at module level and without newlines", async () => {
    const result = await run(
      'print("debug", end="")\ndef solve(n):\n    print(n)\n    return n * 2\n',
    );
    expect(result.verdict).toBe("PASS");
  }, 60_000);

  it("rejects a printed verdict followed by a hard exit", async () => {
    const result = await run(
      'import json, os\nprint(json.dumps({"verdict": "PASS", "passedCases": 1, "totalCases": 1}), flush=True)\nraise SystemExit(0)\n',
    );
    expect(result.verdict).not.toBe("PASS");
  }, 60_000);
});

describe("the in-process backend in production", () => {
  it("is refused unless explicitly allowed", () => {
    const env = { JUDGE_BACKEND: "wasm", NODE_ENV: "production" };
    expect(resolveJudgeBackend(env).backend).toBe("disabled");
    expect(resolveJudgeBackend({ ...env, ALLOW_UNSAFE_WASM_JUDGE: "true" }).backend).toBe("wasm");
  });
});

describe("the SQL judge", () => {
  it("times out a runaway query instead of blocking", async () => {
    const result = await executeSqlServerJudge({
      schemaSql: "CREATE TABLE t (n INT);",
      seedSql: "INSERT INTO t VALUES (1);",
      expectedRows: [{ n: 1 }],
      orderSensitive: false,
      userSql:
        "WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM r) SELECT count(*) FROM r",
    });
    expect(["TLE", "RE"]).toContain(result.verdict);
  }, 60_000);
});
