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
  - User code is **never** executed inside the Next.js process. `Judge0Adapter` delegates to an external privileged sandbox (`JUDGE0_URL`); when unset, `NullAdapter` drops coding probes into manual mode (`T3` evidence, never `CONFIRMED`).
  - SQL drills execute completely client-side inside a lazy-loaded `@electric-sql/pglite` WASM instance using an isolated per-run `cadence_drill` schema.

## 5. Prompt-Bridge (Zero Backend LLM Calls)

Cadence makes zero backend calls to external LLM APIs. When deterministic triggers fire (`LOW_INVENTORY`, `MATERIAL_EXHAUSTED`, `LEVEL_BELOW_FLOOR`, `ANOMALOUS_PROFILE`, `UNCOVERED_TOPIC`), `CompileBridgePromptUseCase` emits a copyable, PII-free prompt containing a one-time `prompt_id` nonce and a JSON Schema generated directly from Zod (`zod-to-json-schema`). Imported bundles pass strict Zod validation, `prompt_id` nonce checking, `global ∪ user` DAG acyclicity checks, HTTPS host allowlisting (`BRIDGE_ALLOWED_HOSTS`), size caps, and a plain-text dry-run diff preview before atomic commit.

## 6. Content Packs

All packs live under `content/` (`skill-dag.json`, tracks, loop profiles, DSA problems, SQL drills, Core CS cards, MCQ diagnostic bank, coding probes, and Machine Coding reference checklists). See [CONTENT_PACK_SCHEMA.md](CONTENT_PACK_SCHEMA.md) and [CONTENT_GAPS.md](CONTENT_GAPS.md).
