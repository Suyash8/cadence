import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { Pool, type PoolConfig } from "pg";
import * as schema from "./schema";

export type DrizzleDb = NodePgDatabase<typeof schema> | PgliteDatabase<typeof schema>;

export interface PostgresDbOptions {
  max?: number;
  sslCa?: string;
  sslRejectUnauthorized?: boolean;
  serverless?: boolean;
}

export interface MigrationClient {
  query(sqlText: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  exec(sqlText: string): Promise<void>;
}

export interface CadenceDb {
  readonly orm: DrizzleDb;
  readonly isPglite: boolean;
  execSql(sqlText: string): Promise<void>;
  withTransaction<T>(fn: (tx: DrizzleDb) => Promise<T>): Promise<T>;
  withExclusiveMigrationClient<T>(fn: (client: MigrationClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

function withoutSslParams(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  url.searchParams.delete("sslmode");
  url.searchParams.delete("uselibpqcompat");
  return url.toString();
}

export function createPostgresDb(databaseUrl: string, options: PostgresDbOptions = {}): CadenceDb {
  const isServerless = Boolean(options.serverless);
  const poolConfig: PoolConfig = {
    // sslmode in the URL overrides the ssl options below, silently turning verification off.
    connectionString: options.sslCa?.trim() ? withoutSslParams(databaseUrl) : databaseUrl,
    max: options.max ?? (isServerless ? 1 : 10),
    connectionTimeoutMillis: isServerless ? 3_000 : 5_000,
    idleTimeoutMillis: isServerless ? 1_000 : 30_000,
    allowExitOnIdle: isServerless,
  };

  if (options.sslCa && options.sslCa.trim().length > 0) {
    poolConfig.ssl = {
      ca: options.sslCa.replace(/\\n/g, "\n"),
      rejectUnauthorized: options.sslRejectUnauthorized ?? true,
    };
  } else if (options.sslRejectUnauthorized !== undefined) {
    poolConfig.ssl = {
      rejectUnauthorized: options.sslRejectUnauthorized,
    };
  }

  const pool = new Pool(poolConfig);
  pool.on("error", (err) => {
    console.error("[cadence/db] Idle PostgreSQL client error:", err);
  });

  const orm = drizzlePg(pool, { schema });
  return {
    orm,
    isPglite: false,
    async execSql(sqlText: string): Promise<void> {
      await pool.query(sqlText);
    },
    async withTransaction<T>(fn: (tx: DrizzleDb) => Promise<T>): Promise<T> {
      return orm.transaction(async (tx) => fn(tx));
    },
    async withExclusiveMigrationClient<T>(fn: (client: MigrationClient) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        return await fn({
          query: async (sqlText, params) => {
            const res = await client.query(sqlText, params);
            return { rows: res.rows as Record<string, unknown>[] };
          },
          exec: async (sqlText) => {
            await client.query(sqlText);
          },
        });
      } finally {
        client.release();
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

export function createPgliteDb(dataDir?: string): CadenceDb {
  const client = dataDir ? new PGlite(dataDir) : new PGlite();
  const orm = drizzlePglite(client, { schema });
  return {
    orm,
    isPglite: true,
    async execSql(sqlText: string): Promise<void> {
      await client.exec(sqlText);
    },
    async withTransaction<T>(fn: (tx: DrizzleDb) => Promise<T>): Promise<T> {
      await client.waitReady;
      return orm.transaction(async (tx) => fn(tx));
    },
    async withExclusiveMigrationClient<T>(fn: (mc: MigrationClient) => Promise<T>): Promise<T> {
      await client.waitReady;
      return fn({
        query: async (sqlText, params) => {
          const res = await client.query<Record<string, unknown>>(sqlText, params);
          return { rows: res.rows };
        },
        exec: async (sqlText) => {
          await client.exec(sqlText);
        },
      });
    },
    async close(): Promise<void> {
      await client.close();
    },
  };
}
