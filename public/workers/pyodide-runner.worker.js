/* global self, importScripts, performance */
// public/workers/pyodide-runner.worker.js
// Cadence 4.0 Browser WASM Python Sandbox (Pyodide v0.27.5)
// Supports SharedArrayBuffer SIGINT interrupt (hard 3,000ms execution ceiling).

const PYODIDE_CDN = "https://cdn.jsdelivr.net/pyodide/v0.27.5/full/";
let pyodidePromise = null;
let interruptView = null;

async function ensurePyodide() {
  if (!pyodidePromise) {
    pyodidePromise = (async () => {
      importScripts(`${PYODIDE_CDN}pyodide.js`);
      const pyodide = await self.loadPyodide({ indexURL: PYODIDE_CDN });
      if (interruptView && typeof pyodide.setInterruptBuffer === "function") {
        pyodide.setInterruptBuffer(interruptView);
      }
      return pyodide;
    })();
  }
  return pyodidePromise;
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  if (msg.type === "init" && msg.interruptBuffer instanceof SharedArrayBuffer) {
    interruptView = new Uint8Array(msg.interruptBuffer);
    try {
      const py = await ensurePyodide();
      if (typeof py.setInterruptBuffer === "function") {
        py.setInterruptBuffer(interruptView);
      }
      self.postMessage({ type: "ready" });
    } catch (err) {
      self.postMessage({ type: "error", error: String(err) });
    }
    return;
  }

  if (msg.type === "run") {
    const { id, code } = msg;
    const t0 = performance.now();
    try {
      const py = await ensurePyodide();
      if (interruptView) interruptView[0] = 0;

      const stdout = [];
      const stderr = [];
      py.setStdout({ batched: (line) => stdout.push(line) });
      py.setStderr({ batched: (line) => stderr.push(line) });

      await py.runPythonAsync(String(code ?? ""));
      self.postMessage({
        type: "result",
        id,
        ok: true,
        stdout: stdout.join("\n"),
        stderr: stderr.join("\n"),
        elapsedMs: Math.round(performance.now() - t0),
      });
    } catch (err) {
      const errText = err instanceof Error ? err.message : String(err);
      const isTimeout = errText.includes("KeyboardInterrupt");
      self.postMessage({
        type: "result",
        id,
        ok: false,
        timedOut: isTimeout,
        stdout: "",
        stderr: isTimeout ? "Execution timed out (3,000ms WASM limit)." : errText,
        elapsedMs: Math.round(performance.now() - t0),
      });
    }
  }
};
