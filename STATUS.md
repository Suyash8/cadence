# Cadence Build Status (`STATUS.md`)

**Current Stage:** Product UX overhaul complete (`v1.2.0`). All core specifications (§0–§8), P0/P1 audit remediation fixes, and the full SaaS UX overhaul (persistent sidebar, `next/font/google` Inter + JetBrains Mono, `lucide-react@1.94.0`, client cache + optimistic UI + reward toasts, `Cmd+K` palette, `?` shortcut cheatsheet, visual skill map + SVG readiness gauge, guided 3-step AI Bridge wizard, background PGlite preloading, marketing landing page, and onboarding diagnostic report) are built, tested, and verified.

## Gate Results

| Gate Command                   | Result                                                                                                                                                                                                         |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run content:validate`     | Passed (`dsa=162 (under4=5)`, `sql_drills=36` PGlite-verified with `RESET ALL;`, `core_cs_cards=176`, `mcq=60 (dsa=26/sql=14/cs=20, key dist [15,15,15,15])`, `probes=6` Python3-verified, `machine_coding=2`) |
| `npm run content:validate-dag` | Passed (`OK: 72 nodes (42 dsa / 8 sql / 22 core_cs), 82 edges, max_depth=4, 2 tracks, 3 loop profiles`)                                                                                                        |
| `npm run lint`                 | Passed (0 errors, 0 warnings; determinism & import-boundary rules enforced)                                                                                                                                    |
| `npx tsc --noEmit`             | Passed (0 errors under `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`)                                                                                                                     |
| `npm run build`                | Passed (Next.js 16.5.3 Turbopack; 36 routes generated, 0 errors, 0 warnings)                                                                                                                                   |
| `npm run test:e2e-smoke`       | Passed (`next start` against isolated file-backed PGlite: 9 SSR pages 200, diagnostic -> plan -> timer -> attempt -> profile -> practice -> bridge -> settings verified)                                       |
| `npm run test:coverage`        | Passed (20/20 test files, 65 passed + 1 env-gated live LeetCode test skipped via `LIVE_LEETCODE_TEST !== "1"`; `src/domain/engine/` coverage: 97.94% stmts, **90.29% branches**, 99.43% funcs, 98.85% lines)   |
| `npm run metrics:loc`          | Reported honestly: `src/domain` = 3,766 LOC (`36.34%` of 10,363 non-UI `src/` LOC; **`18.63%`** of total 20,218 `src/` LOC — `[BELOW_35_PCT_TARGET]`)                                                          |
| `docker compose config`        | Passed (`OK: docker compose config valid`)                                                                                                                                                                     |
| `npm run format:check`         | Passed (`All matched files use Prettier code style!`)                                                                                                                                                          |

## Not Done

- **`src/domain/` share of total `src/` LOC (18.63% vs. 35% target):** `src/domain/` represents **36.34%** of non-UI source logic (`3,766 / 10,363` LOC), while the Next.js/React/CodeMirror UI (`src/app/`) accounts for `9,855` LOC (`48.74%`). Per §0.2 honesty rules, domain code was not padded and UI features were not stripped to hit the raw ratio.
- **Content pack shortfall (see `CONTENT_GAPS.md`):** 5 DSA sub-skills (`sw.variable_shortest_cover`, `tr.construction_serialization`, `hp.two_heaps`, `bt.grid_search`, `gr.cycle_bipartite`) ship with 3 items instead of 4 while preserving >= 2 archetypes and avoiding unconfident/guessed slugs.
- **Optional SaaS extras deferred:** Password reset email flow, OAuth/magic-link sign-in, weekly email digest, and Stripe billing are out of scope for self-hosted v1.2.0.
- **All bundled content URLs ship `verified_at: null`:** Subtle unverified indicator shown in UI until an operator runs `npm run content:verify-live` with outbound internet access.

## Not Verified in This Environment

- **`npm run content:verify-live` & `LIVE_LEETCODE_TEST=1`:** Skipped due to offline test environment. Run `LIVE_LEETCODE_TEST=1 npx vitest run tests/integration/adapters.test.ts` and `npm run content:verify-live` with outbound internet access.
- **Live external `Judge0` sandbox HTTP endpoint:** `Judge0Adapter` is verified against stubbed `fetchFn`; `NullAdapter` manual mode (`T3`) is verified.
- **Live external PostgreSQL (`pg` driver) server runtime:** All DB tests ran against `@electric-sql/pglite`. CI includes a `postgres-integration` job running `npm run db:migrate` twice and `tests/persistence/ tests/integration/` against `postgres:16-alpine`.
- **Full `docker compose up --build` container runtime & live Vercel deploy:** `docker compose config` passed; full container boot and live Vercel deploy were not executed here.

## Top 5 Risks

1. **Google Fonts build dependency:** `next/font/google` (`Inter`, `JetBrains Mono`) downloads font assets at build time; airgapped Docker builds without cached fonts need outbound access or local font files.
2. **PgBouncer / Supavisor SSL & transaction-pooling compatibility:** `pg@8.23.1` requires `?uselibpqcompat=true&sslmode=require` or `DATABASE_SSL_CA` for some poolers; use session pooling (`5432`) if prepared statements conflict.
3. **Unverified external problem links (`verified_at: null`):** Run `npm run content:verify-live` periodically to stamp verified LeetCode slugs.
4. **Ephemeral in-memory simulation cache on serverless hosts:** Bounded to 200 LRU entries per warm instance; cold starts recompute deterministically.
5. **Browser WASM bundle size for PGlite SQL runner:** Preloaded lazily in the background on `/practice` mount (~3.7 MB gzipped), cached as a singleton across drills.
