/* global importScripts, loadPyodide, self, performance */
// public/workers/pyodide-runner.worker.js
// Persistent warm Pyodide v0.27.5 WASM Python 3 runner with real deterministic test-case judging.
// Supports SharedArrayBuffer SIGINT soft-interrupt when crossOriginIsolated is true.

let pyodide = null;
let interruptBuf = null;
const PYODIDE_BASE = "https://cdn.jsdelivr.net/pyodide/v0.27.5/full/";

const JUDGE_BOOTSTRAP_PY = `
import json, io, time, contextlib, traceback

def __cadence_normalize__(val):
    if isinstance(val, tuple):
        return [__cadence_normalize__(x) for x in val]
    if isinstance(val, list):
        return [__cadence_normalize__(x) for x in val]
    return val

def __cadence_equal__(actual, expected, comparator):
    a = __cadence_normalize__(actual)
    e = __cadence_normalize__(expected)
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

def __cadence_judge__(user_code, spec_json, cases_json):
    spec = json.loads(spec_json)
    cases = json.loads(cases_json)
    ns = {"__name__": "__cadence__"}
    try:
        exec(compile(user_code, "<solution.py>", "exec"), ns)
    except Exception:
        return json.dumps({
            "verdict": "CE",
            "passedCount": 0,
            "totalCount": len(cases),
            "error": traceback.format_exc()[-1000:],
            "cases": []
        })

    entry = spec.get("entry_fn", "solve")
    fn = ns.get(entry)
    if not callable(fn):
        return json.dumps({
            "verdict": "CE",
            "passedCount": 0,
            "totalCount": len(cases),
            "error": f"Required function '{entry}' was not found in your code.",
            "cases": []
        })

    if not cases:
        return json.dumps({
            "verdict": "RE",
            "passedCount": 0,
            "totalCount": 0,
            "error": "No test cases were provided to the judge.",
            "cases": []
        })

    comp = spec.get("comparator", "exact")
    results = []
    overall = "PASS"
    for idx, tc in enumerate(cases):
        buf = io.StringIO()
        t0 = time.perf_counter()
        try:
            args = tc.get("args", [])
            with contextlib.redirect_stdout(buf):
                actual = fn(*args)
            ms = round((time.perf_counter() - t0) * 1000, 2)
            expected = tc.get("expected")
            ok = __cadence_equal__(actual, expected, comp)
            if not ok and overall == "PASS":
                overall = "WA"
            results.append({
                "id": tc.get("id", f"case_{idx+1}"),
                "passed": bool(ok),
                "ms": ms,
                "args": args,
                "actual": __cadence_normalize__(actual),
                "expected": expected,
                "stdout": buf.getvalue()[:512],
                "note": tc.get("note", "")
            })
        except KeyboardInterrupt:
            return json.dumps({
                "verdict": "TLE",
                "passedCount": sum(1 for r in results if r["passed"]),
                "totalCount": len(cases),
                "error": "Time Limit Exceeded (3.0s hard interrupt).",
                "cases": results
            })
        except Exception:
            if overall == "PASS":
                overall = "RE"
            results.append({
                "id": tc.get("id", f"case_{idx+1}"),
                "passed": False,
                "ms": 0,
                "args": tc.get("args", []),
                "actual": None,
                "expected": tc.get("expected"),
                "error": traceback.format_exc()[-600:],
                "stdout": buf.getvalue()[:512],
                "note": tc.get("note", "")
            })

    return json.dumps({
        "verdict": overall,
        "passedCount": sum(1 for r in results if r["passed"]),
        "totalCount": len(results),
        "cases": results
    })
`;

// A Pyodide fatal error (a WASM trap, an out-of-memory abort, a broken interpreter) leaves the
// module alive but unusable: every later run throws the same error. Probe with a trivial
// evaluation so the client can throw this worker away and the next run starts a fresh one.
async function interpreterIsAlive() {
  if (!pyodide) return false;
  try {
    await pyodide.runPythonAsync("1");
    return true;
  } catch {
    return false;
  }
}

async function ensurePyodide(sab) {
  if (pyodide) {
    if (sab && !interruptBuf) {
      interruptBuf = new Uint8Array(sab);
      pyodide.setInterruptBuffer(interruptBuf);
    }
    return pyodide;
  }
  importScripts(PYODIDE_BASE + "pyodide.js");
  pyodide = await loadPyodide({ indexURL: PYODIDE_BASE });
  if (sab) {
    interruptBuf = new Uint8Array(sab);
    pyodide.setInterruptBuffer(interruptBuf);
  }
  await pyodide.runPythonAsync(JUDGE_BOOTSTRAP_PY);
  return pyodide;
}

self.onmessage = async (event) => {
  const { id, type, code, specJson, casesJson, sab } = event.data || {};
  if (type === "INIT") {
    try {
      await ensurePyodide(sab);
      self.postMessage({ id, type: "READY" });
    } catch (err) {
      self.postMessage({ id, type: "ERROR", error: String(err) });
    }
    return;
  }

  if (interruptBuf) interruptBuf[0] = 0;

  if (type === "JUDGE") {
    const t0 = performance.now();
    try {
      const py = await ensurePyodide(sab);
      py.globals.set("__cadence_user_code__", String(code || ""));
      py.globals.set("__cadence_spec_json__", String(specJson || "{}"));
      py.globals.set("__cadence_cases_json__", String(casesJson || "[]"));
      const jsonOut = await py.runPythonAsync(
        "__cadence_judge__(__cadence_user_code__, __cadence_spec_json__, __cadence_cases_json__)",
      );
      const parsed = JSON.parse(String(jsonOut));
      self.postMessage({
        id,
        type: "JUDGE_RESULT",
        elapsedMs: Math.round(performance.now() - t0),
        ...parsed,
      });
    } catch (err) {
      const msg = String(err);
      const isTle = msg.includes("KeyboardInterrupt");
      let expectedTotal = 0;
      try {
        const rawCases = JSON.parse(String(casesJson || "[]"));
        if (Array.isArray(rawCases)) expectedTotal = rawCases.length;
      } catch {
        expectedTotal = 0;
      }
      const alive = isTle ? true : await interpreterIsAlive();
      self.postMessage({
        id,
        type: "JUDGE_RESULT",
        verdict: isTle ? "TLE" : "RE",
        passedCount: 0,
        totalCount: expectedTotal,
        elapsedMs: Math.round(performance.now() - t0),
        error: isTle ? "Time Limit Exceeded (3.0s)." : msg.slice(0, 800),
        cases: [],
        ...(alive ? {} : { fatal: true }),
      });
    }
    return;
  }

  if (type === "RUN") {
    const t0 = performance.now();
    let stdout = "";
    let stderr = "";
    try {
      const py = await ensurePyodide(sab);
      py.setStdout({
        batched: (line) => {
          stdout += line + "\n";
        },
      });
      py.setStderr({
        batched: (line) => {
          stderr += line + "\n";
        },
      });
      await py.runPythonAsync(String(code || ""));
      self.postMessage({
        id,
        type: "RUN_RESULT",
        ok: true,
        stdout: stdout.slice(0, 4096),
        stderr: stderr.slice(0, 2048),
        elapsedMs: Math.round(performance.now() - t0),
      });
    } catch (err) {
      const msg = String(err);
      const isTle = msg.includes("KeyboardInterrupt");
      const alive = isTle ? true : await interpreterIsAlive();
      self.postMessage({
        id,
        type: "RUN_RESULT",
        ok: false,
        errorType: isTle ? "TLE" : "RUNTIME",
        stdout: stdout.slice(0, 4096),
        stderr: isTle ? "Time Limit Exceeded (3.0s)." : msg.slice(0, 1200),
        elapsedMs: Math.round(performance.now() - t0),
        ...(alive ? {} : { fatal: true }),
      });
    }
  }
};
