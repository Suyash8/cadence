import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  Judge0Adapter,
  NullAdapter,
  createCodeExecutionAdapter,
} from "../../src/infrastructure/adapters/code-execution-adapter";
import { LeetCodeGraphQLAdapter } from "../../src/infrastructure/adapters/leetcode-adapter";
import { parseEnv } from "../../src/infrastructure/config/env";

function readFixture(name: string): unknown {
  const filePath = path.join(process.cwd(), "tests", "fixtures", name);
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
}

describe("External adapters (offline fixtures & sandbox/manual fallback)", () => {
  it("parses recorded LeetCode GraphQL success and error fixtures", async () => {
    const successPayload = readFixture("leetcode-sync-success.json");
    const successFetch: typeof fetch = async () =>
      new Response(JSON.stringify(successPayload), {
        status: 200,
        headers: { "content-type": "application/json" },
      });

    const adapter = new LeetCodeGraphQLAdapter({
      fetchFn: successFetch,
      retryDelayMs: 0,
    });
    const okRes = await adapter.fetchRecentAccepted("cadence_tester", 10);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.username).toBe("cadence_tester");
      expect(okRes.submissions).toHaveLength(3);
      expect(okRes.submissions[0]?.titleSlug).toBe("two-sum");
    }

    const errorPayload = readFixture("leetcode-sync-error.json");
    const errAdapter = new LeetCodeGraphQLAdapter({
      fetchFn: async () =>
        new Response(JSON.stringify(errorPayload), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      retryDelayMs: 0,
    });
    const errRes = await errAdapter.fetchRecentAccepted("missing_user");
    expect(errRes).toEqual({
      ok: false,
      unavailable: true,
      reason: "That user does not exist.",
    });
  });

  it("retries transient HTTP 429/500 and handles AbortError/malformed JSON gracefully", async () => {
    let calls = 0;
    const retryAdapter = new LeetCodeGraphQLAdapter({
      fetchFn: async () => {
        calls += 1;
        if (calls < 3) {
          return new Response("rate limited", { status: 429 });
        }
        return new Response(JSON.stringify(readFixture("leetcode-sync-success.json")), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
      maxRetries: 2,
      retryDelayMs: 0,
    });
    const retryRes = await retryAdapter.fetchRecentAccepted("cadence_tester");
    expect(retryRes.ok).toBe(true);
    expect(calls).toBe(3);

    const abortAdapter = new LeetCodeGraphQLAdapter({
      fetchFn: async () => {
        const err = new Error("Aborted");
        err.name = "AbortError";
        throw err;
      },
      maxRetries: 1,
      retryDelayMs: 0,
      timeoutMs: 25,
    });
    const abortRes = await abortAdapter.fetchRecentAccepted("cadence_tester");
    expect(abortRes.ok).toBe(false);
    if (!abortRes.ok) {
      expect(abortRes.unavailable).toBe(true);
      expect(abortRes.reason).toContain("timed out");
    }

    const badJsonAdapter = new LeetCodeGraphQLAdapter({
      fetchFn: async () => new Response("not json{{{", { status: 200 }),
      maxRetries: 0,
      retryDelayMs: 0,
    });
    const badRes = await badJsonAdapter.fetchRecentAccepted("cadence_tester");
    expect(badRes.ok).toBe(false);
    if (!badRes.ok) {
      expect(badRes.unavailable).toBe(true);
    }
  });

  it.skipIf(process.env.LIVE_LEETCODE_TEST !== "1")(
    "optional live LeetCode GraphQL smoke test (env-gated)",
    async () => {
      const live = new LeetCodeGraphQLAdapter();
      const res = await live.fetchRecentAccepted("neal_wu", 5);
      expect(res.ok || res.unavailable).toBe(true);
    },
  );

  it("NullAdapter returns manual mode (execution_verified=false) and Judge0Adapter maps languages and verdicts", async () => {
    const nullEnv = parseEnv({ DATABASE_URL: "pglite://mem", JUDGE0_URL: "" });
    const fallback = createCodeExecutionAdapter(nullEnv);
    expect(fallback).toBeInstanceOf(NullAdapter);
    const manualRes = await fallback.execute({
      language: "python",
      source_code: "print(1)",
      test_cases: [{ name: "t1", input_json: "{}", expected_stdout: "1" }],
    });
    expect(manualRes.mode).toBe("manual");
    expect(manualRes.execution_verified).toBe(false);

    const seenPayloads: Array<{ language_id: number; stdin: string }> = [];
    const judge0 = new Judge0Adapter({
      baseUrl: "https://judge0.local/",
      fetchFn: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          language_id: number;
          stdin: string;
        };
        seenPayloads.push(body);
        const stdout = body.stdin === "pass" ? "42\n" : "0\n";
        return new Response(
          JSON.stringify({ stdout, stderr: null, status: { id: 3, description: "Accepted" } }),
          { status: 200 },
        );
      },
    });

    const passRes = await judge0.execute({
      language: "cpp",
      source_code: "int main(){}",
      test_cases: [{ name: "c1", input_json: "pass", expected_stdout: "42" }],
    });
    expect(seenPayloads[0]?.language_id).toBe(54);
    expect(passRes.mode).toBe("sandbox");
    if (passRes.mode === "sandbox") {
      expect(passRes.execution_verified).toBe(true);
      expect(passRes.all_passed).toBe(true);
    }

    const partialRes = await judge0.execute({
      language: "go",
      source_code: "package main",
      test_cases: [
        { name: "c1", input_json: "pass", expected_stdout: "42" },
        { name: "c2", input_json: "fail", expected_stdout: "42" },
      ],
    });
    expect(seenPayloads[1]?.language_id).toBe(60);
    if (partialRes.mode === "sandbox") {
      expect(partialRes.all_passed).toBe(false);
      expect(partialRes.results[1]?.passed).toBe(false);
    }
  });
});
