# Cadence Build Status (`STATUS.md`)

**Current Stage:** UI Part 1 (`src/app/` shell, theme tokens & WCAG contrast, auth pages, onboarding diagnostic flow, Today view & server-backed phase timer, Roadmap, CodeMirror 6 editor) complete and verified; ready for approval to proceed to UI Part 2.

## Gate Results

| Gate Command                   | Result                                                                                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run content:validate`     | Passed (`dsa=162 (under4=5)`, `sql_drills=36` PGlite-verified, `core_cs_cards=176`, `mcq=60 (dsa=26/sql=14/cs=20)`, `probes=6` Python3-verified, `machine_coding=2`)                                         |
| `npm run content:validate-dag` | Passed (`OK: 72 nodes (42 dsa / 8 sql / 22 core_cs), 82 edges, max_depth=4, 2 tracks, 3 loop profiles`)                                                                                                      |
| `npm run lint`                 | Passed (0 errors, 0 warnings; determinism & import-boundary rules enforced)                                                                                                                                  |
| `npx tsc --noEmit`             | Passed (0 errors under `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`)                                                                                                                   |
| `npm run build`                | Passed (Next.js 16.5.3 Turbopack; 33 routes compiled, 0 errors, 0 warnings)                                                                                                                                  |
| `npm run test:e2e-smoke`       | Passed (`next start` against isolated file-backed PGlite: 5 SSR pages 200, signup -> diagnostic -> plan -> phase timer -> attempt -> profile verified)                                                       |
| `npm run test:coverage`        | Passed (19/19 test files, 61 passed + 1 env-gated live LeetCode test skipped via `LIVE_LEETCODE_TEST !== "1"`; `src/domain/engine/` coverage: 98.48% stmts, **91.33% branches**, 99.42% funcs, 99.48% lines) |
| `npm run format:check`         | Passed (`All matched files use Prettier code style!`)                                                                                                                                                        |

## Known Gaps / Not Done Yet

- **Remaining layers (Not done yet):** UI Part 2 full interactive views (`/profile` full analytics/simulator/audit log, `/practice` PGlite SQL runner/FSRS recall runner/mistake log, `/bridge` generator & dry-run diff preview, `/settings` full account/preference forms — currently routed shells), deployment hardening (`docker-compose.yml`, GitHub Actions CI, `README.md`), and optional Outreach module are deferred pending approval.
- **Content pack gaps (see `CONTENT_GAPS.md`):** 5 DSA sub-skills (`sw.variable_shortest_cover`, `tr.construction_serialization`, `hp.two_heaps`, `bt.grid_search`, `gr.cycle_bipartite`) ship with 3 items instead of 4 while preserving >= 2 archetypes and avoiding guessed slugs.
- **Not verified in this offline environment:**
  - `npm run content:verify-live` against LeetCode GraphQL API and `LIVE_LEETCODE_TEST=1` live sync test (skipped offline; adapter & `/api/leetcode/sync` tested against recorded fixtures).
  - Live external `Judge0` sandbox HTTP endpoint execution (`Judge0Adapter` tested with stubbed `fetchFn`; `NullAdapter` verified in manual mode).
  - Live PostgreSQL server (`pg` driver) runtime checks; persistence, auth, rate-limiter, replay, SQL drills, use cases, API routes, and `next start` E2E smoke ran against `@electric-sql/pglite`.
