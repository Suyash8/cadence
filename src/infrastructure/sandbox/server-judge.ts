import { runSqlInWorker } from "./sql-judge-runner";
import { randomBytes } from "node:crypto";
import { gradeCases, type CaseOutput } from "./judge-grading";
// src/infrastructure/sandbox/server-judge.ts
// Env-driven server-side code & SQL judge.
// Supports JUDGE_BACKEND = "piston" | "remote_http" | "wasm" | "disabled".
// Never executes untrusted user code through a host python3 process: the "wasm" backend runs it
// inside Pyodide (WebAssembly) on a worker thread, and Piston runs it in a container elsewhere.
import { DEFAULT_SQL_TRAPS, diffSqlResult } from "@/lib/ux/sqlCellDiff";
import {
  isPyodideRuntimeAvailable,
  runPythonInWasm,
} from "@/infrastructure/sandbox/pyodide-runner";

export type JudgeBackendKind = "piston" | "remote_http" | "wasm" | "disabled";
export type JudgeVerdict = "PASS" | "WA" | "TLE" | "RE" | "CE" | "UNCONFIGURED";
export type CodeLanguage = "python" | "cpp" | "java" | "go";

export interface ServerJudgeSpec {
  entry_fn: string;
  comparator?: string;
  time_limit_ms?: number;
}

export interface ServerJudgeTestCase {
  name: string;
  args?: unknown[] | undefined;
  input?: string | undefined;
  expected?: unknown;
  visibility?: "public" | "hidden" | undefined;
}

export interface ServerJudgeResult {
  verdict: JudgeVerdict;
  passedCases: number;
  totalCases: number;
  runtimeMs: number;
  failureSummary: string | null;
  verified: boolean;
  /** Set when the configured backend cannot run the requested language at all. */
  unsupportedLanguage?: boolean;
}

export interface JudgeBackendProbe {
  backend: JudgeBackendKind;
  configured: boolean;
  reachable: boolean;
  availableLanguages: CodeLanguage[];
}

export function resolveJudgeBackend(env: Record<string, string | undefined> = process.env): {
  backend: JudgeBackendKind;
  url: string;
  apiKey: string;
} {
  const explicit = (env.JUDGE_BACKEND ?? "").trim().toLowerCase();
  const pistonUrl = (env.PISTON_URL ?? env.PISTON_API_URL ?? "").trim();
  const remoteUrl = (env.REMOTE_JUDGE_URL ?? "").trim();
  const apiKey = (env.REMOTE_JUDGE_API_KEY ?? "").trim();

  if (explicit === "disabled" || explicit === "none") {
    return { backend: "disabled", url: "", apiKey: "" };
  }
  if (explicit === "piston") {
    return pistonUrl
      ? { backend: "piston", url: pistonUrl.replace(/\/+$/, ""), apiKey: "" }
      : { backend: "disabled", url: "", apiKey: "" };
  }
  if (explicit === "remote_http") {
    return remoteUrl
      ? { backend: "remote_http", url: remoteUrl.replace(/\/+$/, ""), apiKey }
      : { backend: "disabled", url: "", apiKey: "" };
  }
  if (explicit === "wasm" || explicit === "wasm_pyodide" || explicit === "pyodide") {
    // In-process WebAssembly. No host, no container, no URL: it either has the pyodide package or
    // it is not usable, and probeJudgeBackend reports which.
    // It runs learner code inside the app process, and a Python import hook is not a security
    // boundary: the code can reach process.env. Production has to opt in knowingly.
    if (env.NODE_ENV === "production" && env.ALLOW_UNSAFE_WASM_JUDGE !== "true") {
      return { backend: "disabled", url: "", apiKey: "" };
    }
    return { backend: "wasm", url: "", apiKey: "" };
  }

  // Auto-detect when JUDGE_BACKEND is omitted
  if (pistonUrl) return { backend: "piston", url: pistonUrl.replace(/\/+$/, ""), apiKey: "" };
  if (remoteUrl) return { backend: "remote_http", url: remoteUrl.replace(/\/+$/, ""), apiKey };
  return { backend: "disabled", url: "", apiKey: "" };
}

export async function probeJudgeBackend(
  env: Record<string, string | undefined> = process.env,
  timeoutMs = 2000,
): Promise<JudgeBackendProbe> {
  const { backend, url, apiKey } = resolveJudgeBackend(env);
  if (backend === "wasm") {
    // Probing must not boot the interpreter: a page load would pay the cold start and the memory.
    // What the probe can honestly report is whether the runtime is installed.
    const installed = isPyodideRuntimeAvailable();
    return {
      backend: "wasm",
      configured: installed,
      reachable: installed,
      availableLanguages: installed ? ["python"] : [],
    };
  }
  if (backend === "disabled" || !url) {
    return { backend: "disabled", configured: false, reachable: false, availableLanguages: [] };
  }

  if (backend === "piston") {
    try {
      const res = await fetch(`${url}/api/v2/runtimes`, {
        method: "GET",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        return { backend: "piston", configured: true, reachable: false, availableLanguages: [] };
      }
      const runtimes = (await res.json()) as Array<{ language?: string; aliases?: string[] }>;
      const names = new Set<string>();
      for (const r of Array.isArray(runtimes) ? runtimes : []) {
        if (r.language) names.add(r.language.toLowerCase());
        for (const a of r.aliases ?? []) names.add(a.toLowerCase());
      }
      const langs: CodeLanguage[] = [];
      if (names.has("python") || names.has("python3") || names.has("py")) langs.push("python");
      if (names.has("c++") || names.has("cpp") || names.has("gcc") || names.has("g++"))
        langs.push("cpp");
      if (names.has("java")) langs.push("java");
      if (names.has("go") || names.has("golang")) langs.push("go");
      return { backend: "piston", configured: true, reachable: true, availableLanguages: langs };
    } catch {
      return { backend: "piston", configured: true, reachable: false, availableLanguages: [] };
    }
  }

  // remote_http backend probe
  try {
    const res = await fetch(`${url}/health`, {
      method: "GET",
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      return { backend: "remote_http", configured: true, reachable: false, availableLanguages: [] };
    }
    const body = (await res.json()) as { languages?: string[] };
    const valid = new Set<CodeLanguage>(["python", "cpp", "java", "go"]);
    const langs = Array.isArray(body.languages)
      ? body.languages.filter((l): l is CodeLanguage => valid.has(l as CodeLanguage))
      : [];
    return { backend: "remote_http", configured: true, reachable: true, availableLanguages: langs };
  } catch {
    return { backend: "remote_http", configured: true, reachable: false, availableLanguages: [] };
  }
}

const PYTHON_HARNESS = `
import sys, json, io, time, contextlib

def _payload():
    # The Piston backend hands the payload over on stdin. The WebAssembly backend injects it as a
    # module global instead, because there is no stdin to write to inside the interpreter.
    try:
        raw = _CADENCE_PAYLOAD
    except NameError:
        raw = sys.stdin.read()
    return json.loads(raw)

def main():
    payload = _payload()
    user_code = payload["code"]
    entry = payload["spec"].get("entry_fn", "solve")
    cases = payload["cases"]
    marker = payload["marker"]
    t_start = time.perf_counter()

    def emit(body):
        body["runtimeMs"] = round((time.perf_counter() - t_start) * 1000)
        sys.stdout.write("\\n" + marker + " " + json.dumps(body) + "\\n")
        sys.stdout.flush()

    ns = {"__name__": "__cadence__"}
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            exec(compile(user_code, "<solution.py>", "exec"), ns)
    except Exception as exc:
        emit({"compileError": f"Compilation/syntax error: {type(exc).__name__}: {str(exc)[:240]}"})
        return

    fn = ns.get(entry)
    if not callable(fn):
        emit({"compileError": f"Required function '{entry}' was not found."})
        return

    results = []
    for tc in cases:
        try:
            with contextlib.redirect_stdout(io.StringIO()):
                actual = fn(*tc.get("args", []))
            results.append({"ok": True, "value": json.loads(json.dumps(actual, allow_nan=False))})
        except Exception as exc:
            results.append({"ok": False, "error": f"{type(exc).__name__}: {str(exc)[:160]}"})
    emit({"results": results})

if __name__ == "__main__":
    main()
`;

interface RawJudgeJson {
  verdict?: string;
  passedCases?: number;
  totalCases?: number;
  runtimeMs?: number;
  failureSummary?: string | null;
}

function parseHarnessOutput(
  stdout: string,
  totalCases: number,
  fallbackMs: number,
): ServerJudgeResult {
  const trimmed = stdout.trim();
  const lastLine = trimmed.split("\n").pop() ?? "";
  try {
    const parsed = JSON.parse(lastLine) as RawJudgeJson;
    const verdict =
      parsed.verdict === "PASS" ||
      parsed.verdict === "WA" ||
      parsed.verdict === "TLE" ||
      parsed.verdict === "RE" ||
      parsed.verdict === "CE"
        ? parsed.verdict
        : "RE";
    return {
      verdict,
      passedCases: typeof parsed.passedCases === "number" ? parsed.passedCases : 0,
      totalCases: typeof parsed.totalCases === "number" ? parsed.totalCases : totalCases,
      runtimeMs: typeof parsed.runtimeMs === "number" ? parsed.runtimeMs : fallbackMs,
      failureSummary: typeof parsed.failureSummary === "string" ? parsed.failureSummary : null,
      verified: true,
    };
  } catch {
    return {
      verdict: "RE",
      passedCases: 0,
      totalCases,
      runtimeMs: fallbackMs,
      failureSummary: "Judge harness produced malformed output.",
      verified: true,
    };
  }
}

function sandboxPayload(
  code: string,
  spec: ServerJudgeSpec,
  cases: readonly ServerJudgeTestCase[],
): { marker: string; json: string } {
  const marker = `__CADENCE_JUDGE_${randomBytes(16).toString("hex")}__`;
  return {
    marker,
    // Arguments only. Expected values stay on this side of the boundary.
    json: JSON.stringify({
      code,
      spec,
      marker,
      cases: cases.map((tc) => ({ args: tc.args ?? [] })),
    }),
  };
}

function gradeHarnessOutput(
  stdout: string,
  marker: string,
  spec: ServerJudgeSpec,
  cases: readonly ServerJudgeTestCase[],
  fallbackMs: number,
): ServerJudgeResult {
  const totalCases = cases.length;
  const fail = (verdict: "RE" | "CE", failureSummary: string): ServerJudgeResult => ({
    verdict,
    passedCases: 0,
    totalCases,
    runtimeMs: fallbackMs,
    failureSummary,
    verified: true,
  });
  const at = stdout.lastIndexOf(`${marker} `);
  if (at < 0) return fail("RE", "The solution exited before the tests finished.");
  try {
    const body = JSON.parse(stdout.slice(at + marker.length + 1).split("\n")[0] ?? "") as {
      compileError?: string;
      results?: CaseOutput[];
      runtimeMs?: number;
    };
    if (body.compileError) return fail("CE", body.compileError);
    if (!Array.isArray(body.results)) return fail("RE", "Judge harness produced malformed output.");
    return {
      ...gradeCases(body.results, cases, spec.comparator ?? "exact"),
      totalCases,
      runtimeMs: typeof body.runtimeMs === "number" ? body.runtimeMs : fallbackMs,
      verified: true,
    };
  } catch {
    return fail("RE", "Judge harness produced malformed output.");
  }
}

const LANGUAGE_LABELS: Record<CodeLanguage, string> = {
  python: "Python",
  cpp: "C++",
  java: "Java",
  go: "Go",
};

/**
 * Runs the same harness the Piston backend runs, inside Pyodide on a worker thread in this very
 * function instance. Python only: C++, Java and Go need a real toolchain, which a serverless
 * function does not have, so the route turns them into a typed refusal instead of a failed run.
 */
async function executeWasmJudge(
  params: {
    language: CodeLanguage;
    code: string;
    spec: ServerJudgeSpec;
    testCases: readonly ServerJudgeTestCase[];
  },
  validCases: readonly ServerJudgeTestCase[],
  totalCases: number,
  timeoutMs: number,
): Promise<ServerJudgeResult> {
  if (params.language !== "python") {
    return {
      verdict: "UNCONFIGURED",
      passedCases: 0,
      totalCases,
      runtimeMs: 0,
      failureSummary: `${LANGUAGE_LABELS[params.language]} cannot run on this deployment. This judge runs Python and SQL in WebAssembly; C++, Java and Go need a Piston host.`,
      verified: false,
      unsupportedLanguage: true,
    };
  }

  const t0 = Date.now();
  const payload = sandboxPayload(params.code, params.spec, validCases);

  const run = await runPythonInWasm({
    harness: PYTHON_HARNESS,
    payload: payload.json,
    timeoutMs,
  });

  if (run.status === "timeout") {
    return {
      verdict: "TLE",
      passedCases: 0,
      totalCases,
      runtimeMs: Date.now() - t0,
      failureSummary: "Time Limit Exceeded.",
      verified: true,
    };
  }

  if (run.status === "unavailable") {
    // Nothing ran, so nothing is verified. The caller treats this the same way it treats a missing
    // sandbox: a plain submit is refused, a self-assessment is recorded as unverified.
    return {
      verdict: "UNCONFIGURED",
      passedCases: 0,
      totalCases,
      runtimeMs: Date.now() - t0,
      failureSummary: `The in-process Python runtime is unavailable: ${run.message}`,
      verified: false,
    };
  }

  return gradeHarnessOutput(run.stdout, payload.marker, params.spec, validCases, Date.now() - t0);
}

const PYTHON_SCRIPT_HARNESS = `
import sys, json, io, traceback

def _payload():
    try:
        raw = _CADENCE_PAYLOAD
    except NameError:
        raw = sys.stdin.read()
    return json.loads(raw)

def _emit(result):
    sys.stdout.write("\\n__CADENCE_RUN__ " + json.dumps(result) + "\\n")
    sys.stdout.flush()

def main():
    payload = _payload()
    stdin_text = payload.get("stdin") or ""
    if stdin_text:
        sys.stdin = io.StringIO(stdin_text)
    ns = {"__name__": "__main__"}
    try:
        exec(compile(payload["code"], "<main.py>", "exec"), ns)
    except SystemExit as exc:
        code = exc.code
        ok = code is None or code == 0
        _emit({"ok": ok, "error": None if ok else "exited with status %s" % (code,)})
        return
    except BaseException as exc:
        traceback.print_exc()
        _emit({"ok": False, "error": "%s: %s" % (type(exc).__name__, str(exc)[:240])})
        return
    _emit({"ok": True, "error": None})

if __name__ == "__main__":
    main()
`;

const SCRIPT_MARKER = "__CADENCE_RUN__ ";

/**
 * Runs a plain script (the Run button's "print something" path) for the wasm backend. Same worker,
 * same interpreter, same wall-clock kill as the judged path.
 */
export async function executePythonScriptInWasm(params: {
  code: string;
  stdin: string;
  timeoutMs: number;
}): Promise<{ ok: boolean; stdout: string; stderr: string; signal: string | null }> {
  const run = await runPythonInWasm({
    harness: PYTHON_SCRIPT_HARNESS,
    payload: JSON.stringify({ code: params.code, stdin: params.stdin }),
    timeoutMs: params.timeoutMs,
  });

  if (run.status === "timeout") {
    return { ok: false, stdout: "", stderr: "Time Limit Exceeded.", signal: "SIGKILL" };
  }
  if (run.status === "unavailable") {
    return { ok: false, stdout: "", stderr: run.message, signal: null };
  }

  const markerAt = run.stdout.lastIndexOf(SCRIPT_MARKER);
  const printed = markerAt >= 0 ? run.stdout.slice(0, markerAt) : run.stdout;
  let ok = markerAt >= 0;
  let stderr = run.stderr;
  if (markerAt >= 0) {
    try {
      const parsed = JSON.parse(run.stdout.slice(markerAt + SCRIPT_MARKER.length).trim()) as {
        ok?: boolean;
        error?: string | null;
      };
      ok = parsed.ok === true;
      if (!ok && parsed.error) stderr = stderr ? `${stderr}\n${parsed.error}` : parsed.error;
    } catch {
      ok = false;
    }
  }
  return { ok, stdout: printed.replace(/^\n+/, ""), stderr: stderr.trim(), signal: null };
}

export async function executeDsaServerJudge(params: {
  language: CodeLanguage;
  code: string;
  spec: ServerJudgeSpec;
  testCases: readonly ServerJudgeTestCase[];
}): Promise<ServerJudgeResult> {
  const validCases = params.testCases.filter((tc) => Array.isArray(tc.args));
  const totalCases = validCases.length;
  const timeoutMs = Math.min(8000, Math.max(2000, params.spec.time_limit_ms ?? 4000));
  const { backend, url, apiKey } = resolveJudgeBackend();

  if (backend === "wasm") {
    return executeWasmJudge(params, validCases, totalCases, timeoutMs);
  }

  if (backend === "disabled" || !url) {
    return {
      verdict: "UNCONFIGURED",
      passedCases: 0,
      totalCases,
      runtimeMs: 0,
      failureSummary: "Server-side code execution is not configured on this instance.",
      verified: false,
    };
  }

  if (backend === "remote_http") {
    const t0 = Date.now();
    try {
      const res = await fetch(`${url}/judge`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          language: params.language,
          code: params.code,
          spec: params.spec,
          cases: validCases,
        }),
        signal: AbortSignal.timeout(timeoutMs + 4000),
      });
      if (!res.ok) {
        return {
          verdict: "UNCONFIGURED",
          passedCases: 0,
          totalCases,
          runtimeMs: Date.now() - t0,
          failureSummary: "Server-side code execution is not configured on this instance.",
          verified: false,
        };
      }
      return parseHarnessOutput(await res.text(), totalCases, Date.now() - t0);
    } catch {
      return {
        verdict: "UNCONFIGURED",
        passedCases: 0,
        totalCases,
        runtimeMs: Date.now() - t0,
        failureSummary: "Server-side code execution host unreachable.",
        verified: false,
      };
    }
  }

  // Piston v2 backend
  const t0 = Date.now();
  if (params.language === "python") {
    const payload = sandboxPayload(params.code, params.spec, validCases);
    const version = process.env.PISTON_PYTHON_VERSION ?? "3.10.0";
    try {
      const res = await fetch(`${url}/api/v2/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          language: "python",
          version,
          files: [{ name: "harness.py", content: PYTHON_HARNESS }],
          stdin: payload.json,
          run_timeout: timeoutMs,
          compile_timeout: 5000,
          run_memory_limit: 268_435_456,
        }),
        signal: AbortSignal.timeout(timeoutMs + 4000),
      });
      if (!res.ok) {
        return {
          verdict: "UNCONFIGURED",
          passedCases: 0,
          totalCases,
          runtimeMs: Date.now() - t0,
          failureSummary: `Code execution sandbox returned HTTP ${res.status}.`,
          verified: false,
        };
      }
      const out = (await res.json()) as {
        run?: { stdout?: string; stderr?: string; code?: number; signal?: string | null };
      };
      if (out.run?.signal === "SIGKILL" || out.run?.signal === "SIGXCPU") {
        return {
          verdict: "TLE",
          passedCases: 0,
          totalCases,
          runtimeMs: Date.now() - t0,
          failureSummary: "Time Limit Exceeded.",
          verified: true,
        };
      }
      return gradeHarnessOutput(
        out.run?.stdout ?? "",
        payload.marker,
        params.spec,
        validCases,
        Date.now() - t0,
      );
    } catch {
      return {
        verdict: "UNCONFIGURED",
        passedCases: 0,
        totalCases,
        runtimeMs: Date.now() - t0,
        failureSummary: "Server-side code execution host unreachable.",
        verified: false,
      };
    }
  }

  // There is no test harness for compiled languages. Running the bare file proves only that it
  // exits cleanly, which must never be recorded as a verified pass.
  return {
    verdict: "UNCONFIGURED",
    passedCases: 0,
    totalCases,
    runtimeMs: 0,
    failureSummary: `${LANGUAGE_LABELS[params.language]} submissions cannot be graded yet. Python and SQL are graded.`,
    verified: false,
    unsupportedLanguage: true,
  };
}

export async function executeSqlServerJudge(params: {
  schemaSql: string;
  seedSql: string;
  expectedRows: Record<string, unknown>[];
  expectedColumns?: readonly string[] | undefined;
  orderSensitive: boolean;
  userSql: string;
}): Promise<ServerJudgeResult> {
  const t0 = Date.now();
  const run = await runSqlInWorker(params);
  const base = { passedCases: 0, totalCases: 1, runtimeMs: Date.now() - t0 };
  if (run.status === "timeout") {
    return { ...base, verdict: "TLE", failureSummary: "Time Limit Exceeded.", verified: true };
  }
  if (run.status === "unavailable") {
    return {
      ...base,
      verdict: "UNCONFIGURED",
      failureSummary: `The SQL runtime is unavailable: ${run.message}`.slice(0, 240),
      verified: false,
    };
  }
  if (run.status === "error") {
    return { ...base, verdict: "RE", failureSummary: run.message.slice(0, 240), verified: true };
  }
  const actualCols = run.fields;
  const expectedCols = params.expectedColumns
    ? [...params.expectedColumns]
    : params.expectedRows.length > 0
      ? Object.keys(params.expectedRows[0] ?? {})
      : actualCols;
  const diff = diffSqlResult(
    actualCols,
    run.rows,
    expectedCols,
    params.expectedRows,
    params.userSql,
    DEFAULT_SQL_TRAPS,
    params.orderSensitive,
  );
  return {
    ...base,
    verdict: diff.passed ? "PASS" : "WA",
    passedCases: diff.passed ? 1 : 0,
    failureSummary: diff.passed ? null : diff.diagnosis,
    verified: true,
  };
}
