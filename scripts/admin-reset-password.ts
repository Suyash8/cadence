import { eq } from "drizzle-orm";
import { MAX_PASSWORD_LENGTH, hashPassword } from "../src/infrastructure/auth/password";
import { revokeAllUserSessions } from "../src/infrastructure/auth/session";
import { createPostgresDb } from "../src/infrastructure/db/client";
import { users } from "../src/infrastructure/db/schema";

function readArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 ? process.argv[idx + 1] : undefined;
}

async function main(): Promise<void> {
  const email = readArg("--email")?.trim().toLowerCase();
  const envPassword = process.env["RESET_PASSWORD"];
  const cliPassword = readArg("--password");
  if (!envPassword && cliPassword) {
    console.warn(
      "WARNING: Passing --password on the CLI exposes it in shell history and process lists. Prefer RESET_PASSWORD env var.",
    );
  }
  const password = envPassword ?? cliPassword;
  const databaseUrl = process.env["DATABASE_URL"];

  if (!databaseUrl) {
    console.error("ERROR: DATABASE_URL is required.");
    process.exit(1);
  }
  if (!email || !password || password.length < 8 || password.length > MAX_PASSWORD_LENGTH) {
    console.error(
      `Usage: RESET_PASSWORD=<8-${MAX_PASSWORD_LENGTH}-chars> npm run admin:reset-password -- --email <email>`,
    );
    process.exit(1);
  }

  const rejectRaw = process.env["DATABASE_SSL_REJECT_UNAUTHORIZED"];
  const sslRejectUnauthorized =
    rejectRaw === "true" ? true : rejectRaw === "false" ? false : undefined;
  const db = createPostgresDb(databaseUrl, {
    sslCa: process.env["DATABASE_SSL_CA"] ?? "",
    ...(sslRejectUnauthorized !== undefined ? { sslRejectUnauthorized } : {}),
  });
  try {
    const existing = await db.orm
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    const user = existing[0];
    if (!user) {
      console.error(`User not found: ${email}`);
      process.exit(1);
    }

    const nowMs = Date.now();
    const passwordHash = await hashPassword(password);
    const revokedCount = await db.withTransaction(async (tx) => {
      await tx.update(users).set({ passwordHash, updatedAt: nowMs }).where(eq(users.id, user.id));
      return revokeAllUserSessions(db, user.id, nowMs, tx);
    });

    console.log(`Password updated for ${email}; revoked ${revokedCount} active session(s).`);
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
