import type {
  CodeExecutionAdapter,
  CodeExecutionRequest,
  CodeExecutionResult,
  CodeTestCaseResult,
} from "@/application/ports/adapters";
import type { EngineConfig } from "@/domain/engine";
import type { CadenceEnv } from "../config/env";

const JUDGE0_LANGUAGE_IDS: Record<EngineConfig["target_language"], number> = {
  python: 71,
  cpp: 54,
  java: 62,
  go: 60,
};

/**
 * Fallback adapter when no external sandbox (Judge0) URL is configured (§3, §5).
 * Forces manual mode (`execution_verified: false`, evidence tier T3).
 */
export class NullAdapter implements CodeExecutionAdapter {
  readonly mode = "manual" as const;

  async execute(): Promise<CodeExecutionResult> {
    return {
      mode: "manual",
      execution_verified: false,
      reason: "No code sandbox is configured, so submissions count as self-reported.",
    };
  }
}

export interface Judge0AdapterOptions {
  baseUrl: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

interface Judge0SubmissionResponse {
  stdout?: string | null;
  stderr?: string | null;
  compile_output?: string | null;
  message?: string | null;
  status?: { id?: number; description?: string };
}

export const TOTAL_EXECUTION_BUDGET_MS = 30_000;
const JUDGE0_MAX_CONCURRENCY = 3;

/**
 * External Judge0 sandbox adapter (§5).
 * Never executes user code in the Node/Next.js process.
 */
export class Judge0Adapter implements CodeExecutionAdapter {
  readonly mode = "sandbox" as const;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly totalBudgetMs: number;

  constructor(options: Judge0AdapterOptions & { totalBudgetMs?: number }) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 12_000;
    this.totalBudgetMs = options.totalBudgetMs ?? TOTAL_EXECUTION_BUDGET_MS;
  }

  async execute(request: CodeExecutionRequest): Promise<CodeExecutionResult> {
    const languageId = JUDGE0_LANGUAGE_IDS[request.language];
    const results: CodeTestCaseResult[] = new Array(request.test_cases.length);
    const deadlineMs = Date.now() + this.totalBudgetMs;
    let nextIndex = 0;

    const runCase = async (
      tc: CodeExecutionRequest["test_cases"][number],
    ): Promise<CodeTestCaseResult> => {
      const remainingBudget = deadlineMs - Date.now();
      if (remainingBudget <= 0) {
        return {
          name: tc.name,
          passed: false,
          actual_stdout: "",
          expected_stdout: tc.expected_stdout.trim(),
          stderr: "Execution time budget exceeded.",
          status_description: "Budget Exceeded",
        };
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(this.timeoutMs, remainingBudget));

      try {
        const res = await this.fetchFn(
          `${this.baseUrl}/submissions?base64_encoded=false&wait=true`,
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
              accept: "application/json",
            },
            body: JSON.stringify({
              language_id: languageId,
              source_code: request.source_code,
              stdin: tc.input_json,
              expected_output: tc.expected_stdout,
            }),
            signal: controller.signal,
          },
        );

        if (!res.ok) {
          return {
            name: tc.name,
            passed: false,
            actual_stdout: "",
            expected_stdout: tc.expected_stdout.trim(),
            stderr: `Judge0 HTTP ${res.status}`,
            status_description: `HTTP ${res.status}`,
          };
        }

        const data = (await res.json()) as Judge0SubmissionResponse;
        const actual = (data.stdout ?? "").trim();
        const expected = tc.expected_stdout.trim();
        const errText = data.stderr ?? data.compile_output ?? data.message ?? null;
        const statusId = data.status?.id;
        const statusDesc = data.status?.description ?? "Unknown";
        const passed = actual === expected && (statusId === undefined || statusId === 3);
        return {
          name: tc.name,
          passed,
          actual_stdout: actual,
          expected_stdout: expected,
          stderr: errText,
          status_description: statusDesc,
        };
      } catch (err) {
        return {
          name: tc.name,
          passed: false,
          actual_stdout: "",
          expected_stdout: tc.expected_stdout.trim(),
          stderr: err instanceof Error ? err.message : "Sandbox execution failed.",
          status_description: "Sandbox Error",
        };
      } finally {
        clearTimeout(timer);
      }
    };

    const workerCount = Math.min(JUDGE0_MAX_CONCURRENCY, request.test_cases.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (nextIndex < request.test_cases.length) {
        const idx = nextIndex;
        nextIndex += 1;
        const tc = request.test_cases[idx];
        if (!tc) break;
        results[idx] = await runCase(tc);
      }
    });
    await Promise.all(workers);

    const allPassed = results.length > 0 && results.every((r) => r.passed);
    return {
      mode: "sandbox",
      execution_verified: true,
      all_passed: allPassed,
      results,
    };
  }
}

export function createCodeExecutionAdapter(
  env: Pick<CadenceEnv, "JUDGE0_URL">,
  fetchFn?: typeof fetch,
): CodeExecutionAdapter {
  if (!env.JUDGE0_URL) {
    return new NullAdapter();
  }
  return new Judge0Adapter({
    baseUrl: env.JUDGE0_URL,
    ...(fetchFn ? { fetchFn } : {}),
  });
}
