import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { signupUser } from "../../src/infrastructure/auth/auth-service";
import { parseEnv } from "../../src/infrastructure/config/env";
import { createPgliteDb } from "../../src/infrastructure/db/client";
import { runMigrations } from "../../src/infrastructure/db/migrate";
import {
  createPerUserRepositories,
  PER_USER_REPOSITORY_KEYS,
} from "../../src/infrastructure/repositories/registry";
import { loadSkillDag } from "../engine/helpers";

function extractFirstParamName(fn: (...args: unknown[]) => unknown): string | null {
  const src = fn.toString().trim();
  const match =
    /^(?:async\s+)?(?:function\s*)?(?:\w+\s*)?\(([^)]*)\)/.exec(src) ??
    /^(?:async\s+)?([A-Za-z_$][\w$]*)\s*=>/.exec(src);
  if (!match || match[1] === undefined) return null;
  const firstRaw = match[1].split(",")[0]?.trim() ?? "";
  const cleaned = firstRaw.replace(/\s*=.*$/, "").trim();
  return cleaned || null;
}

describe("PGlite migrations, persistence across restart & userId registry enforcement", () => {
  it("applies SQL migrations idempotently when run twice", { timeout: 15_000 }, async () => {
    const db = createPgliteDb();
    try {
      const first = await runMigrations(db);
      expect(first).toContain("0001_initial.sql");
      expect(first).toContain("0002_hardening.sql");

      const second = await runMigrations(db);
      expect(second).toEqual([]);
    } finally {
      await db.close();
    }
  });

  it(
    "enforces userId as the exact first parameter on every method in the per-user repository registry",
    { timeout: 15_000 },
    async () => {
      const db = createPgliteDb();
      try {
        const repos = createPerUserRepositories(db);
        expect(Object.keys(repos).sort()).toEqual([...PER_USER_REPOSITORY_KEYS].sort());

        for (const repoKey of PER_USER_REPOSITORY_KEYS) {
          const repo = repos[repoKey] as unknown as Record<string, unknown>;
          const methodNames = Object.keys(repo);
          expect(methodNames.length).toBeGreaterThan(0);

          for (const methodName of methodNames) {
            const member = repo[methodName];
            expect(typeof member, `${repoKey}.${methodName} must be a function`).toBe("function");
            const firstParam = extractFirstParamName(member as (...args: unknown[]) => unknown);
            expect(firstParam, `${repoKey}.${methodName} must take userId as first parameter`).toBe(
              "userId",
            );
          }
        }
      } finally {
        await db.close();
      }
    },
  );

  it(
    "persists users, skills, and telemetry across PGlite database close and reopen",
    { timeout: 15_000 },
    async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "cadence-pglite-restart-"));
      const dag = loadSkillDag();
      const nowMs = 1_767_254_400_000;

      try {
        const db1 = createPgliteDb(tempDir);
        await runMigrations(db1);
        const signupRes = await signupUser(
          db1,
          { email: "persist@example.com", password: "correct-horse-battery" },
          { ALLOW_SIGNUP: "true", INVITE_CODES: [] },
          dag,
          nowMs,
        );
        expect(signupRes.ok).toBe(true);
        if (!signupRes.ok) throw new Error("signup failed");

        const repos1 = createPerUserRepositories(db1);
        await repos1.telemetry.appendEvent(signupRes.userId, {
          id: "ev-persist-1",
          clientEventId: "client-persist-1",
          eventType: "attempt",
          payloadJson: { note: "persisted" },
          engineVersion: "1.0.0",
          occurredAt: nowMs,
          recordedAt: nowMs,
        });
        await db1.close();

        // Reopen a brand new PGlite instance against the same directory
        const db2 = createPgliteDb(tempDir);
        try {
          const reApplied = await runMigrations(db2);
          expect(reApplied).toEqual([]);

          const repos2 = createPerUserRepositories(db2);
          const profile = await repos2.userData.getProfile(signupRes.userId);
          expect(profile?.email).toBe("persist@example.com");

          const skills = await repos2.skills.getAllSkills(signupRes.userId);
          expect(skills.length).toBe(loadSkillDag().nodes.length);

          const events = await repos2.telemetry.listEvents(signupRes.userId);
          expect(events).toHaveLength(1);
          expect(events[0]?.clientEventId).toBe("client-persist-1");
        } finally {
          await db2.close();
        }
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    },
  );

  it("validates JUDGE0_URL, numeric env defaults, and enforces COOKIE_SECURE on HTTPS production", () => {
    const parsedHttps = parseEnv({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://u:p@localhost:5432/db",
      APP_URL: "https://cadence.example.com",
      PG_POOL_MAX: "",
      TRUSTED_PROXY_HOPS: "",
      JUDGE0_URL: "https://judge0.example.com",
    });
    expect(parsedHttps.JUDGE0_URL).toBe("https://judge0.example.com");
    expect(parsedHttps.PG_POOL_MAX).toBeUndefined();
    expect(parsedHttps.TRUSTED_PROXY_HOPS).toBe(1);
    expect(parsedHttps.COOKIE_SECURE).toBe(true);

    expect(() =>
      parseEnv({
        NODE_ENV: "production",
        DATABASE_URL: "postgres://u:p@localhost:5432/db",
        APP_URL: "https://cadence.example.com",
        JUDGE0_URL: "javascript:alert(1)",
      }),
    ).toThrow(/JUDGE0_URL/);

    expect(() =>
      parseEnv({
        NODE_ENV: "production",
        DATABASE_URL: "postgres://u:p@localhost:5432/db",
        APP_URL: "https://cadence.example.com",
        COOKIE_SECURE: "false",
      }),
    ).toThrow(/COOKIE_SECURE/);
  });
});
