# `JUDGE_BACKEND=wasm`: server-side judging with no host

> **Security warning.** This backend runs learner code inside the app process. Code can escape the
> Python import blocker and read server environment variables. It is disabled in production unless
> `ALLOW_UNSAFE_WASM_JUDGE=true`. Use an isolated Piston host for anything public.

A new judge backend that runs learner code inside the server function itself, in WebAssembly.
Nothing to deploy, nothing to pay for, no container, no VM.

```
JUDGE_BACKEND="wasm"
```

`piston`, `remote_http` and `disabled` are untouched. `wasm` is opt-in: nothing auto-detects it, so
an existing deployment keeps whatever it had.

## How it works

- **Python** runs in Pyodide (the `pyodide` npm package, Python 3.14) on a worker thread
  (`src/infrastructure/sandbox/pyodide-worker.mjs`), driven by `pyodide-runner.ts`.
- The harness is the _same_ harness the Piston backend runs (`PYTHON_HARNESS` in
  `server-judge.ts`). The only change to it is where the payload comes from: Piston writes it to
  stdin, Pyodide injects it as a module global. Verdicts, comparators and failure summaries are
  therefore identical across the two backends.
- **SQL** needed no new work: `/api/judge/submit` already grades SQL drills with an ephemeral
  PGlite instance inside the function, on every backend.
- **C++, Java and Go** do not run. A serverless function has no toolchain for them.

## What is preserved

| Guarantee                           | How it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hidden cases never reach the client | Grading is server-side exactly as before. `/api/judge` still returns public cases only; `/api/judge/submit` still returns five keys (`verdict`, `passedCases`, `totalCases`, `runtimeMs`, `failureSummary`) and no `args` or `expected`. The hidden case name in a failure summary is a label (`hidden test case 4`), never its body.                                                                                                                                                                                                                                                                          |
| The stored verdict is the server's  | `/api/judge/submit` writes `judgeSubmissions` from the judge's result, as before; `/api/attempts` still derives `solved` from that row. Tested end to end: wrong answer -> `WA` -> attempt recorded unsolved; right answer -> `PASS` -> attempt `solved: true`, tier `T1`.                                                                                                                                                                                                                                                                                                                                     |
| A run that overruns is killed       | The parent thread owns the wall clock and calls `worker.terminate()`, which is the only hard stop for a wasm interpreter spinning in user code. The verdict is `TLE`, and the next request boots a fresh interpreter.                                                                                                                                                                                                                                                                                                                                                                                          |
| Warm reuse                          | The worker boots once per function instance (~1.9s) and then answers in 5-20ms. A cold instance is awaited, not failed. Requests are serialized through one interpreter.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| No network, no host filesystem      | Pyodide's Python has no network stack and its filesystem is MEMFS, in memory, discarded with the instance. The `js` and `pyodide_js` modules are removed from `sys.modules` and blocked on `sys.meta_path`, which closes the only bridge from Python to Node's globals (`js.fetch`, `js.process`). Learner code is given `/scratch` as its working directory. After every run, `sys.modules`, `sys.meta_path`, `sys.path`, `sys.stdout/stderr` and `builtins` are restored from a boot-time snapshot and `gc.collect()` runs, so one submission cannot poison the interpreter or leave state for the next one. |

## Honest limits

- **Duration.** On Vercel, a function's `maxDuration` caps the whole request. `vercel.json` sets 60s
  for `/api/judge/submit` and `/api/execute`, which is the Hobby ceiling; Pro allows more. The
  per-run wall clock stays where it was: 2-8s (`min(8000, max(2000, judge_spec.time_limit_ms ?? 4000))`).
  Cold start plus a full run fits comfortably inside 60s. What does not fit is a pathological queue:
  requests are serialized on one interpreter, so N concurrent submissions in one instance wait on
  each other. Fine at classroom scale on a single function instance; a hot instance handling a burst
  should get more instances, not a longer timeout.
- **Memory.** Pyodide costs roughly 50-80 MB resident on top of the Next.js runtime, and the
  interpreter is never released while the instance is alive. Vercel's default 1024 MB is enough. A
  learner who allocates until the wasm heap runs out gets `MemoryError` as a runtime error (`RE`),
  not a crashed function.
- **Cold start.** ~1.9s to boot the interpreter on this box, plus the harness's own cost. The first
  submission after a cold instance, a deploy, or a timeout pays it. Warm submissions do not.
- **Languages.** Python and SQL only. C++, Java and Go need a real compiler and runtime; Pyodide has
  neither, and emscripten-built toolchains for those are a project, not a patch.
- **What a learner sees for an unsupported language.** Three layers, all honest:
  1. The Submit control says `No C++ judge` and is disabled, with a tooltip explaining that this
     deployment runs Python and SQL in WebAssembly and to switch the editor to Python. It is not a
     button that fails after the click.
  2. If the request is made anyway (the keyboard shortcut, or an API client),
     `/api/judge/submit` returns `503 SANDBOX_LANGUAGE_UNSUPPORTED` with a message, and **records
     nothing**: a refusal is not a submission and must not become a miss the learner never made.
  3. The console shows that message under the "Not run" badge.
- **Not a hardened security boundary against a determined attacker.** Blocking the `js` bridge
  removes the obvious path from learner Python to Node, and there is no host filesystem or network
  to reach. But this is a shared interpreter in a trusted process, not a jail: a Pyodide or V8
  escape, or a C-level call that is not interruptible, is a risk to that function instance. If the
  threat model is "a hostile learner trying to break the server", keep Piston.
- **One pre-existing leak that this patch does not close.** The harness calls the learner's function
  from `main()`, so a submission can walk the Python stack (`sys._getframe(2).f_locals`) and read the
  remaining test cases, including hidden expected values. Piston has exactly the same hole. Closing
  it means moving the per-case loop into the host (call the function, return the value, compare in
  the host), which is a change to the shared harness, not to this backend, so it was left alone and
  is written down here instead.
- **`pyodide` is a new dependency** (~14 MB unpacked: the wasm binary plus the Python stdlib zip).
  `next.config.ts` marks it external and traces `node_modules/pyodide/**` plus the worker into the
  function bundle; the worker is loaded by path at runtime so webpack/turbopack never has to handle
  the wasm assets.

## Tests

`tests/integration/wasm-judge.test.ts` (10 tests, all passing locally, real Pyodide, no mocks):

1. `wasm` resolves without a URL; `piston` still needs `PISTON_URL`; `disabled` is still `disabled`;
   auto-detection still lands on `disabled` when nothing is set.
2. The probe reports `wasm` as configured, reachable, `["python"]`.
3. C++/Java/Go come back `UNCONFIGURED` with `unsupportedLanguage: true`.
4. A correct Python solution passes and a wrong one fails, in the same warm interpreter.
5. A hidden case's expected value (a sentinel string) never appears in the result, and the result
   object has exactly the five keys the route returns.
6. `while True: pass` is killed and reported `TLE`; the killed interpreter is gone and the next
   submission boots a fresh one and passes.
7. `import js` is refused (`ImportError`) and `/etc/passwd` does not exist.
8. A submission that poisons `sys.modules` and `sys.stdout` does not affect the next one.
9. Route level: wrong answer -> `WA` -> attempt unsolved; right answer -> `PASS` -> attempt solved
   `T1`; `cpp` -> `503 SANDBOX_LANGUAGE_UNSUPPORTED`.
10. Route level: `JUDGE_BACKEND=disabled` still returns `503 SANDBOX_NOT_CONFIGURED`.

Also run and green in this pass: `server-judge.test.ts`, `execute-sandbox.test.ts`,
`no-sandbox-attempt.test.ts`, `self-assessed-miss.test.ts` (the piston and disabled paths, unchanged),
plus `tsc --noEmit` and `next build` (Turbopack, production). `eslint` reports two pre-existing
unused-variable errors in `src/application/use-cases/pull-forward.ts`, untouched by this patch.

Not run here: the full `vitest run` suite (only the five judge-related files above), the e2e smoke
script, and anything against a real Vercel deployment. The cold-start, duration and memory numbers
above are measured on this Linux box, not on Vercel.
