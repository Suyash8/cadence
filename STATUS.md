# Cadence Build Status (`STATUS.md`)

**Current Stage:** Production hardening (`v4.1.0`, tree at the UI/perf re-audit). Server-side
Python/SQL judging (`/api/judge/submit`), Piston v2 Docker Compose sandbox, open-standard
switchable AI provider (`OpenAiCompatibleProvider` / `GeminiProvider`), evidence-gated hiring
pass odds, deadlock-free pre-onboarding fast paths, Starter model answer access, deterministic
queue navigation, dated interview sprint planning, single-source-of-truth pricing, a 14-day Pro
trial behind a flag, and a 140-node DAG are all built and verified.

## Content in the tree

| Pack                 | Count                                                                                |
| -------------------- | ------------------------------------------------------------------------------------ |
| DAG nodes            | 140 (62 dsa / 15 sql / 63 core_cs), 145 edges, max_depth 5                           |
| DSA problems         | 240, each with an in-app statement and an 8-case harness (1,921 cases; 1,201 hidden) |
| SQL drills           | 78                                                                                   |
| Core CS cards        | 460                                                                                  |
| Micro-lessons        | 120 (18 Tier-0, 15 Tier-1)                                                           |
| Diagnostic MCQs      | 279                                                                                  |
| Coding probes        | 6                                                                                    |
| Machine-coding specs | 2                                                                                    |

`src/lib/copy/skill-count.ts` is pinned to the graph by `tests/content/skill-count.test.ts`, so
copy cannot drift from the pack.

## Gate Results (this tree)

| Gate Command                   | Result                                                                                                              |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `npm run content:validate-dag` | Passed (`OK: 140 nodes (62 dsa / 15 sql / 63 core_cs), 145 edges, max_depth=5, 2 tracks, 3 loop profiles`)          |
| `npm run validate:content`     | Passed (`140 DAG nodes (0 cycles), 120 micro-lessons, 240 DSA problems, 100% in-app statements & 8-case harnesses`) |
| `npx tsc --noEmit`             | Passed (0 errors under `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`)                          |
| `npm run lint`                 | Passed on every file this pass touched (0 errors)                                                                   |
| `npx vitest run`               | Passed, run in six batches: 89 test files, 269 passed + 2 skipped, 0 failures                                       |
| `npx next build`               | Passed (Turbopack; 55 routes generated, 0 errors)                                                                   |

## UI and performance pass (this tree)

Measured on the built output, not asserted:

- `/api/catalog` body: **1,033 KB → 631 KB raw** (243 KB → 156 KB gzip) after the index split.
  The index carries id/title/domain/subskills/elo/par/tags/lock; statements, hints, starter
  code, judge specs and public test cases come from `/api/content/item?id=` for the one drill
  on screen (402 KB of the old body, read by no other surface).
- `/today` first load JS: **1,130 KB → 961 KB raw** (362 KB → 303 KB gzip). The 193 KB lesson
  pack left the route's initial chunk and is imported when a skill is selected.
- The studio no longer re-renders once a second: the clock is a leaf (`SessionClock`), and the
  wheel-spinning band and pedagogy arm recompute on hint / run / miss / grade / selection.
- `/api/practice` returns scheduling facts, not prose (three lists of 100 with prompt+answer was
  ~361 KB; the catalog index already carries the card text).

## Known Gaps & Not Verified in This Environment

- **DSA content depth across expansion nodes:** 240 DSA problems cover the DAG's DSA subskills;
  the newer Tier 4/5 expansion nodes still hold fewer items than the base tiers. Core CS is 460
  cards across 23 subskills. No placeholder content was invented.
- **Live external Piston v2 sandbox container:** `docker-compose.yml` wires
  `ghcr.io/engineer-man/piston:v1.34.1` with `piston-init` installing Python, C++, Java, and Go;
  `docker compose config` and mocked Piston execution tests pass, while full `docker compose up`
  was not booted in this environment.
- **Live external PostgreSQL (`pg` driver) server runtime:** persistence and integration tests
  ran against `@electric-sql/pglite`. CI runs `npm run db:migrate` and the persistence/integration
  suites against `postgres:16-alpine`.
- **`npm run test:e2e-smoke`** was not run against this tree: it needs `next start` against an
  isolated PGlite and a free port, which the audit box could not hold open.
- **Elite Transcript PDF signing secret:** `TRANSCRIPT_SIGNING_SECRET` is documented in
  `.env.example` and tested via unit/integration tests; when unset, the UI disables transcript
  export honestly.
- **Profile consistency heatmap** asks for 16 weeks but `/api/plan/today` returns the last 30
  days of plan history, so most of the grid is structurally empty. Not fixed; it needs a
  dedicated history endpoint or a larger `planDaysLimit` on that page.
