# Cadence Build Status (`STATUS.md`)

**Current Stage:** Use Cases, External Adapters & API Routes (`src/application/`, `src/infrastructure/adapters/`, `src/app/api/`) complete and verified; ready for approval to proceed to UI Part 1 (`src/app/`).

## Gate Results

| Gate Command                   | Result                                                                                                                                                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run content:validate`     | Passed (`dsa=162 (under4=5)`, `sql_drills=36` PGlite-verified, `core_cs_cards=176`, `mcq=60 (dsa=26/sql=14/cs=20)`, `probes=6` Python3-verified, `machine_coding=2`)                                        |
| `npm run content:validate-dag` | Passed (`OK: 72 nodes (42 dsa / 8 sql / 22 core_cs), 82 edges, max_depth=4, 2 tracks, 3 loop profiles`)                                                                                                     |
| `npm run lint`                 | Passed (0 errors, 0 warnings; determinism & import-boundary rules enforced)                                                                                                                                 |
| `npx tsc --noEmit`             | Passed (0 errors under `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`)                                                                                                                  |
| `npm run test:coverage`        | Passed (18/18 test files, 59 passed + 1 env-gated live LeetCode test skipped via `LIVE_LEETCODE_TEST !== "1"`; `src/domain/engine/` coverage: 98.4% stmts, **91.21% branches**, 99.42% funcs, 99.39% lines) |
| `npm run format:check`         | Passed (`All matched files use Prettier code style!`)                                                                                                                                                       |

## Known Gaps / Not Done Yet

- **Remaining layers (Not started):** UI views & components (`src/app/` onboarding, Today, server-backed phase timer UI, Roadmap, CodeMirror 6 editor, Profile/Simulator, Practice Lab with PGlite SQL runner, Prompt-Bridge hub, Settings), Next.js config/build, deployment hardening (`docker-compose.yml`, GitHub Actions CI, `README.md`), and optional Outreach module are not started yet pending approval.
- **Content pack gaps (see `CONTENT_GAPS.md`):** 5 DSA sub-skills (`sw.variable_shortest_cover`, `tr.construction_serialization`, `hp.two_heaps`, `bt.grid_search`, `gr.cycle_bipartite`) ship with 3 items instead of 4 while preserving >= 2 archetypes and avoiding guessed slugs.
- **Not verified in this offline environment:**
  - `npm run content:verify-live` against LeetCode GraphQL API and `LIVE_LEETCODE_TEST=1` live sync test (skipped offline; adapter & `/api/leetcode/sync` tested against recorded fixtures).
  - Live external `Judge0` sandbox HTTP endpoint execution (`Judge0Adapter` tested with stubbed `fetchFn`; `NullAdapter` verified in manual mode).
  - Live PostgreSQL server (`pg` driver) runtime checks; persistence, auth, rate-limiter, replay, SQL drills, use cases, and API routes ran against `@electric-sql/pglite`.
