# Cadence

A multi-user, self-hostable, deterministic, adaptive technical-interview preparation platform. Every learner starts with a test-first diagnostic (no self-rating questionnaires), receives a personalized launch sprint (default 15 days, configurable 7–30), and progresses through an adaptive roadmap powered by a pure, inspectable cognitive engine in `src/domain/engine/`.

- **Zero backend LLM calls.** Prompt-Bridge exports anonymized telemetry + Zod-derived JSON Schema for any external AI and validates imported JSON bundles through a dry-run diff preview.
- **In-browser SQL verification.** All 36 PostgreSQL drills run client-side inside `@electric-sql/pglite` WASM in an isolated per-run schema.
- **Event-sourced & deterministic.** Every engine decision is logged in `engine_decisions`, and `npm run engine:replay` rebuilds projections identically from `telemetry_events`.

See [ARCHITECTURE.md](ARCHITECTURE.md), [ENGINE_SPEC.md](ENGINE_SPEC.md), [CONTENT_PACK_SCHEMA.md](CONTENT_PACK_SCHEMA.md), [CONTENT_GAPS.md](CONTENT_GAPS.md), and [STATUS.md](STATUS.md).

## Quickstart (Local Development)

### 1. Install dependencies & configure `.env`

```bash
npm ci
cp .env.example .env
```

Cadence supports standard PostgreSQL (`DATABASE_URL=postgres://...`) and local file-backed PGlite (`DATABASE_URL=pglite://./.cadence-local-db`) for zero-Docker development.

### 2. Run migrations & start the dev server

```bash
npm run db:migrate
npm run dev
```

Open `http://localhost:3000`, create an account at `/signup`, and complete (or skip) the test-first diagnostic at `/onboarding`.

## Environment Variables

| Variable                        | Required | Default / Example                                                                    | Description                                                                |
| ------------------------------- | -------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| `DATABASE_URL`                  | Yes      | `postgres://cadence:cadence@localhost:5432/cadence`                                  | PostgreSQL URL (or `pglite://<dir>` for local dev/smoke tests)             |
| `APP_URL`                       | Yes      | `http://localhost:3000`                                                              | Canonical public origin for CSRF `Origin`/`Host` validation                |
| `COOKIE_SECURE`                 | Yes      | `false` (`true` on HTTPS)                                                            | Enables `Secure` flag and `__Host-` cookie prefix                          |
| `ALLOW_SIGNUP`                  | No       | `true`                                                                               | `true`, `false`, or `invite`                                               |
| `INVITE_CODES`                  | No       | `""`                                                                                 | Comma-separated codes when `ALLOW_SIGNUP="invite"`                         |
| `PISTON_URL`                    | No       | `http://piston:2000`                                                                 | Self-hosted Piston v2 execution engine URL for C++, Java, Go, and Python   |
| `BRIDGE_ALLOWED_HOSTS`          | No       | `leetcode.com,neetcode.io,postgresql.org,en.cppreference.com,docs.python.org,go.dev` | Comma-separated HTTPS host allowlist for Prompt-Bridge imports             |
| `SMTP_HOST/PORT/USER/PASS/FROM` | No       | `""`                                                                                 | Optional SMTP config for email workflows                                   |

## Code Execution Sandbox (`PISTON_URL`)

Cadence executes compiled languages (C++, Java, Go) and optionally Python through a self-hosted **Piston v2** container (`ghcr.io/engineer-man/piston:v1.34.1`).

- **With Docker Compose (recommended):** `docker compose up -d --build` starts `postgres`, `piston`, a one-shot `piston-init` container that installs Python 3.10, GCC/C++ 10.2, Java 15, and Go 1.16, and `app` wired to `PISTON_URL=http://piston:2000`.
- **Without Docker:** Leave `PISTON_URL` unset. Python server-side judging uses the host `python3` binary (and browser Pyodide WASM for local self-checks), and SQL drills run in `@electric-sql/pglite`. C++, Java, and Go are automatically hidden in the language picker when Piston is not configured, and `/api/execute` returns a typed `SANDBOX_NOT_CONFIGURED` response.

## CLI & Verification Commands

| Command                                                                 | Purpose                                                                            |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `npm run content:validate`                                              | Offline validation of DAG, packs, 36 PGlite SQL drills, and 6 probes               |
| `npm run content:validate-dag`                                          | Validates 72 nodes, acyclicity, max depth 4, tracks, and loop profiles             |
| `npm run content:verify-live`                                           | Optional live check of LeetCode slugs (requires outbound network)                  |
| `npm run lint`                                                          | ESLint including `domain-determinism` and `import-boundaries` rules                |
| `npx tsc --noEmit`                                                      | Strict TypeScript typecheck                                                        |
| `npm run format:check`                                                  | Prettier formatting check                                                          |
| `npm run test:coverage`                                                 | Full Vitest suite (unit, property, synthetic, PGlite, UI) + V8 coverage            |
| `npm run build`                                                         | Production Next.js Turbopack build                                                 |
| `npm run test:e2e-smoke`                                                | Compiles/boots `next start` against temp PGlite & verifies 9 SSR routes + API flow |
| `npm run metrics:loc`                                                   | Reports non-test source LOC breakdown across layers                                |
| `npm run db:migrate`                                                    | Applies versioned SQL migrations idempotently                                      |
| `npm run engine:replay -- --user <user_id>`                             | Rebuilds derived projections from `telemetry_events`                               |
| `npm run admin:reset-password -- --email <email> --password <new_pass>` | Resets a user password and revokes active sessions                                 |

## Deployment Guides

Every deployment serves `/api/health` (returns HTTP 200 `{ "status": "ok", "engine_version": "1.0.0", "timestamp": ... }` after executing `SELECT 1` against Postgres).

### VPS (Docker Compose)

1. Point your domain at the VPS behind a TLS reverse proxy (Caddy, Nginx, or Traefik) forwarding to port `3000`.
2. Set `POSTGRES_PASSWORD`, `DATABASE_URL`, `APP_URL=https://cadence.example.com`, and `COOKIE_SECURE=true` in `.env`.
3. Launch the stack (migrations run automatically and idempotently on container start):
   ```bash
   docker compose up -d --build
   ```
4. Verify `curl https://cadence.example.com/api/health`.

### Railway

1. Create a Railway project from this repository and attach a **PostgreSQL** service.
2. Set environment variables: `DATABASE_URL=${{Postgres.DATABASE_URL}}`, `APP_URL=https://<your-service>.up.railway.app`, `COOKIE_SECURE=true`.
3. Railway detects `Dockerfile` automatically; startup runs `npm run db:migrate && npm run start` on port `3000` (configure healthcheck path `/api/health`).

### Fly.io

1. Run `fly launch --no-deploy` (uses `Dockerfile`) and provision Postgres via `fly postgres create` + `fly postgres attach <pg-app>`.
2. Set secrets: `fly secrets set APP_URL=https://<app>.fly.dev COOKIE_SECURE=true`.
3. Deploy with `fly deploy`. Ensure `fly.toml` sets `internal_port = 3000` and checks `/api/health`.

### Render

1. Create a **PostgreSQL** database on Render and copy its internal connection URL.
2. Create a **Web Service** using the Docker runtime (`Dockerfile`) or Node runtime (`Build: npm ci && npm run build`, `Start: npm run db:migrate && npm run start`).
3. Set `DATABASE_URL`, `APP_URL=https://<app>.onrender.com`, `COOKIE_SECURE=true`, and healthcheck path `/api/health`.

### Vercel + Supabase (or Neon)

Cadence works on Vercel with any managed PostgreSQL database (Supabase, Neon, or Vercel Marketplace Postgres):

1. Connect a **Supabase** (or Neon) database integration to your Vercel project and copy its **pooled transaction/session PostgreSQL URI** into `DATABASE_URL`. (If using Supabase Supavisor transaction pooler on port `6543`, disable prepared statements if your connection mode requires it, or use the **Session pooler** URI on port `5432` for full Drizzle + `pg` compatibility.)
2. Run initial schema migrations once from your machine (or a CI step) against the **direct** database URL:
   ```bash
   DATABASE_URL="postgres://..." npm run db:migrate
   ```
3. Configure Vercel Environment Variables:
   - `DATABASE_URL` (pooled Postgres URI; do **not** use `pglite://` on Vercel)
   - `APP_URL` (`https://<your-domain>.vercel.app` or your custom domain)
   - `COOKIE_SECURE=true`
   - Optional: `ALLOW_SIGNUP`, `INVITE_CODES`, `BRIDGE_ALLOWED_HOSTS`, `PISTON_URL` (self-hosted Piston v2 host)
4. Notes for serverless deployment:
   - `@node-rs/argon2` ships native Linux x64 glibc binaries; keep API routes on the **Node.js runtime** (default in Cadence).
   - `RunSimulationQuery`'s in-memory cache is per warm serverless instance, so cold starts simply recompute the deterministic Monte Carlo simulation.
   - Do **not** set `DATABASE_URL` to `pglite://` in serverless production because the filesystem is ephemeral; the browser SQL drill runner still uses `@electric-sql/pglite` entirely client-side.
   - For compiled language execution (C++, Java, Go), host Piston v2 separately and set `PISTON_URL`; otherwise leave it empty and only Python + SQL will be offered.
