import fs from "node:fs";
import path from "node:path";
import type { CadenceDb } from "./client";

const MIGRATION_ADVISORY_LOCK_KEY = 847291043;

export async function runMigrations(
  db: CadenceDb,
  migrationsDir: string = path.join(process.cwd(), "drizzle"),
): Promise<string[]> {
  return db.withExclusiveMigrationClient(async (client) => {
    let locked = false;
    if (!db.isPglite) {
      await client.query(`SELECT pg_advisory_lock(${MIGRATION_ADVISORY_LOCK_KEY})`);
      locked = true;
    }

    try {
      await client.exec(`
        CREATE TABLE IF NOT EXISTS "schema_migrations" (
          "version" TEXT PRIMARY KEY,
          "applied_at" BIGINT NOT NULL
        );
      `);

      const appliedRes = await client.query(`SELECT "version" FROM "schema_migrations"`);
      const applied = new Set(
        appliedRes.rows.map((r) => String(r["version"] ?? "")).filter((v) => v.length > 0),
      );

      const files = fs
        .readdirSync(/*turbopackIgnore: true*/ migrationsDir)
        .filter((f) => f.endsWith(".sql"))
        .sort();

      const newlyApplied: string[] = [];
      for (const file of files) {
        if (applied.has(file)) {
          continue;
        }
        const sqlText = fs.readFileSync(
          /*turbopackIgnore: true*/ path.join(
            /*turbopackIgnore: true*/ migrationsDir,
            file,
          ),
          "utf8",
        );

        await client.exec("BEGIN");
        try {
          await client.exec(sqlText);
          await client.query(
            `INSERT INTO "schema_migrations" ("version", "applied_at") VALUES ($1, $2) ON CONFLICT ("version") DO NOTHING`,
            [file, Date.now()],
          );
          await client.exec("COMMIT");
          newlyApplied.push(file);
        } catch (err) {
          await client.exec("ROLLBACK").catch(() => {});
          throw err;
        }
      }

      return newlyApplied;
    } finally {
      if (locked) {
        await client.query(`SELECT pg_advisory_unlock(${MIGRATION_ADVISORY_LOCK_KEY})`).catch(() => {});
      }
    }
  });
}
