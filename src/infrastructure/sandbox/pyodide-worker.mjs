// src/infrastructure/sandbox/pyodide-worker.mjs
// Runs learner Python inside Pyodide (WebAssembly) on a dedicated worker thread.
//
// This file is deliberately plain .mjs and is loaded by absolute path at runtime, so webpack never
// has to bundle the pyodide package or its wasm/stdlib assets. The worker boots Pyodide once and
// then answers one judge request at a time. The parent thread owns the wall-clock limit: a run that
// overruns is killed with worker.terminate(), which is the only way to stop a wasm interpreter that
// is spinning inside user code.
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parentPort } from "node:worker_threads";

const MAX_CAPTURE_CHARS = 1_000_000;

// Runs once, right after boot. It takes away the two modules that hand Python the JavaScript global
// object (`js`, `pyodide_js`): without them the interpreter has no fetch, no process, no require and
// no host filesystem, only its in-memory MEMFS. It also snapshots interpreter state so that one
// submission cannot poison the interpreter for the next one.
const HARDENING_SOURCE = String.raw`
import builtins as _cadence_builtins
import sys as _cadence_sys

_CADENCE_BLOCKED = ("js", "pyodide_js")


class _CadenceHostBridgeBlocker:
    def find_spec(self, fullname, path=None, target=None):
        root = fullname.split(".")[0]
        if root in _CADENCE_BLOCKED:
            raise ImportError("import of %r is disabled in the Cadence sandbox" % (fullname,))
        return None


for _cadence_name in _CADENCE_BLOCKED:
    _cadence_sys.modules.pop(_cadence_name, None)
_cadence_sys.meta_path.insert(0, _CadenceHostBridgeBlocker())

_CADENCE_MODULES = dict(_cadence_sys.modules)
_CADENCE_BUILTINS = dict(_cadence_builtins.__dict__)
_CADENCE_META_PATH = list(_cadence_sys.meta_path)
_CADENCE_PATH = list(_cadence_sys.path)
_CADENCE_STDOUT = _cadence_sys.stdout
_CADENCE_STDERR = _cadence_sys.stderr


def _cadence_reset():
    """Put the interpreter back the way boot left it, so the next learner starts clean."""
    import gc

    _cadence_sys.modules.clear()
    _cadence_sys.modules.update(_CADENCE_MODULES)
    _cadence_sys.meta_path[:] = _CADENCE_META_PATH
    _cadence_sys.path[:] = _CADENCE_PATH
    _cadence_sys.stdout = _CADENCE_STDOUT
    _cadence_sys.stderr = _CADENCE_STDERR
    _cadence_builtins.__dict__.clear()
    _cadence_builtins.__dict__.update(_CADENCE_BUILTINS)
    gc.collect()
`;

// Executes the harness (the same harness the Piston backend runs) in its own namespace, with the
// payload handed over as a module global instead of stdin, then wipes the interpreter state again.
const RUN_SOURCE = String.raw`
import json as _cadence_json
import sys as _cadence_sys
import traceback as _cadence_traceback

_cadence_harness_ns = {"__name__": "__cadence_harness__", "_CADENCE_PAYLOAD": _cadence_payload_json}
try:
    exec(compile(_cadence_harness_src, "<cadence-judge>", "exec"), _cadence_harness_ns)
    _cadence_harness_ns["main"]()
except SystemExit as _cadence_exc:
    print(_cadence_json.dumps({
        "verdict": "RE",
        "passedCases": 0,
        "totalCases": 0,
        "runtimeMs": 0,
        "failureSummary": "Runtime Error: the solution called exit(%s)." % (_cadence_exc.code,),
    }))
except BaseException as _cadence_exc:
    print(_cadence_json.dumps({
        "verdict": "RE",
        "passedCases": 0,
        "totalCases": 0,
        "runtimeMs": 0,
        "failureSummary": "Runtime Error: %s: %s" % (type(_cadence_exc).__name__, str(_cadence_exc)[:200]),
    }))
finally:
    _cadence_harness_ns.clear()
    try:
        globals().pop("_cadence_payload_json", None)
    except Exception:
        pass
`;

let pyodide = null;

function resolvePyodideDir() {
  const require = createRequire(import.meta.url);
  return path.dirname(require.resolve("pyodide/package.json"));
}

async function boot() {
  const pyodideDir = resolvePyodideDir();
  const entry = pathToFileURL(path.join(pyodideDir, "pyodide.mjs")).href;
  const mod = await import(entry);
  const py = await mod.loadPyodide({ indexURL: pyodideDir });
  py.runPython(HARDENING_SOURCE);
  // Learner code writes land in MEMFS, which never touches the host disk. Give it a scratch
  // directory of its own so relative paths resolve somewhere predictable.
  py.FS.mkdirTree("/scratch");
  py.FS.chdir("/scratch");
  return py;
}

function captureStdio(py) {
  const buffers = { stdout: "", stderr: "" };
  const append = (key, chunk) => {
    const room = MAX_CAPTURE_CHARS - buffers[key].length;
    if (room > 0) buffers[key] += String(chunk).slice(0, room);
  };
  py.setStdout({ batched: (s) => append("stdout", `${s}\n`) });
  py.setStderr({ batched: (s) => append("stderr", `${s}\n`) });
  return {
    read: () => ({ stdout: buffers.stdout, stderr: buffers.stderr }),
    reset: () => {
      buffers.stdout = "";
      buffers.stderr = "";
    },
  };
}

async function handleRun(py, msg) {
  const started = Date.now();
  const io = captureStdio(py);
  io.reset();
  let ok = true;
  let error = null;
  try {
    py.globals.set("_cadence_harness_src", msg.harness);
    py.globals.set("_cadence_payload_json", msg.payload);
    py.runPython(RUN_SOURCE);
  } catch (err) {
    ok = false;
    error = String((err && err.message) || err).slice(0, 400);
  } finally {
    // Drain partial lines now, so they belong to this run and never surface in the next one.
    try {
      py.runPython("import sys; sys.stdout.flush(); sys.stderr.flush()");
    } catch {
      // A broken interpreter has nothing left to flush.
    }
    try {
      py.globals.delete("_cadence_harness_src");
    } catch {
      // The proxy may already be gone; the interpreter reset below drops it anyway.
    }
    try {
      py.runPython("_cadence_reset()");
    } catch {
      // A broken interpreter is reported by the next run; boot-time state is restored regardless.
    }
  }
  const { stdout, stderr } = io.read();
  parentPort.postMessage({
    type: "result",
    id: msg.id,
    ok,
    error,
    stdout,
    stderr,
    elapsedMs: Date.now() - started,
  });
}

parentPort.on("message", async (msg) => {
  if (!msg || msg.type !== "run") return;
  if (!pyodide) {
    parentPort.postMessage({ type: "fatal", id: msg.id, message: "Python runtime is not ready." });
    return;
  }
  try {
    await handleRun(pyodide, msg);
  } catch (err) {
    parentPort.postMessage({
      type: "fatal",
      id: msg.id,
      message: String((err && err.message) || err).slice(0, 400),
    });
  }
});

boot()
  .then((py) => {
    pyodide = py;
    parentPort.postMessage({ type: "ready" });
  })
  .catch((err) => {
    parentPort.postMessage({
      type: "boot_failed",
      message: String((err && err.message) || err).slice(0, 400),
    });
  });
