import crypto from "node:crypto";
import {
  CloseDayRebalanceUseCase,
  CompileBridgePromptUseCase,
  EnsureTodayPlanUseCase,
  ImportContentBundleUseCase,
  LogAttemptUseCase,
  PullForwardUseCase,
  RunDiagnosticStepUseCase,
  RunSimulationQuery,
  StartTimerPhaseUseCase,
  SyncPlatformUseCase,
  type CodeExecutionAdapter,
  type ContentCatalogPort,
  type IdGenerator,
  type PlatformSyncAdapter,
  type UnitOfWork,
} from "@/application";
import type { Clock } from "@/domain/engine";
import { createCodeExecutionAdapter } from "@/infrastructure/adapters/code-execution-adapter";
import { createFileContentCatalog } from "@/infrastructure/adapters/content-catalog";
import { LeetCodeGraphQLAdapter } from "@/infrastructure/adapters/leetcode-adapter";
import { createPostgresUnitOfWork } from "@/infrastructure/adapters/unit-of-work";
import { getUserEntitlement } from "@/infrastructure/billing/entitlement-service";
import {
  formatTodayPlanPayloadFromState,
  persistTodayPlanCompact,
} from "@/infrastructure/db/today-plan-compact";
import { parseEnv, type CadenceEnv } from "@/infrastructure/config/env";
import { createPgliteDb, createPostgresDb, type CadenceDb } from "@/infrastructure/db/client";
import { runMigrations } from "@/infrastructure/db/migrate";

export interface AppContext {
  db: CadenceDb;
  env: CadenceEnv;
  uow: UnitOfWork;
  catalog: ContentCatalogPort;
  codeExecutor: CodeExecutionAdapter;
  leetcodeAdapter: PlatformSyncAdapter;
  clock: Clock;
  idGen: IdGenerator;
  startTimerPhase: StartTimerPhaseUseCase;
  runDiagnosticStep: RunDiagnosticStepUseCase;
  logAttempt: LogAttemptUseCase;
  closeDayRebalance: CloseDayRebalanceUseCase;
  ensureTodayPlan: EnsureTodayPlanUseCase;
  pullForward: PullForwardUseCase;
  syncPlatform: SyncPlatformUseCase;
  importContentBundle: ImportContentBundleUseCase;
  compileBridgePrompt: CompileBridgePromptUseCase;
  runSimulation: RunSimulationQuery;
}

export interface CreateAppContextOptions {
  db: CadenceDb;
  env: CadenceEnv;
  catalog?: ContentCatalogPort;
  codeExecutor?: CodeExecutionAdapter;
  leetcodeAdapter?: PlatformSyncAdapter;
  clock?: Clock;
  idGen?: IdGenerator;
}

export function createAppContext(options: CreateAppContextOptions): AppContext {
  const catalog = options.catalog ?? createFileContentCatalog();
  const uow = createPostgresUnitOfWork(options.db);
  const codeExecutor = options.codeExecutor ?? createCodeExecutionAdapter(options.env);
  const leetcodeAdapter = options.leetcodeAdapter ?? new LeetCodeGraphQLAdapter();
  const clock: Clock = options.clock ?? { nowMs: () => Date.now() };
  const idGen: IdGenerator = options.idGen ?? { nextId: () => crypto.randomUUID() };

  return {
    db: options.db,
    env: options.env,
    uow,
    catalog,
    codeExecutor,
    leetcodeAdapter,
    clock,
    idGen,
    startTimerPhase: new StartTimerPhaseUseCase(uow, clock, idGen),
    runDiagnosticStep: new RunDiagnosticStepUseCase(uow, catalog, codeExecutor, clock, idGen),
    logAttempt: new LogAttemptUseCase(uow, catalog, clock, idGen),
    closeDayRebalance: new CloseDayRebalanceUseCase(uow, catalog, clock, idGen),
    ensureTodayPlan: new EnsureTodayPlanUseCase(uow, catalog, clock, idGen, {
      resolvePlanTier: async (userId) => (await getUserEntitlement(options.db.orm, userId)).tier,
      onPlanBuilt: async ({ userId, profile, state, nowMs }) => {
        // Refresh the compact projection so /api/bootstrap serves the new day without re-reading
        // engine state on its own fast path.
        try {
          const payload = formatTodayPlanPayloadFromState({ profile, state, nowMs });
          await persistTodayPlanCompact(options.db.orm, userId, payload, nowMs);
        } catch {
          // Projection refresh is best-effort; the plan itself is already persisted.
        }
      },
    }),
    pullForward: new PullForwardUseCase(uow, catalog, clock, idGen, {
      resolvePlanTier: async (userId) => (await getUserEntitlement(options.db.orm, userId)).tier,
    }),
    syncPlatform: new SyncPlatformUseCase(uow, catalog, leetcodeAdapter, clock, idGen),
    importContentBundle: new ImportContentBundleUseCase(
      uow,
      catalog,
      options.env.BRIDGE_ALLOWED_HOSTS,
      clock,
      idGen,
    ),
    compileBridgePrompt: new CompileBridgePromptUseCase(uow, catalog, clock, idGen),
    runSimulation: new RunSimulationQuery(uow, catalog),
  };
}

const requestContextMap = new WeakMap<Request, AppContext>();

export function bindRequestContext<T extends Request>(req: T, ctx: AppContext): T {
  requestContextMap.set(req, ctx);
  return req;
}

const globalForCadence = globalThis as typeof globalThis & {
  __cadenceDefaultCtxPromise?: Promise<AppContext> | null;
};

// Cache singleton on globalThis in BOTH development and production (fixes PERF-05 cold-start bug)
let defaultCtxPromise: Promise<AppContext> | null =
  globalForCadence.__cadenceDefaultCtxPromise ?? null;

function setDefaultCtxPromise(p: Promise<AppContext> | null): void {
  defaultCtxPromise = p;
  globalForCadence.__cadenceDefaultCtxPromise = p;
}

export async function getDefaultAppContext(): Promise<AppContext> {
  if (!defaultCtxPromise) {
    const pending = (async () => {
      let db: CadenceDb | null = null;
      try {
        const env = parseEnv(process.env);
        const isPglite = env.DATABASE_URL.startsWith("pglite://");
        db = isPglite
          ? createPgliteDb(
              env.DATABASE_URL === "pglite://memory" || env.DATABASE_URL === "pglite://mem"
                ? undefined
                : env.DATABASE_URL.slice("pglite://".length),
            )
          : createPostgresDb(env.DATABASE_URL, {
              // Unset leaves the client default: 1 per serverless instance, 10 on a server.
              ...(env.PG_POOL_MAX !== undefined ? { max: env.PG_POOL_MAX } : {}),
              sslCa: env.DATABASE_SSL_CA,
              ...(env.DATABASE_SSL_REJECT_UNAUTHORIZED !== undefined
                ? { sslRejectUnauthorized: env.DATABASE_SSL_REJECT_UNAUTHORIZED }
                : {}),
              serverless: Boolean(process.env["VERCEL"] || process.env["AWS_LAMBDA_FUNCTION_NAME"]),
            });

        // Auto-migrate only for local/smoke PGlite; production Postgres runs `npm run db:migrate`.
        if (isPglite) {
          await runMigrations(db);
        }
        return createAppContext({ db, env });
      } catch (err) {
        if (db) {
          await db.close().catch(() => {});
        }
        setDefaultCtxPromise(null);
        throw err;
      }
    })();
    setDefaultCtxPromise(pending);
  }
  return defaultCtxPromise!;
}

export async function resolveAppContext(req: Request): Promise<AppContext> {
  const bound = requestContextMap.get(req);
  if (bound) {
    return bound;
  }
  return getDefaultAppContext();
}
