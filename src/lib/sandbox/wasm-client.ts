// src/lib/sandbox/wasm-client.ts — BUG-13: Client-side Pyodide WASM Python runner with 3.0s SIGINT kill
export interface WasmRunResult {
  ok: boolean;
  timedOut?: boolean;
  stdout: string;
  stderr: string;
  elapsedMs: number;
  limitReached?: boolean;
}

const STARTER_DAILY_WASM_LIMIT = 15;

export function consumeStarterWasmRunIfLimited(tier: "starter" | "pro" | "elite"): boolean {
  if (tier !== "starter" || typeof window === "undefined") return true;
  const today = new Date().toISOString().slice(0, 10);
  const key = `cadence-wasm-runs-${today}`;
  try {
    const cur = Number(window.localStorage.getItem(key) ?? "0");
    if (cur >= STARTER_DAILY_WASM_LIMIT) return false;
    window.localStorage.setItem(key, String(cur + 1));
  } catch {
    // Allow if localStorage is blocked
  }
  return true;
}

/**
 * Executes Python code inside /workers/pyodide-runner.worker.js.
 * Uses SharedArrayBuffer SIGINT at timeoutMs (3,000ms) when crossOriginIsolated,
 * and falls back to hard worker.terminate() at timeoutMs + 500ms.
 */
export async function runPythonInWasm(
  code: string,
  timeoutMs = 3000,
): Promise<WasmRunResult> {
  if (typeof window === "undefined" || typeof Worker === "undefined") {
    return {
      ok: false,
      stdout: "",
      stderr: "Browser Web Worker runtime is unavailable in this environment.",
      elapsedMs: 0,
    };
  }

  const t0 = performance.now();
  const worker = new Worker("/workers/pyodide-runner.worker.js");
  const canUseSab =
    typeof SharedArrayBuffer !== "undefined" &&
    (globalThis as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated === true;
  const interruptBuffer = canUseSab ? new SharedArrayBuffer(4) : null;
  const interruptView = interruptBuffer ? new Uint8Array(interruptBuffer) : null;

  return new Promise<WasmRunResult>((resolve) => {
    let settled = false;
    const finish = (res: WasmRunResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(softTimer);
      clearTimeout(hardTimer);
      worker.terminate();
      resolve(res);
    };

    const softTimer = setTimeout(() => {
      if (interruptView) {
        interruptView[0] = 2; // SIGINT
      }
    }, timeoutMs);

    const hardTimer = setTimeout(() => {
      finish({
        ok: false,
        timedOut: true,
        stdout: "",
        stderr: "Execution timed out (3.0s WASM limit).",
        elapsedMs: Math.round(performance.now() - t0),
      });
    }, timeoutMs + 500);

    worker.onmessage = (event: MessageEvent) => {
      const msg = event.data as {
        type?: string;
        ok?: boolean;
        timedOut?: boolean;
        stdout?: string;
        stderr?: string;
        elapsedMs?: number;
        error?: string;
      };
      if (msg.type === "ready") {
        worker.postMessage({ type: "run", id: "run_1", code });
      } else if (msg.type === "result") {
        finish({
          ok: Boolean(msg.ok),
          ...(msg.timedOut ? { timedOut: true } : {}),
          stdout: msg.stdout ?? "",
          stderr: msg.stderr ?? "",
          elapsedMs: msg.elapsedMs ?? Math.round(performance.now() - t0),
        });
      } else if (msg.type === "error") {
        finish({
          ok: false,
          stdout: "",
          stderr: msg.error ?? "Pyodide worker failed to initialize.",
          elapsedMs: Math.round(performance.now() - t0),
        });
      }
    };

    worker.onerror = (err) => {
      finish({
        ok: false,
        stdout: "",
        stderr: err.message || "Pyodide worker crashed.",
        elapsedMs: Math.round(performance.now() - t0),
      });
    };

    if (interruptBuffer) {
      worker.postMessage({ type: "init", interruptBuffer });
    } else {
      worker.postMessage({ type: "run", id: "run_1", code });
    }
  });
}
