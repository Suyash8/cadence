import { describe, expect, it } from "vitest";
import {
  CloseDayRebalanceUseCase,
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
 * The fast-track streak is "3 consecutive clean fast solves in one session", and the pull lands on
 * the current day's plan. A session left open across midnight must not escalate the new day on the
 * strength of yesterday's solves.
 */
describe("fast-track pull-forward across a day boundary", () => {
  it(
    "does not pull from a session whose fast solves all happened on a previous local day",
    { timeout: 60_000 },
    async () => {
      const db = createPgliteDb();
      try {
        await runMigrations(db);
        const catalog = createFileContentCatalog();
        const uow = createPostgresUnitOfWork(db);
        const idGen = makeSequencedIdGen("pf");
        let nowMs = 1_767_261_600_000; // 2026-01-01T10:00:00Z
        const clock = { nowMs: () => nowMs };

        const signed = await signupUser(
          db,
          { email: "session-cross@example.com", password: "strong-password-123", timezone: "UTC" },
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
          clientEventId: "pf-diag-1",
        });
        expect(completed.plan.items.length).toBeGreaterThan(0);

        // Three clean fast solves on 2026-01-01, all in one session that is never closed.
        const attemptUc = new LogAttemptUseCase(uow, catalog, clock, idGen);
        const targets = completed.plan.items.slice(0, 3);
        for (let idx = 0; idx < 3; idx += 1) {
          nowMs += 30_000;
          const res = await attemptUc.execute({
            userId,
            clientEventId: `pf-att-${idx}`,
            itemId: targets[idx]!.item_id,
            tier: "T1",
            solved: true,
            hintsUsed: 0,
            elapsedMinutes: 1,
            timed: true,
            sessionId: "sess-cross",
          });
          expect(res.duplicate).toBe(false);
        }

        // The user closes 2026-01-01 late and the next day's plan is built.
        nowMs += 3600_000;
        const closeUc = new CloseDayRebalanceUseCase(uow, catalog, clock, idGen);
        await closeUc.execute({ userId, localDate: "2026-01-01" });

        nowMs = 1_767_261_600_000 + MS_PER_DAY + 3600_000; // 2026-01-02T11:00:00Z
        const pullUc = new PullForwardUseCase(uow, catalog, clock, idGen);
        const pulled = await pullUc.execute({
          userId,
          sessionId: "sess-cross",
          clientEventId: "pf-pull-cross",
        });

        expect(pulled.localDate).toBe("2026-01-02");
        expect(pulled.pulledItems).toHaveLength(0);
      } finally {
        await db.close?.();
      }
    },
  );
});
