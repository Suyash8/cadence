// src/infrastructure/sandbox/server-judge.ts
// Env-driven server-side code & SQL judge.
// Supports JUDGE_BACKEND = "piston" | "remote_http" | "disabled".
// Never executes untrusted user code via host python3 inside the Next.js process.
import { PGlite } from "@electric-sql/pglite";
import { DEFAULT_SQL_TRAPS, diffSqlResult } from "@/lib/ux/sqlCellDiff";

export type JudgeBackendKind = "piston" | "remote_http" | "disabled";
export type JudgeVerdict = "PASS" | "WA" | "TLE" | "RE" | "CE" | "UNCONFIGURED";
export type CodeLanguage = "python" | "cpp" | "java" | "go";

export interface ServerJudgeSpec {
  entry_fn: string;
  comparator?: string;
  time_limit_ms?: number;
}

export interface ServerJudgeTestCase {
  name: string;
  args?: unknown[];
  input?: string;
  expected: unknown;
  visibility?: "public" | "hidden";
}

export interface ServerJudgeResult {
  verdict: JudgeVerdict;
  passedCases: number;
  totalCases: number;
  runtimeMs: number;
  failureSummary: string | null;
  verified: boolean;
}

export interface JudgeBackendProbe {
  backend: JudgeBackendKind;
  configured: boolean;
  reachable: boolean;
  availableLanguages: CodeLanguage[];
}

export function resolveJudgeBackend(
  env: Record<string, string | undefined> = process.env,
): { backend: JudgeBackendKind; url: string; apiKey: string } {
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
      if (names.has("c++") || names.has("cpp") || names.has("gcc") || names.has("g++")) langs.push("cpp");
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

def _norm(val):
    if isinstance(val, tuple):
        return [_norm(x) for x in val]
    if isinstance(val, list):
        return [_norm(x) for x in val]
    return val

def _eq(actual, expected, comparator):
    a = _norm(actual)
    e = _norm(expected)
    if comparator == "unordered_list" and isinstance(a, list) and isinstance(e, list):
        try:
            return sorted(a) == sorted(e)
        except Exception:
            return sorted(repr(x) for x in a) == sorted(repr(x) for x in e)
    if comparator == "unordered_nested" and isinstance(a, list) and isinstance(e, list):
        try:
            return sorted(sorted(x) if isinstance(x, list) else x for x in a) == sorted(sorted(x) if isinstance(x, list) else x for x in e)
        except Exception:
            return sorted(repr(x) for x in a) == sorted(repr(x) for x in e)
    if comparator == "float_1e5":
        if isinstance(a, list) and isinstance(e, list) and len(a) == len(e):
            return all(isinstance(x, (int, float)) and isinstance(y, (int, float)) and abs(float(x) - float(y)) <= 1e-5 for x, y in zip(a, e))
        if isinstance(a, (int, float)) and isinstance(e, (int, float)):
            return abs(float(a) - float(e)) <= 1e-5
    return a == e

def main():
    payload = json.loads(sys.stdin.read())
    user_code = payload["code"]
    spec = payload["spec"]
    cases = payload["cases"]
    t_start = time.perf_counter()
    ns = {"__name__": "__cadence__"}
    try:
        exec(compile(user_code, "<solution.py>", "exec"), ns)
    except Exception as exc:
        print(json.dumps({
            "verdict": "CE",
            "passedCases": 0,
            "totalCases": len(cases),
            "runtimeMs": round((time.perf_counter() - t_start) * 1000),
            "failureSummary": f"Compilation/syntax error: {type(exc).__name__}: {str(exc)[:240]}"
        }))
        return

    entry = spec.get("entry_fn", "solve")
    fn = ns.get(entry)
    if not callable(fn):
        print(json.dumps({
            "verdict": "CE",
            "passedCases": 0,
            "totalCases": len(cases),
            "runtimeMs": round((time.perf_counter() - t_start) * 1000),
            "failureSummary": f"Required function '{entry}' was not found."
        }))
        return

    comp = spec.get("comparator", "exact")
    passed = 0
    overall = "PASS"
    first_failure = None

    for idx, tc in enumerate(cases):
        is_hidden = tc.get("visibility") == "hidden"
        label = f"hidden test case {idx + 1}" if is_hidden else f"public test case '{tc.get('name', idx + 1)}'"
        buf = io.StringIO()
        try:
            args = tc.get("args", [])
            with contextlib.redirect_stdout(buf):
                actual = fn(*args)
            ok = _eq(actual, tc.get("expected"), comp)
            if ok:
                passed += 1
            else:
                if overall == "PASS":
                    overall = "WA"
                    first_failure = f"Wrong Answer on {label}."
        except Exception as exc:
            if overall == "PASS":
                overall = "RE"
                first_failure = f"Runtime Error on {label}: {type(exc).__name__}: {str(exc)[:160]}"

    print(json.dumps({
        "verdict": overall,
        "passedCases": passed,
        "totalCases": len(cases),
        "runtimeMs": round((time.perf_counter() - t_start) * 1000),
        "failureSummary": first_failure
    }))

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

function parseHarnessOutput(stdout: string, totalCases: number, fallbackMs: number): ServerJudgeResult {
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
    const payloadJson = JSON.stringify({
      code: params.code,
      spec: params.spec,
      cases: validCases.map((tc) => ({
        name: tc.name,
        args: tc.args ?? [],
        expected: tc.expected,
        visibility: tc.visibility ?? "public",
      })),
    });
    const version = process.env.PISTON_PYTHON_VERSION ?? "3.10.0";
    try {
      const res = await fetch(`${url}/api/v2/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          language: "python",
          version,
          files: [{ name: "harness.py", content: PYTHON_HARNESS }],
          stdin: payloadJson,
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
      return parseHarnessOutput(out.run?.stdout ?? "", totalCases, Date.now() - t0);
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

  const runtimeMap: Record<"cpp" | "java" | "go", { language: string; version: string; filename: string }> = {
    cpp: { language: "c++", version: process.env.PISTON_CPP_VERSION ?? "10.2.0", filename: "main.cpp" },
    java: { language: "java", version: process.env.PISTON_JAVA_VERSION ?? "15.0.2", filename: "Main.java" },
    go: { language: "go", version: process.env.PISTON_GO_VERSION ?? "1.16.2", filename: "main.go" },
  };
  const rt = runtimeMap[params.language];
  try {
    const res = await fetch(`${url}/api/v2/execute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        language: rt.language,
        version: rt.version,
        files: [{ name: rt.filename, content: params.code }],
        stdin: "",
        run_timeout: 2000,
        compile_timeout: 5000,
        run_memory_limit: 268_435_456,
      }),
      signal: AbortSignal.timeout(10_000),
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
    const out = (await res.json()) as {
      compile?: { code?: number; stderr?: string };
      run?: { code?: number; stderr?: string; signal?: string | null };
    };
    const compileCode = out.compile?.code ?? 0;
    const runCode = out.run?.code ?? 0;
    if (compileCode !== 0) {
      return {
        verdict: "CE",
        passedCases: 0,
        totalCases,
        runtimeMs: Date.now() - t0,
        failureSummary: (out.compile?.stderr ?? "Compilation failed.").slice(0, 240),
        verified: true,
      };
    }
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
    if (runCode !== 0) {
      return {
        verdict: "RE",
        passedCases: 0,
        totalCases,
        runtimeMs: Date.now() - t0,
        failureSummary: (out.run?.stderr ?? "Runtime error.").slice(0, 240),
        verified: true,
      };
    }
    return {
      verdict: "PASS",
      passedCases: totalCases,
      totalCases,
      runtimeMs: Date.now() - t0,
      failureSummary: null,
      verified: true,
    };
  } catch {
    return {
      verdict: "UNCONFIGURED",
      passedCases: 0,
      totalCases,
      runtimeMs: Date.now() - t0,
      failureSummary: "Server-side code execution is not configured on this instance.",
      verified: false,
    };
  }
}

export async function executeSqlServerJudge(params: {
  schemaSql: string;
  seedSql: string;
  expectedRows: Record<string, unknown>[];
  orderSensitive: boolean;
  userSql: string;
}): Promise<ServerJudgeResult> {
  const t0 = Date.now();
  const db = new PGlite();
  try {
    await db.exec(params.schemaSql);
    await db.exec(params.seedSql);
    const res = await db.query<Record<string, unknown>>(params.userSql);
    const actualCols = res.fields.map((f) => f.name);
    const expectedCols =
      params.expectedRows.length > 0 ? Object.keys(params.expectedRows[0] ?? {}) : actualCols;
    const diff = diffSqlResult(
      actualCols,
      res.rows,
      expectedCols,
      params.expectedRows,
      params.userSql,
      DEFAULT_SQL_TRAPS,
      params.orderSensitive,
    );
    return {
      verdict: diff.passed ? "PASS" : "WA",
      passedCases: diff.passed ? 1 : 0,
      totalCases: 1,
      runtimeMs: Date.now() - t0,
      failureSummary: diff.passed ? null : diff.diagnosis,
      verified: true,
    };
  } catch (err) {
    return {
      verdict: "RE",
      passedCases: 0,
      totalCases: 1,
      runtimeMs: Date.now() - t0,
      failureSummary: err instanceof Error ? err.message.slice(0, 240) : "SQL execution failed.",
      verified: true,
    };
  } finally {
    await db.close().catch(() => {});
  }
}
