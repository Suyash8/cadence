import fs from "node:fs";
import path from "node:path";
import { createPgliteDb, createPostgresDb, type CadenceDb } from "../src/infrastructure/db/client";
import { schemaMigrations } from "../src/infrastructure/db/schema";

export async function checkPendingMigrations(
  db: CadenceDb,
  migrationsDir: string = path.join(process.cwd(), "drizzle"),
): Promise<{ applied: string[]; pending: string[] }> {
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const appliedRows = await db.orm
    .select({ version: schemaMigrations.version })
    .from(schemaMigrations);
  const appliedSet = new Set(
    appliedRows.map((r) => String(r.version ?? "")).filter((v) => v.length > 0),
  );

  const applied = files.filter((f) => appliedSet.has(f));
  const pending = files.filter((f) => !appliedSet.has(f));
  return { applied, pending };
}

async function main(): Promise<void> {
  const databaseUrl = process.env["DATABASE_URL"];
  if (!databaseUrl) {
    console.error("ERROR: DATABASE_URL is required to verify migrations before deploy.");
    process.exit(1);
  }
  const rejectRaw = process.env["DATABASE_SSL_REJECT_UNAUTHORIZED"];
  const sslRejectUnauthorized =
    rejectRaw === "true" ? true : rejectRaw === "false" ? false : undefined;

  const isPglite = databaseUrl.startsWith("pglite://");
  const db = isPglite
    ? createPgliteDb(
        databaseUrl === "pglite://memory" || databaseUrl === "pglite://mem"
          ? undefined
          : databaseUrl.slice("pglite://".length),
      )
    : createPostgresDb(databaseUrl, {
        sslCa: process.env["DATABASE_SSL_CA"] ?? "",
        ...(sslRejectUnauthorized !== undefined ? { sslRejectUnauthorized } : {}),
      });

  try {
    const { applied, pending } = await checkPendingMigrations(db);
    if (pending.length > 0) {
      console.error(
        `SCHEMA DRIFT BLOCKED DEPLOY: ${pending.length} unapplied migration(s): ${pending.join(", ")}`,
      );
      process.exit(1);
    }
    console.log(`OK: All ${applied.length} migrations applied; schema is up to date.`);
  } finally {
    await db.close();
  }
}

const isDirectRun =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  process.argv[1].endsWith("verify-migrations.ts");

if (isDirectRun) {
  main().catch((err) => {
    console.error("Migration verification failed:", err);
    process.exit(1);
  });
}
