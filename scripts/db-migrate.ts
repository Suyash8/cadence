import { createPostgresDb } from "../src/infrastructure/db/client";
import { runMigrations } from "../src/infrastructure/db/migrate";

async function main(): Promise<void> {
  const databaseUrl = process.env["DATABASE_URL"];
  if (!databaseUrl) {
    console.error("ERROR: DATABASE_URL environment variable is required.");
    process.exit(1);
  }
  const db = createPostgresDb(databaseUrl);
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
