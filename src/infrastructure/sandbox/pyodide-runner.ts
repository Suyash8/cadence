// src/infrastructure/sandbox/pyodide-runner.ts
// Warm, per-instance Pyodide runtime for the "wasm" judge backend.
//
// Pyodide boots in a worker thread so that the wall-clock limit can be enforced by killing the
// thread: Python running inside WebAssembly cannot be interrupted from the main thread, and
// worker.terminate() is the only hard stop. The worker is booted once per function instance and
// reused, so a warm run costs milliseconds instead of the ~2s cold boot.
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

export interface WasmPythonRunRequest {
  harness: string;
  payload: string;
  timeoutMs: number;
}

export type WasmPythonRunResult =
  | { status: "ok"; stdout: string; stderr: string; elapsedMs: number }
  | { status: "timeout"; elapsedMs: number }
  | { status: "unavailable"; message: string };

interface WorkerMessage {
  type?: string;
  id?: number;
  ok?: boolean;
  error?: string | null;
  stdout?: string;
  stderr?: string;
  elapsedMs?: number;
  message?: string;
}

interface PendingRun {
  id: number;
  resolve: (result: WasmPythonRunResult) => void;
  timer: NodeJS.Timeout;
  startedAt: number;
}

const BOOT_TIMEOUT_MS = 20_000;

let worker: Worker | null = null;
let ready: Promise<string | null> | null = null;
let pending: PendingRun | null = null;
let nextId = 1;
let queue: Promise<unknown> = Promise.resolve();

function workerScriptPath(): string {
  const beside = fileURLToPath(new URL("./pyodide-worker.mjs", import.meta.url));
  if (existsSync(beside)) return beside;
  // Bundled route handlers lose the source path, but the file is traced into the deployment at
  // its repository path, which is relative to the working directory.
  return path.join(
    /*turbopackIgnore: true*/ process.cwd(),
    "src",
    "infrastructure",
    "sandbox",
    "pyodide-worker.mjs",
  );
}

let availability: boolean | null = null;

/** True when the pyodide package is installed, i.e. this deployment can actually run it. */
export function isPyodideRuntimeAvailable(): boolean {
  if (availability !== null) return availability;
  try {
    if (!existsSync(workerScriptPath())) {
      availability = false;
      return availability;
    }
    createRequire(import.meta.url).resolve("pyodide/package.json");
    availability = true;
  } catch {
    availability = false;
  }
  return availability;
}

function detach(): void {
  const current = worker;
  worker = null;
  ready = null;
  pending = null;
  if (current) {
    current.removeAllListeners();
    current.terminate().catch(() => {});
  }
}

function settlePending(result: WasmPythonRunResult): void {
  const run = pending;
  if (!run) return;
  pending = null;
  clearTimeout(run.timer);
  worker?.unref();
  run.resolve(result);
}

function onMessage(msg: WorkerMessage): void {
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "ready") return;
  if (msg.type === "boot_failed") {
    const message = msg.message ?? "The Python runtime failed to start.";
    detach();
    settlePending({ status: "unavailable", message });
    return;
  }
  if (msg.type === "fatal") {
    const message = msg.message ?? "The Python runtime crashed.";
    detach();
    settlePending({ status: "unavailable", message });
    return;
  }
  if (msg.type === "result" && pending && msg.id === pending.id) {
    if (msg.ok === false) {
      detach();
      settlePending({ status: "unavailable", message: msg.error ?? "The Python runtime crashed." });
      return;
    }
    settlePending({
      status: "ok",
      stdout: msg.stdout ?? "",
      stderr: msg.stderr ?? "",
      elapsedMs: msg.elapsedMs ?? Date.now() - pending.startedAt,
    });
  }
}

/** Boots the worker if it is not up yet. Resolves to a boot-failure message, or null when warm. */
function ensureWorker(): Promise<string | null> {
  if (worker && ready) return ready;
  const script = workerScriptPath();
  if (!existsSync(script)) {
    return Promise.resolve("The Python runtime is missing from this deployment.");
  }
  // The constructor is reached through an alias on purpose: the bundler rewrites a literal
  // `new Worker(<variable>)` into a static asset import and then fails on the .mjs entry.
  const WorkerConstructor: typeof Worker = Worker;
  const created = new WorkerConstructor(script, {
    // Keep server secrets out of the worker's environment. This narrows exposure only; it does
    // not make the worker a sandbox.
    env: {},
  });
  created.unref();
  worker = created;
  ready = new Promise<string | null>((resolve) => {
    let settled = false;
    const finish = (failure: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(failure);
    };
    const timer = setTimeout(() => {
      detach();
      finish("The Python runtime did not start within 20 seconds.");
    }, BOOT_TIMEOUT_MS);
    created.on("message", (msg: WorkerMessage) => {
      if (msg?.type === "ready") finish(null);
      else if (msg?.type === "boot_failed") {
        const message = msg.message ?? "The Python runtime failed to start.";
        detach();
        finish(message);
      } else onMessage(msg);
    });
    created.on("error", (err: Error) => {
      const message = err?.message ?? "The Python runtime crashed while starting.";
      detach();
      finish(message);
    });
    created.on("exit", (code: number) => {
      if (code === 0) return;
      const message = `The Python runtime exited with code ${code}.`;
      detach();
      settlePending({ status: "unavailable", message });
      finish(message);
    });
  });
  return ready;
}

async function runOnce(request: WasmPythonRunRequest): Promise<WasmPythonRunResult> {
  const bootFailure = await ensureWorker();
  if (bootFailure || !worker) {
    return { status: "unavailable", message: bootFailure ?? "The Python runtime is unavailable." };
  }
  const target = worker;
  const id = nextId++;
  const startedAt = Date.now();
  return new Promise<WasmPythonRunResult>((resolve) => {
    const timer = setTimeout(() => {
      // A run that overruns is killed, not waited on. The warm instance dies with it, so the next
      // request pays the cold boot again.
      detach();
      resolve({ status: "timeout", elapsedMs: Date.now() - startedAt });
    }, request.timeoutMs);
    pending = { id, resolve, timer, startedAt };
    target.ref();
    target.postMessage({
      type: "run",
      id,
      harness: request.harness,
      payload: request.payload,
    });
  });
}

/**
 * Runs one submission in the warm interpreter. Requests are serialized: one worker serves one run
 * at a time, and a queued request waits for the one ahead of it rather than starting a second
 * interpreter.
 */
export function runPythonInWasm(request: WasmPythonRunRequest): Promise<WasmPythonRunResult> {
  const task = queue.then(() => runOnce(request));
  queue = task.catch(() => undefined);
  return task;
}

/** Tears the warm interpreter down. Used by tests and by deployments that need the memory back. */
export async function disposeWasmPythonRuntime(): Promise<void> {
  const current = worker;
  detach();
  await current?.terminate().catch(() => {});
}

/** Test-only view of whether a warm interpreter is currently held. */
export function isWasmPythonRuntimeWarm(): boolean {
  return worker !== null;
}
