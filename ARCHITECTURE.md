# Cadence Architecture (`ARCHITECTURE.md`)

Cadence is a multi-user, self-hostable, deterministic, adaptive technical-interview preparation platform built on Next.js App Router, React, TypeScript (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), Drizzle ORM, PostgreSQL, Zod, CodeMirror 6, and `@electric-sql/pglite`.

## 1. Inward-Only Layer Boundaries

Dependencies strictly point inward, enforced automatically by the custom ESLint rule `cadence/import-boundaries` in `eslint.config.mjs`:

```
src/app/  ──▶  src/infrastructure/  ──▶  src/application/  ──▶  src/domain/
```

| Layer                 | Responsibility                                                                                                                                                                                                                                  | Forbidden Dependencies                                                                                           |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `src/domain/`         | 100% pure deterministic cognitive engine (`engine/`), PRNG (`mulberry32`), shared types, and `ENGINE_VERSION` (`1.0.0`).                                                                                                                        | `Date`, `Date.now`, `Math.random`, `crypto.randomUUID`, `process`, `fetch`, React, Next, Drizzle, Node built-ins |
| `src/application/`    | Transactional use cases (`RunDiagnosticStep`, `LogAttempt`, `CloseDayRebalance`, `PullForward`, `SyncPlatform`, `ImportContentBundle`, `StartTimerPhase`, `CompileBridgePrompt`, `RunSimulationQuery`) and Drizzle-free port interfaces.        | Drizzle ORM, Next.js, React                                                                                      |
| `src/infrastructure/` | Drizzle schema, versioned SQL migrations (`drizzle/`), Postgres/PGlite client, `userId`-enforced repositories, auth/CSRF/rate-limit services, content pack loaders, `LeetCodeGraphQLAdapter`, `Judge0Adapter`, `NullAdapter`, and event replay. | Next.js App Router UI                                                                                            |
| `src/app/`            | Thin React UI views (`today`, `roadmap`, `profile`, `practice`, `bridge`, `settings`, `onboarding`, `login`, `signup`) and Zod-validated `/api/*` route handlers. No engine math lives here.                                                    | Direct database SQL outside injected `AppContext`                                                                |

## 2. Deterministic Cognitive Engine

The ESLint rule `cadence/domain-determinism` rejects non-deterministic globals and framework/Node imports under `src/domain/`.

- **Injected time & randomness:** Time enters exclusively via `Clock` (`nowMs(): number`); randomness enters exclusively via seeded `Rng` (`mulberry32`, seeded by FNV-1a hashes).
- **Single mutation entry point:** `applyAttempt` is the sole mutator of `elo`, `sigma`, `p_mastery`, `distinct_archetypes`, counters, and `verification_state`. Only `propagateFailure`, `injectProbes` (queue only), `applyIdleGrowth`, and `applyDecay` may perform their narrowly scoped updates, each returning inspectable `EngineDecision` records.
- **Models:** Elo + uncertainty (`σ`), tempered Bayesian Knowledge Tracing (`p_mastery`), FSRS-4.5 memory scheduling (golden-vector verified against `ts-fsrs` offline fixtures), 3PL EAP IRT diagnostic probing, asymmetric DAG failure propagation, 5-axis behavioral profiler (shrunk toward priors with minimum-`n` gating), density-packed 4-block scheduler with slip/throttle/fast-track/gap-recovery rules, and 1,000-run correlated Monte Carlo hiring-loop simulator with CRN sensitivity analysis.
- **Full mathematical specification:** See [ENGINE_SPEC.md](ENGINE_SPEC.md).

## 3. Event Sourcing & Replay Parity

- `telemetry_events` is append-only with per-user monotonic `event_seq`, unique `(user_id, client_event_id)` for idempotency (double clicks, tabs, retries), `engine_version`, `occurred_at`, and `recorded_at`.
- Derived tables (`skill_state`, `item_state`, `plan_*`, `profile_snapshot`, `engine_decisions`) are projections rebuilt atomically inside a single database transaction per use case.
- Corrections emit compensating events rather than mutating historical rows.
- `npm run engine:replay -- --user <user_id>` replays a user's `telemetry_events` from scratch and matches live projections byte-for-byte (verified in `tests/persistence/isolation-and-replay.test.ts`).

## 4. Multi-Tenant Isolation & Security

- **Database isolation:** Every per-user table carries `user_id NOT NULL` with FK `ON DELETE CASCADE`. Every per-user repository method requires `userId` as its first parameter (enforced by an automated registry test in `tests/persistence/migrations-and-registry.test.ts`).
- **Global vs. user content:** Bundled packs under `content/` are read-only. Prompt-Bridge imports commit exclusively to `user_content_*` tables and never mutate global packs or skill mastery scores.
- **Auth & sessions:** Passwords use `argon2id` (`@node-rs/argon2`). Sessions store only SHA-256 hashes of 32-byte random tokens in Postgres; cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` with `__Host-` prefix when `COOKIE_SECURE=true`.
- **CSRF & rate limiting:** All mutating requests enforce `Origin`/`Host` validation and a per-session `x-csrf-token` header. Login attempts are rate-limited in Postgres (5 attempts per 15 minutes per `(ip, email)`).
- **Safe SQL & code execution:**
  - User code is **never** executed through a host `python3` process. Server-side judging (`src/infrastructure/sandbox/server-judge.ts`) is env-driven via `JUDGE_BACKEND`:
    - `"piston"`: self-hosted Piston v2 container via `PISTON_URL` (Python, C++, Java, Go).
    - `"remote_http"`: hosted judge via `REMOTE_JUDGE_URL`.
    - `"wasm"`: learner Python runs inside the function itself, in Pyodide/WebAssembly on a worker thread (`pyodide-runner.ts` + `pyodide-worker.mjs`). No host, no container. Python and SQL only; C++, Java and Go are refused with `503 SANDBOX_LANGUAGE_UNSUPPORTED` and the UI says so on the Submit control. See `WASM-JUDGE.md`.
    - `"disabled"`: `/api/judge/submit` returns `503 SANDBOX_NOT_CONFIGURED` and the UI disables Submit with an honest explanation.
  - SQL drills execute in `@electric-sql/pglite` (in-browser WASM for local practice and ephemeral server-side PGlite in `/api/judge/submit` for T1 verification).

## 5. Direct AI Generation & Prompt-Bridge

Direct 1-Click AI generation (`/api/ai/generate`) uses a switchable `AiProvider` interface (`src/infrastructure/ai/provider.ts`) supporting OpenAI-compatible endpoints (e.g. Z.ai `glm-5.3-flash`) and Gemini, configured strictly via environment variables (`AI_PROVIDER`, `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY`). Prompt-Bridge (`CompileBridgePromptUseCase`) also remains available for manual JSON bundle imports with strict Zod validation, `prompt_id` nonce checks, DAG acyclicity checks, HTTPS host allowlisting (`BRIDGE_ALLOWED_HOSTS`), and dry-run previews.

## 6. Content Packs

All packs live under `content/` (`skill-dag.json`, tracks, loop profiles, DSA problems, SQL drills, Core CS cards, MCQ diagnostic bank, coding probes, and Machine Coding reference checklists). See [CONTENT_PACK_SCHEMA.md](CONTENT_PACK_SCHEMA.md) and [CONTENT_GAPS.md](CONTENT_GAPS.md).
