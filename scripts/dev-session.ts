// scripts/dev-session.ts
// Creates a signed-up, onboarded dev session against APP_URL and prints shell exports:
//   COOKIE=...
//   CSRF=...
//   USER_ID=...
// Usage: eval "$(npx tsx scripts/dev-session.ts)"

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function loadEnvIfUnset(): void {
  try {
    const raw = readFileSync(resolve(process.cwd(), ".env"), "utf8");
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  } catch {
    // .env optional
  }
}

async function main(): Promise<void> {
  loadEnvIfUnset();
  const baseUrl = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  const parsed = new URL(baseUrl);
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const email = `dev-${stamp}@example.com`;
  const password = `dev-pass-${stamp}`;

  const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: baseUrl,
      host: parsed.host,
    },
    body: JSON.stringify({
      email,
      password,
      timezone: "UTC",
    }),
  });
  if (!signupRes.ok) {
    const body = await signupRes.text();
    throw new Error(`Signup failed (${signupRes.status}): ${body}`);
  }

  const setCookie = signupRes.headers.get("set-cookie");
  if (!setCookie) {
    throw new Error("Signup response missing Set-Cookie header");
  }
  const cookiePair = setCookie.split(";")[0]!.trim();
  const signupData = (await signupRes.json()) as {
    csrfToken: string;
    user?: { id?: string };
    userId?: string;
  };
  const userId = signupData.user?.id ?? signupData.userId ?? "";

  const completeRes = await fetch(`${baseUrl}/api/diagnostic`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: baseUrl,
      host: parsed.host,
      cookie: cookiePair,
      "x-csrf-token": signupData.csrfToken,
    },
    body: JSON.stringify({
      action: "complete",
      skippedDomains: ["core_cs"],
      skipCoding: true,
      clientEventId: `dev-complete-${stamp}`,
    }),
  });
  if (!completeRes.ok) {
    const body = await completeRes.text();
    throw new Error(`Diagnostic complete failed (${completeRes.status}): ${body}`);
  }

  const esc = (v: string): string => `'${v.replace(/'/g, "'\\''")}'`;
  console.log(`COOKIE=${esc(cookiePair)}`);
  console.log(`CSRF=${esc(signupData.csrfToken)}`);
  console.log(`USER_ID=${esc(userId)}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
