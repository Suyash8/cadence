import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { Pool } from "pg";
import * as schema from "./schema";

export type DrizzleDb = NodePgDatabase<typeof schema> | PgliteDatabase<typeof schema>;

export interface CadenceDb {
  readonly orm: DrizzleDb;
  execSql(sqlText: string): Promise<void>;
  withTransaction<T>(fn: (tx: DrizzleDb) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function createPostgresDb(databaseUrl: string): CadenceDb {
  const pool = new Pool({ connectionString: databaseUrl });
  const orm = drizzlePg(pool, { schema });
  return {
    orm,
    async execSql(sqlText: string): Promise<void> {
      await pool.query(sqlText);
    },
    async withTransaction<T>(fn: (tx: DrizzleDb) => Promise<T>): Promise<T> {
      return orm.transaction(async (tx) => fn(tx));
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
    async execSql(sqlText: string): Promise<void> {
      await client.exec(sqlText);
    },
    async withTransaction<T>(fn: (tx: DrizzleDb) => Promise<T>): Promise<T> {
      await client.waitReady;
      return orm.transaction(async (tx) => fn(tx));
    },
    async close(): Promise<void> {
      await client.close();
    },
  };
}
