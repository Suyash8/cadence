import fs from "node:fs";
import path from "node:path";
import type { CadenceDb } from "./client";
import { schemaMigrations } from "./schema";

export async function runMigrations(
  db: CadenceDb,
  migrationsDir: string = path.join(process.cwd(), "drizzle"),
): Promise<string[]> {
  await db.execSql(`
    CREATE TABLE IF NOT EXISTS "schema_migrations" (
      "version" TEXT PRIMARY KEY,
      "applied_at" BIGINT NOT NULL
    );
  `);

  const appliedRows = await db.orm.select().from(schemaMigrations);
  const applied = new Set(appliedRows.map((r) => r.version));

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
      /*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ migrationsDir, file),
      "utf8",
    );
    await db.execSql(`BEGIN;\n${sqlText}\nCOMMIT;`);
    await db.orm
      .insert(schemaMigrations)
      .values({ version: file, appliedAt: Date.now() })
      .onConflictDoNothing();
    newlyApplied.push(file);
  }

  return newlyApplied;
}
