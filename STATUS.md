# Cadence Build Status (`STATUS.md`)

**Current Stage:** UI Part 2 (`Profile & Simulator`, `Decision Audit Log`, `Practice Lab` with in-browser PGlite SQL runner/FSRS recall/Mistake Log, `Content & Prompt-Bridge Hub` with dry-run diff preview, and `Settings`) complete and verified; ready for approval to proceed to Hardening (`docker-compose.yml`, GitHub Actions CI, `ARCHITECTURE.md`, `README.md`, `npm run metrics:loc`, and final quality gates).

## Gate Results

| Gate Command                   | Result                                                                                                                                                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run content:validate`     | Passed (`dsa=162 (under4=5)`, `sql_drills=36` PGlite-verified, `core_cs_cards=176`, `mcq=60 (dsa=26/sql=14/cs=20)`, `probes=6` Python3-verified, `machine_coding=2`)                                        |
| `npm run content:validate-dag` | Passed (`OK: 72 nodes (42 dsa / 8 sql / 22 core_cs), 82 edges, max_depth=4, 2 tracks, 3 loop profiles`)                                                                                                     |
| `npm run lint`                 | Passed (0 errors, 0 warnings; determinism & import-boundary rules enforced)                                                                                                                                 |
| `npx tsc --noEmit`             | Passed (0 errors under `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`)                                                                                                                  |
| `npm run build`                | Passed (Next.js 16.5.3 Turbopack; 34 routes compiled, 0 errors, 0 warnings)                                                                                                                                 |
| `npm run test:e2e-smoke`       | Passed (`next start` against isolated file-backed PGlite: 9 SSR pages 200, diagnostic -> plan -> timer -> attempt -> profile -> practice -> bridge -> settings verified)                                    |
| `npm run test:coverage`        | Passed (20/20 test files, 63 passed + 1 env-gated live LeetCode test skipped via `LIVE_LEETCODE_TEST !== "1"`; `src/domain/engine/` coverage: 98.4% stmts, **91.21% branches**, 99.42% funcs, 99.39% lines) |
| `npm run format:check`         | Passed (`All matched files use Prettier code style!`)                                                                                                                                                       |

## Known Gaps / Not Done Yet

- **Remaining layers (Not done yet):** Deployment & repository hardening (`ARCHITECTURE.md`, `README.md`, `docker-compose.yml`, GitHub Actions CI, `npm run metrics:loc`, final risk assessment) and optional Outreach CRM module are not started yet pending approval.
- **Content pack gaps (see `CONTENT_GAPS.md`):** 5 DSA sub-skills (`sw.variable_shortest_cover`, `tr.construction_serialization`, `hp.two_heaps`, `bt.grid_search`, `gr.cycle_bipartite`) ship with 3 items instead of 4 while preserving >= 2 archetypes and avoiding guessed slugs.
- **Not verified in this offline environment:**
  - `npm run content:verify-live` against LeetCode GraphQL API and `LIVE_LEETCODE_TEST=1` live sync test (skipped offline; adapter & `/api/leetcode/sync` tested against recorded fixtures).
  - Live external `Judge0` sandbox HTTP endpoint execution (`Judge0Adapter` tested with stubbed `fetchFn`; `NullAdapter` verified in manual mode).
  - Live PostgreSQL server (`pg` driver) runtime checks; persistence, auth, rate-limiter, replay, SQL drills, use cases, API routes, and `next start` E2E smoke ran against `@electric-sql/pglite`.
