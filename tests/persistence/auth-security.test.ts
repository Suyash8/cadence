import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { extractClientIp } from "../../src/app/api/_lib/http";
import { loginUser, signupUser } from "../../src/infrastructure/auth/auth-service";
import { verifyCsrfAndOrigin } from "../../src/infrastructure/auth/csrf";
import { hashPassword, verifyPassword } from "../../src/infrastructure/auth/password";
import {
  formatSessionCookie,
  getSessionCookieName,
  revokeAllUserSessions,
  revokeSession,
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_SLIDING_TTL_MS,
  validateAndSlideSession,
} from "../../src/infrastructure/auth/session";
import { createPgliteDb } from "../../src/infrastructure/db/client";
import { runMigrations } from "../../src/infrastructure/db/migrate";
import { sessions, skillState } from "../../src/infrastructure/db/schema";
import { createPerUserRepositories } from "../../src/infrastructure/repositories/registry";
import { loadSkillDag } from "../engine/helpers";

describe("Auth, Argon2id, sessions, CSRF, Postgres rate limiting & account lifecycle", () => {
  it(
    "hashes passwords with Argon2id and enforces ALLOW_SIGNUP modes (false, invite, true)",
    { timeout: 15_000 },
    async () => {
      const h = await hashPassword("super-secret-pass");
      expect(h.startsWith("$argon2id$")).toBe(true);
      expect(await verifyPassword(h, "super-secret-pass")).toBe(true);
      expect(await verifyPassword(h, "wrong-pass")).toBe(false);

      const db = createPgliteDb();
      try {
        await runMigrations(db);
        const dag = loadSkillDag();
        const t0 = 1_767_254_400_000;

        const disabled = await signupUser(
          db,
          { email: "a@example.com", password: "password123" },
          { ALLOW_SIGNUP: "false", INVITE_CODES: [] },
          dag,
          t0,
        );
        expect(disabled.ok).toBe(false);
        if (!disabled.ok) expect(disabled.status).toBe(403);

        const badInvite = await signupUser(
          db,
          { email: "a@example.com", password: "password123", inviteCode: "NOPE" },
          { ALLOW_SIGNUP: "invite", INVITE_CODES: ["CADENCE-VIP"] },
          dag,
          t0,
        );
        expect(badInvite.ok).toBe(false);
        if (!badInvite.ok) expect(badInvite.status).toBe(403);

        const goodInvite = await signupUser(
          db,
          { email: "a@example.com", password: "password123", inviteCode: "CADENCE-VIP" },
          { ALLOW_SIGNUP: "invite", INVITE_CODES: ["CADENCE-VIP"] },
          dag,
          t0,
        );
        expect(goodInvite.ok).toBe(true);
      } finally {
        await db.close();
      }
    },
  );

  it(
    "enforces Postgres rate limiting (5 fails/15m), generic auth errors, hashed sessions, sliding/absolute expiry, revocation & CSRF",
    { timeout: 15_000 },
    async () => {
      const db = createPgliteDb();
      try {
        await runMigrations(db);
        const dag = loadSkillDag();
        const t0 = 1_767_254_400_000;

        const signed = await signupUser(
          db,
          { email: "user@example.com", password: "correct-password-1" },
          { ALLOW_SIGNUP: "true", INVITE_CODES: [] },
          dag,
          t0,
        );
        if (!signed.ok) throw new Error("signup failed");

        // Raw token is never stored in sessions table
        const dbSessions = await db.orm
          .select()
          .from(sessions)
          .where(eq(sessions.userId, signed.userId));
        expect(dbSessions).toHaveLength(1);
        expect(dbSessions[0]?.tokenHash).not.toBe(signed.createdSession.rawToken);
        expect(dbSessions[0]?.tokenHash).toHaveLength(64);

        // Cookie security flags
        expect(getSessionCookieName(true)).toBe("__Host-cadence_session");
        expect(getSessionCookieName(false)).toBe("cadence_session");
        expect(formatSessionCookie("tok", true)).toContain("Secure");
        expect(formatSessionCookie("tok", true)).toContain("HttpOnly");
        expect(formatSessionCookie("tok", true)).toContain("SameSite=Lax");

        // Sliding 30d & absolute 90d expiry
        const validDay10 = await validateAndSlideSession(
          db,
          signed.createdSession.rawToken,
          t0 + 10 * 24 * 3600_000,
        );
        expect(validDay10?.userId).toBe(signed.userId);
        expect(validDay10?.expiresAt).toBe(
          Math.min(t0 + 10 * 24 * 3600_000 + SESSION_SLIDING_TTL_MS, t0 + SESSION_ABSOLUTE_TTL_MS),
        );

        // Past 90d absolute cap -> invalid even if recently used
        const expiredAbsolute = await validateAndSlideSession(
          db,
          signed.createdSession.rawToken,
          t0 + SESSION_ABSOLUTE_TTL_MS + 1000,
        );
        expect(expiredAbsolute).toBeNull();

        // Generic errors and 5-failure rate limit in 15m window
        for (let i = 0; i < 5; i += 1) {
          const failRes = await loginUser(
            db,
            { email: "user@example.com", password: "wrong-password", ip: "10.0.0.1" },
            t0 + i * 1000,
          );
          expect(failRes.ok).toBe(false);
          if (!failRes.ok) {
            expect(failRes.status).toBe(401);
            expect(failRes.error).toBe("Invalid email or password.");
          }
        }

        // Unknown email produces identical generic error
        const unknownFail = await loginUser(
          db,
          { email: "nobody@example.com", password: "wrong-password", ip: "10.0.0.99" },
          t0 + 1000,
        );
        expect(unknownFail.ok).toBe(false);
        if (!unknownFail.ok) {
          expect(unknownFail.error).toBe("Invalid email or password.");
        }

        // 6th attempt from same (ip, email) is rate-limited (429)
        const blocked = await loginUser(
          db,
          { email: "user@example.com", password: "correct-password-1", ip: "10.0.0.1" },
          t0 + 6000,
        );
        expect(blocked.ok).toBe(false);
        if (!blocked.ok) {
          expect(blocked.status).toBe(429);
          expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
        }

        // Different IP is unaffected and succeeds, issuing a new session
        const okLogin = await loginUser(
          db,
          { email: "user@example.com", password: "correct-password-1", ip: "10.0.0.2" },
          t0 + 7000,
        );
        expect(okLogin.ok).toBe(true);
        if (!okLogin.ok) throw new Error("expected login ok");

        // CSRF Origin/Host + token verification
        expect(
          verifyCsrfAndOrigin({
            method: "POST",
            originHeader: "https://evil.example",
            hostHeader: "localhost:3000",
            appUrl: "http://localhost:3000",
            csrfHeader: okLogin.createdSession.session.csrfToken,
            sessionCsrfToken: okLogin.createdSession.session.csrfToken,
          }).ok,
        ).toBe(false);

        expect(
          verifyCsrfAndOrigin({
            method: "POST",
            originHeader: "http://localhost:3000",
            hostHeader: "localhost:3000",
            appUrl: "http://localhost:3000",
            csrfHeader: okLogin.createdSession.session.csrfToken,
            sessionCsrfToken: okLogin.createdSession.session.csrfToken,
          }).ok,
        ).toBe(true);

        // Missing Origin and Referer must be rejected even if Host matches APP_URL
        expect(
          verifyCsrfAndOrigin({
            method: "POST",
            originHeader: null,
            refererHeader: null,
            hostHeader: "localhost:3000",
            appUrl: "http://localhost:3000",
            csrfHeader: okLogin.createdSession.session.csrfToken,
            sessionCsrfToken: okLogin.createdSession.session.csrfToken,
          }).ok,
        ).toBe(false);

        // X-Forwarded-For spoofing ignored when trustedProxyHops === 0, parsed right-to-left when > 0
        const spoofReq = new Request("http://localhost:3000/api/auth/login", {
          headers: { "x-forwarded-for": "1.2.3.4, 203.0.113.5, 10.0.0.1" },
        });
        expect(extractClientIp(spoofReq, 0)).toBe("direct");
        expect(extractClientIp(spoofReq, 1)).toBe("10.0.0.1");
        expect(extractClientIp(spoofReq, 2)).toBe("203.0.113.5");

        // IP-independent per-email bucket stops rotating-IP brute force (15 failures max)
        for (let i = 0; i < 15; i += 1) {
          await loginUser(
            db,
            { email: "spray@example.com", password: "wrong", ip: `198.51.100.${i}` },
            t0 + i * 100,
          );
        }
        const sprayedBlocked = await loginUser(
          db,
          { email: "spray@example.com", password: "wrong", ip: "198.51.100.250" },
          t0 + 2000,
        );
        expect(sprayedBlocked.ok).toBe(false);
        if (!sprayedBlocked.ok) {
          expect(sprayedBlocked.status).toBe(429);
        }

        // Revocation & log-out-everywhere
        expect(await revokeSession(db, okLogin.createdSession.rawToken, t0 + 8000)).toBe(true);
        expect(
          await validateAndSlideSession(db, okLogin.createdSession.rawToken, t0 + 9000),
        ).toBeNull();

        const login2 = await loginUser(
          db,
          { email: "user@example.com", password: "correct-password-1", ip: "10.0.0.2" },
          t0 + 10_000,
        );
        if (!login2.ok) throw new Error("expected login2 ok");
        const revokedCount = await revokeAllUserSessions(db, signed.userId, t0 + 11_000);
        expect(revokedCount).toBeGreaterThanOrEqual(2);
        expect(
          await validateAndSlideSession(db, login2.createdSession.rawToken, t0 + 12_000),
        ).toBeNull();

        // Full JSON export & cascade account deletion
        const repos = createPerUserRepositories(db);
        const exported = await repos.userData.exportAllUserData(signed.userId, t0 + 13_000);
        expect(exported?.profile.email).toBe("user@example.com");
        expect(exported?.skills).toHaveLength(72);
        expect(JSON.stringify(exported)).not.toContain("passwordHash");

        expect(await repos.userData.deleteAccount(signed.userId)).toBe(true);
        const remainingSkills = await db.orm
          .select()
          .from(skillState)
          .where(eq(skillState.userId, signed.userId));
        expect(remainingSkills).toHaveLength(0);
      } finally {
        await db.close();
      }
    },
  );
});
