// src/lib/sandbox/wasm-client.ts
// Singleton warm Pyodide WASM client with 3.0s SIGINT interrupt and automatic hard-terminate recovery.

export interface WasmJudgeCaseResult {
  id: string;
  passed: boolean;
  ms: number;
  args: unknown[];
  actual: unknown;
  expected: unknown;
  stdout?: string;
  error?: string;
  note?: string;
}

export interface WasmJudgeResponse {
  verdict: "PASS" | "WA" | "TLE" | "RE" | "CE";
  passedCount: number;
  totalCount: number;
  elapsedMs: number;
  error?: string;
  cases: WasmJudgeCaseResult[];
}

export interface WasmRunResponse {
  ok: boolean;
  stdout: string;
  stderr: string;
  elapsedMs: number;
  errorType?: "TLE" | "RUNTIME";
}

export interface JudgeSpecInput {
  entry_fn: string;
  comparator?: "exact" | "unordered_list" | "unordered_nested" | "float_1e5";
  time_limit_ms?: number;
}

export interface JudgeTestCaseInput {
  id: string;
  visibility?: "public" | "hidden";
  args: unknown[];
  expected: unknown;
  note?: string;
}

let sharedWorker: Worker | null = null;
let sharedSab: SharedArrayBuffer | null = null;
let sharedIntView: Int32Array | null = null;
let reqSeq = 1;

function getOrSpawnWorker(): {
  worker: Worker;
  sab: SharedArrayBuffer | null;
  view: Int32Array | null;
} {
  if (!sharedWorker) {
    sharedWorker = new Worker("/workers/pyodide-runner.worker.js");
    sharedSab =
      typeof SharedArrayBuffer !== "undefined" &&
      typeof self !== "undefined" &&
      self.crossOriginIsolated
        ? new SharedArrayBuffer(4)
        : null;
    sharedIntView = sharedSab ? new Int32Array(sharedSab) : null;
  }
  return { worker: sharedWorker, sab: sharedSab, view: sharedIntView };
}

function resetWorker(): void {
  if (sharedWorker) {
    try {
      sharedWorker.terminate();
    } catch {
      // ignore
    }
    sharedWorker = null;
    sharedSab = null;
    sharedIntView = null;
  }
}

export async function runPythonJudgeInWasm(
  code: string,
  spec: JudgeSpecInput,
  cases: readonly JudgeTestCaseInput[],
  timeoutMs = 3000,
): Promise<WasmJudgeResponse> {
  const { worker, sab, view } = getOrSpawnWorker();
  const id = reqSeq++;
  if (view) Atomics.store(view, 0, 0);

  return new Promise<WasmJudgeResponse>((resolve) => {
    let settled = false;

    const cleanup = () => {
      clearTimeout(softTimer);
      clearTimeout(hardTimer);
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
    };

    const softTimer = setTimeout(() => {
      if (!settled && view) Atomics.store(view, 0, 2);
    }, timeoutMs);

    const hardTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resetWorker();
      resolve({
        verdict: "TLE",
        passedCount: 0,
        totalCount: cases.length,
        elapsedMs: timeoutMs + 500,
        error: `Stopped after ${(timeoutMs / 1000).toFixed(1)} seconds. The code was still running.`,
        cases: [],
      });
    }, timeoutMs + 500);

    const onError = (ev: ErrorEvent) => {
      if (settled) return;
      settled = true;
      cleanup();
      resetWorker();
      resolve({
        verdict: "RE",
        passedCount: 0,
        totalCount: cases.length,
        elapsedMs: 0,
        error: ev.message || "Python WASM worker crashed.",
        cases: [],
      });
    };

    const onMessage = (ev: MessageEvent) => {
      if (settled || ev.data?.id !== id) return;
      if (ev.data.type === "ERROR") {
        // The worker could not boot (the runtime failed to load). Throw it away so the next run
        // spawns a fresh one instead of waiting on a worker that will never answer.
        settled = true;
        cleanup();
        resetWorker();
        resolve({
          verdict: "RE",
          passedCount: 0,
          totalCount: cases.length,
          elapsedMs: 0,
          error: String(ev.data.error ?? "Python WASM worker failed to start."),
          cases: [],
        });
        return;
      }
      if (ev.data.type === "JUDGE_RESULT") {
        settled = true;
        cleanup();
        // A fatal interpreter error leaves the worker alive but unusable; every later run would
        // throw the same error. Terminate it so the next run gets a clean worker.
        if (ev.data.fatal === true) resetWorker();
        resolve({
          verdict: ev.data.verdict,
          passedCount: ev.data.passedCount ?? 0,
          totalCount: ev.data.totalCount ?? cases.length,
          elapsedMs: ev.data.elapsedMs ?? 0,
          ...(ev.data.error ? { error: String(ev.data.error) } : {}),
          cases: Array.isArray(ev.data.cases) ? ev.data.cases : [],
        });
      }
    };

    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    worker.postMessage({
      id,
      type: "JUDGE",
      code,
      specJson: JSON.stringify(spec),
      casesJson: JSON.stringify(cases),
      sab,
    });
  });
}

export async function runPythonInWasm(code: string, timeoutMs = 3000): Promise<WasmRunResponse> {
  const { worker, sab, view } = getOrSpawnWorker();
  const id = reqSeq++;
  if (view) Atomics.store(view, 0, 0);

  return new Promise<WasmRunResponse>((resolve) => {
    let settled = false;

    const cleanup = () => {
      clearTimeout(softTimer);
      clearTimeout(hardTimer);
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
    };

    const softTimer = setTimeout(() => {
      if (!settled && view) Atomics.store(view, 0, 2);
    }, timeoutMs);

    const hardTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resetWorker();
      resolve({
        ok: false,
        stdout: "",
        stderr: `Execution timed out after ${(timeoutMs / 1000).toFixed(1)}s.`,
        elapsedMs: timeoutMs + 500,
        errorType: "TLE",
      });
    }, timeoutMs + 500);

    const onError = (ev: ErrorEvent) => {
      if (settled) return;
      settled = true;
      cleanup();
      resetWorker();
      resolve({
        ok: false,
        stdout: "",
        stderr: ev.message || "Python WASM worker crashed.",
        elapsedMs: 0,
        errorType: "RUNTIME",
      });
    };

    const onMessage = (ev: MessageEvent) => {
      if (settled || ev.data?.id !== id) return;
      if (ev.data.type === "ERROR") {
        settled = true;
        cleanup();
        resetWorker();
        resolve({
          ok: false,
          stdout: "",
          stderr: String(ev.data.error ?? "Python WASM worker failed to start."),
          elapsedMs: 0,
          errorType: "RUNTIME",
        });
        return;
      }
      if (ev.data.type === "RUN_RESULT") {
        settled = true;
        cleanup();
        // See runPythonJudgeInWasm: a fatal interpreter error kills this worker for good, so the
        // next run has to start a fresh one.
        if (ev.data.fatal === true) resetWorker();
        resolve({
          ok: Boolean(ev.data.ok),
          stdout: String(ev.data.stdout ?? ""),
          stderr: String(ev.data.stderr ?? ""),
          elapsedMs: Number(ev.data.elapsedMs ?? 0),
          ...(ev.data.errorType ? { errorType: ev.data.errorType } : {}),
        });
      }
    };

    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    worker.postMessage({ id, type: "RUN", code, sab });
  });
}

export function getStarterWasmRunsToday(): number {
  if (typeof window === "undefined") return 0;
  try {
    const key = `cadence-wasm-runs-${new Date().toISOString().slice(0, 10)}`;
    return Math.max(0, Number(window.localStorage.getItem(key) ?? "0") || 0);
  } catch {
    return 0;
  }
}

export function recordStarterWasmRun(): number {
  if (typeof window === "undefined") return 1;
  try {
    const key = `cadence-wasm-runs-${new Date().toISOString().slice(0, 10)}`;
    const next = getStarterWasmRunsToday() + 1;
    window.localStorage.setItem(key, String(next));
    return next;
  } catch {
    return 1;
  }
}

export function consumeStarterWasmRunIfLimited(
  tier: string | boolean,
  dailyLimit = 15,
): { allowed: boolean; usedToday: number; limit: number } {
  const isStarter = typeof tier === "boolean" ? tier : tier === "starter";
  if (!isStarter) {
    return { allowed: true, usedToday: 0, limit: 999999 };
  }
  const used = getStarterWasmRunsToday();
  if (used >= dailyLimit) {
    return { allowed: false, usedToday: used, limit: dailyLimit };
  }
  const usedToday = recordStarterWasmRun();
  return { allowed: true, usedToday, limit: dailyLimit };
}
