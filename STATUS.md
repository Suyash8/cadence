# Cadence Build Status (`STATUS.md`)

**Current Stage:** Audit remediation release complete (`v1.1.0`). All core specifications (§0–§8) and P0/P1 production, concurrency, security, cognitive-engine, content-pack, and frontend accessibility/race findings are fixed, tested, documented (`ARCHITECTURE.md`, `README.md`, `ENGINE_SPEC.md`, `CONTENT_PACK_SCHEMA.md`, `CONTENT_GAPS.md`, `DECISIONS.md`), containerized (`Dockerfile`, `docker-compose.yml`), and gated by CI (`.github/workflows/ci.yml`).

## Gate Results

| Gate Command                   | Result                                                                                                                                                                                                         |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run content:validate`     | Passed (`dsa=162 (under4=5)`, `sql_drills=36` PGlite-verified with `RESET ALL;`, `core_cs_cards=176`, `mcq=60 (dsa=26/sql=14/cs=20, key dist [15,15,15,15])`, `probes=6` Python3-verified, `machine_coding=2`) |
| `npm run content:validate-dag` | Passed (`OK: 72 nodes (42 dsa / 8 sql / 22 core_cs), 82 edges, max_depth=4, 2 tracks, 3 loop profiles`)                                                                                                        |
| `npm run lint`                 | Passed (0 errors, 0 warnings; determinism & import-boundary rules enforced)                                                                                                                                    |
| `npx tsc --noEmit`             | Passed (0 errors under `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`)                                                                                                                     |
| `npm run build`                | Passed (Next.js 16.5.3 Turbopack; 36 routes generated, 0 errors, 0 warnings)                                                                                                                                   |
| `npm run test:e2e-smoke`       | Passed (`next start` against isolated file-backed PGlite: 9 SSR pages 200, diagnostic -> plan -> timer -> attempt -> profile -> practice -> bridge -> settings verified)                                       |
| `npm run test:coverage`        | Passed (20/20 test files, 64 passed + 1 env-gated live LeetCode test skipped via `LIVE_LEETCODE_TEST !== "1"`; `src/domain/engine/` coverage: 97.94% stmts, **90.29% branches**, 99.43% funcs, 98.85% lines)   |
| `npm run metrics:loc`          | Reported honestly: `src/domain` = 3,764 LOC (`36.59%` of 10,286 non-UI `src/` LOC; **`19.74%`** of total 19,072 `src/` LOC — `[BELOW_35_PCT_TARGET]`)                                                          |
| `docker compose config`        | Passed (`OK: docker compose config valid`)                                                                                                                                                                     |
| `npm run format:check`         | Passed (`All matched files use Prettier code style!`)                                                                                                                                                          |

## Not Done

- **`src/domain/` share of total `src/` LOC (19.74% vs. 35% target):** `src/domain/` represents **36.59%** of non-UI source logic (`3,764 / 10,286` LOC), while the Next.js/React/CodeMirror UI (`src/app/`) accounts for `8,786` LOC (`46.07%`). Per §0.2 honesty rules, domain code was not padded and UI features were not stripped to hit the raw ratio.
- **Content pack shortfall (see `CONTENT_GAPS.md`):** 5 DSA sub-skills (`sw.variable_shortest_cover`, `tr.construction_serialization`, `hp.two_heaps`, `bt.grid_search`, `gr.cycle_bipartite`) ship with 3 items instead of 4 while preserving >= 2 archetypes and avoiding unconfident/guessed slugs.
- **Optional Outreach CRM module (M8):** Not started; explicitly optional and out of scope for v1.x.
- **All bundled content URLs ship `verified_at: null`:** UI displays an explicit `UNVERIFIED` badge until an operator runs `npm run content:verify-live` with outbound internet access.

## Not Verified in This Environment

- **`npm run content:verify-live` & `LIVE_LEETCODE_TEST=1`:** Skipped due to offline environment. Run `LIVE_LEETCODE_TEST=1 npx vitest run tests/integration/adapters.test.ts` and `npm run content:verify-live` on a machine with outbound internet access.
- **Live external `Judge0` sandbox HTTP endpoint:** `Judge0Adapter` is verified against stubbed `fetchFn`; `NullAdapter` manual mode (`T3`) is verified. Set `JUDGE0_URL` to a dedicated privileged Judge0 host to verify live `T1` coding probes.
- **Live external PostgreSQL (`pg` driver) server runtime:** All DB tests, migrations, rate limiting, replay, SQL drills, and `next start` E2E smoke ran against `@electric-sql/pglite`. CI now includes a `postgres-integration` job running `npm run db:migrate` twice and `tests/persistence/ tests/integration/` against `postgres:16-alpine`; run `DATABASE_URL=postgres://... npm run db:migrate && npx vitest run tests/persistence/ tests/integration/` locally against Postgres 16 to verify pool/driver behavior.
- **Full `docker compose up --build` container runtime:** `docker compose config` passed, but full image build and container boot were not executed here. Run `docker compose up -d --build && curl http://localhost:3000/api/health`.
- **Live Vercel deployment:** `outputFileTracingIncludes` (`./drizzle/**/*`, `./content/**/*`) and explicit SSL CA env vars are configured, but a live Vercel deploy was not executed in this environment.

## Top 5 Risks

1. **PgBouncer / Supavisor SSL & transaction-pooling compatibility:** `pg@8.23.1` treats `?sslmode=require` as `verify-full` and can fail with `SELF_SIGNED_CERT_IN_CHAIN` on Supavisor poolers unless `?uselibpqcompat=true&sslmode=require` or `DATABASE_SSL_CA` is configured; transaction poolers (`6543`) that reject unnamed prepared statements need explicit configuration or session pooling (`5432`).
2. **Unverified external problem links (`verified_at: null`):** Some LeetCode slugs may rename or move behind paywalls over time. Mitigation: UI badges unverified links explicitly and `npm run content:verify-live` stamps verified slugs.
3. **Ephemeral in-memory simulation cache on serverless hosts:** `RunSimulationQuery` caches Monte Carlo results per warm Node instance (now bounded to 200 LRU entries). Cold starts on Vercel/serverless recompute deterministically (slightly higher p95 latency on first `/api/profile` hit, zero correctness impact).
4. **External coding sandbox operational burden:** Without a separately hosted Judge0 server (`JUDGE0_URL`), coding probes fall back to manual `T3` mode, preventing sandbox-verified `CONFIRMED` progression strictly from in-app coding probes alone unless the user syncs timed `T2` solves or runs PGlite SQL drills (`T1`).
5. **Browser WASM bundle download size for PGlite SQL runner:** First click on "Run & Verify in Browser (PGlite)" lazily fetches the `@electric-sql/pglite` WASM bundle (~3.7 MB gzipped). Subsequent SQL drills reuse the cached singleton instance instantly (and transient fetch failures now reset the cached promise so retries work).
