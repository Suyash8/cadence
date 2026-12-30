# Cadence Build Status (`STATUS.md`)

**Current Milestone:** `M0 — Spec & scaffold` (Complete — awaiting approval for M1)

## Milestone Gate Results

| Gate Command                   | Result                                                                                                            |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `npm run lint`                 | Passed (0 errors, 0 warnings across repository)                                                                   |
| `npx tsc --noEmit`             | Passed (0 errors under `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`)                        |
| `npm run content:validate-dag` | Passed (`OK: 72 nodes (42 dsa / 8 sql / 22 core_cs), 82 edges, max_depth=4, 2 tracks, 3 loop profiles`)           |
| `npx vitest run`               | Passed (1 test file, 6/6 tests passed: pinned deps, strict tsconfig, determinism & import-boundary ESLint checks) |
| `npm run format:check`         | Passed (`All matched files use Prettier code style!`)                                                             |

## Known Gaps / Not Done Yet

- **Milestones M1–M7 (Not started):** Per milestone contract (§0.1, §9), implementation of the cognitive engine (`M1`), persistence & auth (`M2`), content starter packs (`M3`), use cases & adapters (`M4`), UI (`M5`–`M6`), and deployment hardening (`M7`) has not started pending M0 approval.
- **`src/` application & engine code:** Intentionally empty in M0; `cadence/domain-determinism` and `cadence/import-boundaries` rules are verified via virtual lint targets in `tests/m0-scaffold.test.ts`.
