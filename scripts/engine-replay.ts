import fs from "node:fs";
import path from "node:path";
import type { SkillDag } from "../src/domain/engine";
import { createPostgresDb } from "../src/infrastructure/db/client";
import { replayUserFromEvents } from "../src/infrastructure/replay/replay-user";

function readArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 ? process.argv[idx + 1] : undefined;
}

async function main(): Promise<void> {
  const userId = readArg("--user");
  const databaseUrl = process.env["DATABASE_URL"];

  if (!databaseUrl) {
    console.error("ERROR: DATABASE_URL is required.");
    process.exit(1);
  }
  if (!userId) {
    console.error("Usage: npm run engine:replay -- --user <user_id>");
    process.exit(1);
  }

  const dagPath = path.join(process.cwd(), "content", "skill-dag.json");
  const dag = JSON.parse(fs.readFileSync(dagPath, "utf8")) as SkillDag;
  const rejectRaw = process.env["DATABASE_SSL_REJECT_UNAUTHORIZED"];
  const sslRejectUnauthorized =
    rejectRaw === "true" ? true : rejectRaw === "false" ? false : undefined;
  const db = createPostgresDb(databaseUrl, {
    sslCa: process.env["DATABASE_SSL_CA"] ?? "",
    ...(sslRejectUnauthorized !== undefined ? { sslRejectUnauthorized } : {}),
  });

  try {
    const proj = await replayUserFromEvents(db, userId, dag);
    console.log(
      `Replayed user ${userId}: skills=${proj.skills.length}, cards=${proj.cards.length}, plans=${proj.plans.length}, decisions=${proj.decisions.length}, state_version=${proj.snapshot?.stateVersion ?? 0}`,
    );
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
