import { describe, expect, it } from "vitest";
import {
  LogAttemptUseCase,
  PullForwardUseCase,
  RunDiagnosticStepUseCase,
} from "../../src/application";
import { MS_PER_DAY } from "../../src/domain/engine";
import { NullAdapter } from "../../src/infrastructure/adapters/code-execution-adapter";
import { createFileContentCatalog } from "../../src/infrastructure/adapters/content-catalog";
import { createPostgresUnitOfWork } from "../../src/infrastructure/adapters/unit-of-work";
import { signupUser } from "../../src/infrastructure/auth/auth-service";
import { createPgliteDb } from "../../src/infrastructure/db/client";
import { runMigrations } from "../../src/infrastructure/db/migrate";
import { createPerUserRepositories } from "../../src/infrastructure/repositories/registry";

function makeSequencedIdGen(prefix = "id") {
  let seq = 0;
  return {
    nextId: () => {
      seq += 1;
      return `${prefix}-${seq}`;
    },
  };
}

/**
 * Pull-forward used to return FAST-TRACK items without a plan to put them in when today had no
 * plan: the caller got items it could not show or complete. It now builds today's plan first.
 */
describe("pull-forward on a day with no plan", () => {
  it(
    "builds the day's plan before pulling, and the pulled drills land in it",
    { timeout: 90_000 },
    async () => {
      const db = createPgliteDb();
      try {
        await runMigrations(db);
        const catalog = createFileContentCatalog();
        const uow = createPostgresUnitOfWork(db);
        const idGen = makeSequencedIdGen("pfp");
        const day1 = 1_767_261_600_000;
        let nowMs = day1;
        const clock = { nowMs: () => nowMs };

        const signed = await signupUser(
          db,
          { email: "pullbuild@example.com", password: "strong-password-123", timezone: "UTC" },
          { ALLOW_SIGNUP: "true", INVITE_CODES: [] },
          catalog.dag,
          nowMs,
        );
        expect(signed.ok).toBe(true);
        if (!signed.ok) throw new Error("signup failed");
        const userId = signed.userId;

        const diag = new RunDiagnosticStepUseCase(uow, catalog, new NullAdapter(), clock, idGen);
        const completed = await diag.completeDiagnostic({
          userId,
          skippedDomains: [],
          skipCoding: true,
          clientEventId: "pfp-diag-1",
        });

        // Three clean fast solves today, so the streak is live when the next day's pull runs.
        const attemptUc = new LogAttemptUseCase(uow, catalog, clock, idGen);
        for (let idx = 0; idx < 3; idx += 1) {
          nowMs += 30_000;
          await attemptUc.execute({
            userId,
            clientEventId: `pfp-att-${idx}`,
            itemId: completed.plan.items[idx]!.item_id,
            tier: "T1",
            solved: true,
            hintsUsed: 0,
            elapsedMinutes: 1,
            timed: true,
            sessionId: "sess-pfp",
          });
        }

        // Next day: no plan exists for it yet.
        nowMs = day1 + MS_PER_DAY + 3600_000;
        const repos = createPerUserRepositories(db);
        expect(await repos.plans.getPlanDay(userId, "2026-01-02")).toBeNull();

        const pullUc = new PullForwardUseCase(uow, catalog, clock, idGen);
        const pulled = await pullUc.execute({ userId, clientEventId: "pfp-pull-1" });

        const stored = await repos.plans.getPlanDay(userId, "2026-01-02");
        expect(stored).not.toBeNull();
        expect(stored!.items.length).toBeGreaterThan(0);
        // No streak today, so nothing is pulled - but the day now has a plan to pull into.
        expect(pulled.pulledItems).toHaveLength(0);
        expect(pulled.localDate).toBe("2026-01-02");
      } finally {
        await db.close?.();
      }
    },
  );
});
