import { createPgliteDb, createPostgresDb } from "../src/infrastructure/db/client";
import { runMigrations } from "../src/infrastructure/db/migrate";

async function main(): Promise<void> {
  const databaseUrl = process.env["DATABASE_URL"];
  if (!databaseUrl) {
    console.error("ERROR: DATABASE_URL environment variable is required.");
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
    const applied = await runMigrations(db);
    console.log(
      applied.length === 0
        ? "Database migrations up to date."
        : `Applied migrations: ${applied.join(", ")}`,
    );
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
