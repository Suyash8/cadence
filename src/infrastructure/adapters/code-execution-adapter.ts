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
      reason: "No sandbox URL configured (NullAdapter manual mode).",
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

/**
 * External Judge0 sandbox adapter (§5).
 * Never executes user code in the Node/Next.js process.
 */
export class Judge0Adapter implements CodeExecutionAdapter {
  readonly mode = "sandbox" as const;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: Judge0AdapterOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 12_000;
  }

  async execute(request: CodeExecutionRequest): Promise<CodeExecutionResult> {
    const languageId = JUDGE0_LANGUAGE_IDS[request.language];
    const results: CodeTestCaseResult[] = [];
    let allPassed = request.test_cases.length > 0;

    for (const tc of request.test_cases) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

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
          allPassed = false;
          results.push({
            name: tc.name,
            passed: false,
            actual_stdout: "",
            expected_stdout: tc.expected_stdout.trim(),
            stderr: `Judge0 HTTP ${res.status}`,
            status_description: `HTTP ${res.status}`,
          });
          continue;
        }

        const data = (await res.json()) as Judge0SubmissionResponse;
        const actual = (data.stdout ?? "").trim();
        const expected = tc.expected_stdout.trim();
        const errText = data.stderr ?? data.compile_output ?? data.message ?? null;
        const statusId = data.status?.id;
        const statusDesc = data.status?.description ?? "Unknown";
        const passed = actual === expected && (statusId === undefined || statusId === 3);
        if (!passed) {
          allPassed = false;
        }
        results.push({
          name: tc.name,
          passed,
          actual_stdout: actual,
          expected_stdout: expected,
          stderr: errText,
          status_description: statusDesc,
        });
      } catch (err) {
        allPassed = false;
        results.push({
          name: tc.name,
          passed: false,
          actual_stdout: "",
          expected_stdout: tc.expected_stdout.trim(),
          stderr: err instanceof Error ? err.message : "Sandbox execution failed.",
          status_description: "Sandbox Error",
        });
      } finally {
        clearTimeout(timer);
      }
    }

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
