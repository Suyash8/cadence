import { describe, expect, it } from "vitest";
import { PullForwardUseCase } from "../../src/application";
import { MS_PER_DAY } from "../../src/domain/engine";
import { allowedSubskillsForTier } from "../../src/domain/engine/entitlements";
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
 * PullForwardUseCase resolved the caller's plan tier before its transaction and then never used
 * it, so the plan it built on a day with no plan was not tier-scoped: a Starter learner could be
 * handed Pro-tier drills by a pull-forward. This pins the scope on every item the path plans.
 */
describe("pull-forward builds a tier-scoped plan", () => {
  it(
    "keeps a Starter learner's pulled-forward plan inside the Starter curriculum",
    { timeout: 90_000 },
    async () => {
      const db = createPgliteDb();
      try {
        await runMigrations(db);
        const catalog = createFileContentCatalog();
        const uow = createPostgresUnitOfWork(db);
        const idGen = makeSequencedIdGen("pft");
        const day1 = 1_767_261_600_000;
        let nowMs = day1;
        const clock = { nowMs: () => nowMs };

        const signed = await signupUser(
          db,
          { email: "pulltier@example.com", password: "strong-password-123", timezone: "UTC" },
          { ALLOW_SIGNUP: "true", INVITE_CODES: [] },
          catalog.dag,
          nowMs,
        );
        expect(signed.ok).toBe(true);
        if (!signed.ok) throw new Error("signup failed");
        const userId = signed.userId;

        // The scope the assertion uses, straight from the same domain rule the planner applies.
        const starterAllowed = allowedSubskillsForTier(catalog.dag, "starter");
        const eliteAllowed = allowedSubskillsForTier(catalog.dag, "elite");
        // Non-vacuous: the tiers really do differ, so "inside Starter" is a real constraint.
        expect(starterAllowed.size).toBeGreaterThan(0);
        expect(starterAllowed.size).toBeLessThan(eliteAllowed.size);

        nowMs = day1 + MS_PER_DAY + 3600_000;
        const repos = createPerUserRepositories(db);
        expect(await repos.plans.getPlanDay(userId, "2026-01-02")).toBeNull();

        const pullUc = new PullForwardUseCase(uow, catalog, clock, idGen, {
          resolvePlanTier: async () => "starter",
        });
        await pullUc.execute({ userId, clientEventId: "pft-pull-1" });

        const stored = await repos.plans.getPlanDay(userId, "2026-01-02");
        expect(stored).not.toBeNull();
        expect(stored!.items.length).toBeGreaterThan(0);

        for (const item of stored!.items) {
          const meta = catalog
            .buildEffectiveItems([], [])
            .find((candidate) => candidate.id === item.item_id);
          expect(meta, `planned item ${item.item_id} is not in the catalog`).toBeDefined();
          const subskills = meta!.subskills.length > 0 ? meta!.subskills : item.subskills;
          expect(
            subskills.some((sub) => starterAllowed.has(sub)),
            `${item.item_id} (${subskills.join(",")}) is outside the Starter curriculum`,
          ).toBe(true);
        }
      } finally {
        await db.close?.();
      }
    },
  );
});
