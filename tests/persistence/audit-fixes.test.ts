import { describe, expect, it } from "vitest";
import { markPlanItemCompleted } from "../../src/application/state-helpers";
import { createInitialEngineState, incrementLocalDate } from "../../src/domain/engine";
import { signupUser } from "../../src/infrastructure/auth/auth-service";
import {
  MAX_PASSWORD_LENGTH,
  hashPassword,
  verifyPassword,
} from "../../src/infrastructure/auth/password";
import {
  PostgresRateLimiter,
  RATE_LIMIT_WINDOW_MS,
} from "../../src/infrastructure/auth/rate-limiter";
import {
  SESSION_SLIDE_THROTTLE_MS,
  validateAndSlideSession,
} from "../../src/infrastructure/auth/session";
import { createPgliteDb } from "../../src/infrastructure/db/client";
import { runMigrations } from "../../src/infrastructure/db/migrate";
import { loadSkillDag } from "../engine/helpers";

describe("Audit remediation regressions", () => {
  it("markPlanItemCompleted resolves only matching subskill probe when item_ids is empty", () => {
    const dag = loadSkillDag();
    const state = createInitialEngineState(
      dag,
      {
        track_id: "systems-backend",
        sprint_days: 14,
        sprint_daily_minutes: 90,
        maintenance_daily_minutes: 45,
        timezone: "UTC",
        rollover_hour: 4,
        target_language: "python",
      },
      { nowMs: () => 1_767_254_400_000 },
    );

    state.probe_queue = [
      {
        id: "p1",
        target_subskill_id: "ar.hashing",
        triggered_by_subskill_id: null,
        reason: "failure_propagation",
        enqueued_at: 1_767_254_400_000,
        local_date: "2026-01-01",
        item_ids: [],
        completed: false,
      },
      {
        id: "p2",
        target_subskill_id: "dp.1d_basic",
        triggered_by_subskill_id: null,
        reason: "failure_propagation",
        enqueued_at: 1_767_254_400_000,
        local_date: "2026-01-01",
        item_ids: [],
        completed: false,
      },
    ];

    const updated = markPlanItemCompleted(state, "item-1", "2026-01-01", true, ["ar.hashing"]);
    expect(updated.probe_queue.find((p) => p.id === "p1")?.completed).toBe(true);
    expect(updated.probe_queue.find((p) => p.id === "p2")?.completed).toBe(false);
  });

  it("incrementLocalDate rejects malformed dates and advances leap years cleanly", () => {
    expect(() => incrementLocalDate("not-a-date")).toThrow(/Invalid local date/);
    expect(() => incrementLocalDate("2026-02-30")).toThrow(/Invalid local date/);
    expect(incrementLocalDate("2024-02-28")).toBe("2024-02-29");
    expect(incrementLocalDate("2024-02-29")).toBe("2024-03-01");
    expect(incrementLocalDate("2026-12-31")).toBe("2027-01-01");
  });

  it("rejects passwords exceeding MAX_PASSWORD_LENGTH", async () => {
    const oversized = "a".repeat(MAX_PASSWORD_LENGTH + 1);
    await expect(hashPassword(oversized)).rejects.toThrow(/maximum length/i);
    const validHash = await hashPassword("short-valid-pass");
    expect(await verifyPassword(validHash, oversized)).toBe(false);
  });

  it(
    "clears stale blockedUntilMs when rate limit window rolls over",
    { timeout: 15_000 },
    async () => {
      const db = createPgliteDb();
      try {
        await runMigrations(db);
        const limiter = new PostgresRateLimiter(db);
        const t0 = 1_767_254_400_000;
        const key = "login:test:rollover";

        // Start window at t0, then trigger backoff near end of window so blockedUntilMs extends past expiry
        await limiter.recordFailure(key, t0, 5);
        for (let i = 0; i < 5; i += 1) {
          await limiter.recordFailure(key, t0 + RATE_LIMIT_WINDOW_MS - 10_000, 5);
        }
        const afterExpiry = t0 + RATE_LIMIT_WINDOW_MS + 1000;
        expect((await limiter.check(key, afterExpiry, 5)).allowed).toBe(true);
        await limiter.recordFailure(key, afterExpiry, 5);
        const nextCheck = await limiter.check(key, afterExpiry + 1000, 5);
        expect(nextCheck.allowed).toBe(true);
        expect(nextCheck.failures).toBe(1);
      } finally {
        await db.close();
      }
    },
  );

  it(
    "validates email format, handles duplicate signup as 409, and throttles session slides",
    { timeout: 15_000 },
    async () => {
      const db = createPgliteDb();
      try {
        await runMigrations(db);
        const dag = loadSkillDag();
        const t0 = 1_767_254_400_000;

        const badEmail = await signupUser(
          db,
          { email: "a@", password: "valid-password-1" },
          { ALLOW_SIGNUP: "true", INVITE_CODES: [] },
          dag,
          t0,
        );
        expect(badEmail.ok).toBe(false);
        if (!badEmail.ok) expect(badEmail.status).toBe(400);

        const first = await signupUser(
          db,
          { email: "dupe@example.com", password: "valid-password-1" },
          { ALLOW_SIGNUP: "true", INVITE_CODES: [] },
          dag,
          t0,
        );
        expect(first.ok).toBe(true);
        if (!first.ok) throw new Error("expected signup ok");

        const second = await signupUser(
          db,
          { email: "dupe@example.com", password: "valid-password-1" },
          { ALLOW_SIGNUP: "true", INVITE_CODES: [] },
          dag,
          t0,
        );
        expect(second.ok).toBe(false);
        if (!second.ok) expect(second.status).toBe(409);

        // Within throttle window: lastSeenAt should not advance
        const within = await validateAndSlideSession(
          db,
          first.createdSession.rawToken,
          t0 + 60_000,
        );
        expect(within?.lastSeenAt).toBe(t0);

        // Past throttle window: lastSeenAt advances
        const past = await validateAndSlideSession(
          db,
          first.createdSession.rawToken,
          t0 + SESSION_SLIDE_THROTTLE_MS + 1000,
        );
        expect(past?.lastSeenAt).toBe(t0 + SESSION_SLIDE_THROTTLE_MS + 1000);
      } finally {
        await db.close();
      }
    },
  );
});
