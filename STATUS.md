# Cadence Build Status (`STATUS.md`)

**Current Stage:** Production hardening & P0/P1/P2 remediation complete (`v4.1.0`). Server-side Python/SQL judging (`/api/judge/submit`), Piston v2 Docker Compose sandbox, open-standard switchable AI provider (`OpenAiCompatibleProvider` / `GeminiProvider`), evidence-gated hiring pass odds, deadlock-free pre-onboarding fast paths, Starter model answer access, deterministic queue navigation, dated interview sprint planning, single-source-of-truth pricing, and 120-node DAG validation are all built and verified.

## Gate Results

| Gate Command                   | Result                                                                                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run content:validate-dag` | Passed (`OK: 120 nodes (61 dsa / 15 sql / 44 core_cs), 112 edges, max_depth=5, 2 tracks, 3 loop profiles`)                                        |
| `npm run lint`                 | Passed (0 errors, 0 warnings; `domain-determinism` and `import-boundaries` rules enforced)                                                        |
| `npx tsc --noEmit`             | Passed (0 errors under `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`)                                                        |
| `npm test`                     | Passed (all 39 test files green, 128 passed + 1 env-gated live test skipped across unit, property, synthetic, PGlite persistence, integration, and UI suites) |
| `npm run build`                | Passed (Next.js 16.5.3 Turbopack; 54 routes generated, 0 errors)                                                                                  |
| `npm run test:e2e-smoke`       | Passed (`next start` against isolated PGlite: 9 SSR pages 200, pre-onboarding fast-path, diagnostic -> judge/submit -> attempts -> profile -> ok) |
| `docker compose config`        | Passed (`postgres`, `piston`, `piston-init`, and `app` services valid)                                                                            |

## Known Gaps & Not Verified in This Environment

- **DSA content depth across expansion nodes (P2-10):** 59 DSA problems cover 42 of 61 DSA subskills (28 subskills have 1 item; 19 newer Tier 4/5 expansion nodes currently have 0 DSA items). Core CS has 176 cards across 22 base subskills (22 expansion nodes have 0 cards). No placeholder content was invented.
- **Live external Piston v2 sandbox container:** `docker-compose.yml` wires `ghcr.io/engineer-man/piston:v1.34.1` with `piston-init` installing Python, C++, Java, and Go; `docker compose config` and mocked Piston execution tests pass, while full `docker compose up` was not booted in this environment.
- **Live external PostgreSQL (`pg` driver) server runtime:** Persistence and integration tests ran against `@electric-sql/pglite`. CI runs `npm run db:migrate` and persistence/integration suites against `postgres:16-alpine`.
- **Elite Transcript PDF signing secret:** `TRANSCRIPT_SIGNING_SECRET` is documented in `.env.example` and tested via unit/integration tests; when unset, the UI disables transcript export honestly.
