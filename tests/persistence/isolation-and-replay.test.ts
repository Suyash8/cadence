import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  applyAttempt,
  applyDecay,
  applyDiagnosticDomainSeeds,
  createInitialEngineState,
  MS_PER_DAY,
  MS_PER_HOUR,
  propagateFailure,
  validateContentBundle,
} from "../../src/domain/engine";
import { signupUser } from "../../src/infrastructure/auth/auth-service";
import { createPgliteDb } from "../../src/infrastructure/db/client";
import { runMigrations } from "../../src/infrastructure/db/migrate";
import {
  engineDecisions,
  itemState,
  planDays,
  skillState,
} from "../../src/infrastructure/db/schema";
import {
  loadCurrentProjection,
  replayUserFromEvents,
} from "../../src/infrastructure/replay/replay-user";
import { createPerUserRepositories } from "../../src/infrastructure/repositories/registry";
import { DEFAULT_CONFIG, loadSkillDag, makeAttempt, makeClock } from "../engine/helpers";

describe("Cross-tenant isolation, telemetry idempotency & deterministic event replay", () => {
  it(
    "isolates every repository table strictly between User A and User B",
    { timeout: 15_000 },
    async () => {
      const db = createPgliteDb();
      try {
        await runMigrations(db);
        const dag = loadSkillDag();
        const t0 = 1_767_254_400_000;

        const userA = await signupUser(
          db,
          { email: "alice@example.com", password: "password-alice-1" },
          { ALLOW_SIGNUP: "true", INVITE_CODES: [] },
          dag,
          t0,
        );
        const userB = await signupUser(
          db,
          { email: "bob@example.com", password: "password-bob-1" },
          { ALLOW_SIGNUP: "true", INVITE_CODES: [] },
          dag,
          t0,
        );
        if (!userA.ok || !userB.ok) throw new Error("signup failed");

        const repos = createPerUserRepositories(db);

        // Write telemetry, bridge, userContent, timer, and flagged item ONLY for User A
        const ev1 = await repos.telemetry.appendEvent(userA.userId, {
          id: "ev-a-1",
          clientEventId: "cid-shared",
          eventType: "attempt",
          payloadJson: { attempt: makeAttempt() },
          engineVersion: "1.0.0",
          occurredAt: t0,
          recordedAt: t0,
        });
        expect(ev1.duplicate).toBe(false);
        expect(ev1.event.eventSeq).toBe(1);

        // Retrying same clientEventId for User A is idempotent
        const ev1Dup = await repos.telemetry.appendEvent(userA.userId, {
          id: "ev-a-1-dup",
          clientEventId: "cid-shared",
          eventType: "attempt",
          payloadJson: { attempt: makeAttempt() },
          engineVersion: "1.0.0",
          occurredAt: t0,
          recordedAt: t0,
        });
        expect(ev1Dup.duplicate).toBe(true);
        expect(ev1Dup.event.eventSeq).toBe(1);

        // Same clientEventId for User B is allowed and gets User B's own seq=1
        const evB = await repos.telemetry.appendEvent(userB.userId, {
          id: "ev-b-1",
          clientEventId: "cid-shared",
          eventType: "attempt",
          payloadJson: { attempt: makeAttempt() },
          engineVersion: "1.0.0",
          occurredAt: t0,
          recordedAt: t0,
        });
        expect(evB.duplicate).toBe(false);
        expect(evB.event.eventSeq).toBe(1);

        await repos.bridge.upsertRequest(userA.userId, {
          prompt_id: "prompt-a",
          trigger: "LOW_INVENTORY",
          scope: "dp.one_d",
          status: "open",
          created_at: t0,
          expires_at: t0 + MS_PER_DAY,
          dismissed_at: null,
        });
        const bundleRes = validateContentBundle(
          JSON.stringify({
            prompt_id: "prompt-a",
            nodes: [
              {
                id: "dp.user_only",
                name: "User Only DP",
                domain: "dsa",
                category: "Dynamic Programming",
                prerequisites: ["dp.one_d"],
                aliases: ["user only dp"],
              },
            ],
            items: [
              {
                id: "user-item-a",
                domain: "dsa",
                title: "Alice Custom Problem",
                url: "https://leetcode.com/problems/two-sum/",
                subskills: ["dp.user_only"],
                archetype: "custom_arch",
                difficulty_elo: 1500,
                par_minutes: 25,
                tags: [],
              },
            ],
          }),
          {
            dag,
            existingItemIds: [],
            existingUserNodeIds: [],
            existingUserEdges: [],
            openRequests: await repos.bridge.listRequests(userA.userId),
            allowedUrlHosts: ["leetcode.com"],
            clock: makeClock(t0 + 1000),
          },
        );
        if (!bundleRes.ok) throw new Error("bundle failed");
        await repos.userContent.importBundle(userA.userId, bundleRes.bundle, t0 + 1000);
        await repos.userContent.flagItem(userA.userId, "dsa.two-sum", "typo", t0 + 2000);
        await repos.timer.upsertSession(userA.userId, {
          id: "timer-a",
          userId: userA.userId,
          itemId: "dsa.two-sum",
          currentPhase: "think",
          phaseStartedAt: t0,
          pausedAt: null,
          accumulatedThinkMs: 1000,
          accumulatedCodeMs: 0,
          accumulatedDebugMs: 0,
          lastActivityAt: t0,
          idleGapCount: 0,
          completedAt: null,
        });

        // Verify User B sees zero of User A's records
        expect(await repos.bridge.listRequests(userB.userId)).toHaveLength(0);
        expect(await repos.userContent.listNodes(userB.userId)).toHaveLength(0);
        expect(await repos.userContent.listItems(userB.userId)).toHaveLength(0);
        expect(await repos.userContent.listFlaggedItems(userB.userId)).toHaveLength(0);
        expect(await repos.timer.listActiveSessions(userB.userId)).toHaveLength(0);
        expect(await repos.timer.getSession(userB.userId, "timer-a")).toBeNull();
        expect(
          await repos.userData.updateSettings(userB.userId, { sprint_days: 20 }, t0),
        ).not.toBeNull();
        expect((await repos.userData.getProfile(userA.userId))?.sprint_days).toBe(15);
      } finally {
        await db.close();
      }
    },
  );

  it(
    "rebuilds derived projections identically from telemetry_events via replayUserFromEvents",
    { timeout: 15_000 },
    async () => {
      const db = createPgliteDb();
      try {
        await runMigrations(db);
        const dag = loadSkillDag();
        const t0 = 1_767_254_400_000;

        const signed = await signupUser(
          db,
          { email: "replay@example.com", password: "password-replay-1" },
          { ALLOW_SIGNUP: "true", INVITE_CODES: [] },
          dag,
          t0,
        );
        if (!signed.ok) throw new Error("signup failed");
        const userId = signed.userId;
        const repos = createPerUserRepositories(db);

        // Simulate live execution across diagnostic seed, 3 clean attempts, 1 fair failure, and decay
        let liveState = createInitialEngineState(dag, DEFAULT_CONFIG, makeClock(t0));

        const tSeed = t0 + 1000;
        liveState = applyDiagnosticDomainSeeds(
          liveState,
          dag,
          { dsa: 0.5 },
          makeClock(tSeed),
        ).state;
        await repos.telemetry.appendEvent(userId, {
          id: "e-seed",
          clientEventId: "c-seed",
          eventType: "diagnostic_seed",
          payloadJson: { domain_estimates: { dsa: 0.5 } },
          engineVersion: "1.0.0",
          occurredAt: tSeed,
          recordedAt: tSeed,
        });

        const attemptConfigs = [
          {
            id: "a1",
            item: "i1",
            sub: "ah.frequency_maps",
            arch: "arch_1",
            solved: true,
            dt: 2 * MS_PER_HOUR,
          },
          {
            id: "a2",
            item: "i2",
            sub: "ah.frequency_maps",
            arch: "arch_2",
            solved: true,
            dt: 26 * MS_PER_HOUR,
          },
          {
            id: "a3",
            item: "i3",
            sub: "ah.frequency_maps",
            arch: "arch_1",
            solved: true,
            dt: 52 * MS_PER_HOUR,
          },
          {
            id: "a4",
            item: "i4",
            sub: "dp.knapsack",
            arch: "knapsack_01",
            solved: false,
            dt: 54 * MS_PER_HOUR,
          },
        ];

        for (const cfg of attemptConfigs) {
          const ts = t0 + cfg.dt;
          const attempt = makeAttempt({
            event_id: cfg.id,
            item_id: cfg.item,
            subskills: [cfg.sub],
            archetype: cfg.arch,
            difficulty_elo: 1350,
            solved: cfg.solved,
            occurred_at: ts,
          });
          liveState = applyAttempt(liveState, attempt, { dag }, makeClock(ts)).state;
          if (!cfg.solved) {
            liveState = propagateFailure(
              liveState,
              dag,
              cfg.sub,
              attempt.difficulty_elo,
              false,
              attempt.event_id,
              makeClock(ts),
            ).state;
          }
          await repos.telemetry.appendEvent(userId, {
            id: `ev-${cfg.id}`,
            clientEventId: `cid-${cfg.id}`,
            eventType: "attempt",
            payloadJson: {
              attempt,
              propagate_on_fail: !cfg.solved,
            },
            engineVersion: "1.0.0",
            occurredAt: ts,
            recordedAt: ts,
          });
        }

        const tDecay = t0 + 180 * MS_PER_DAY;
        liveState = applyDecay(liveState, makeClock(tDecay)).state;
        await repos.telemetry.appendEvent(userId, {
          id: "ev-decay",
          clientEventId: "cid-decay",
          eventType: "decay",
          payloadJson: {},
          engineVersion: "1.0.0",
          occurredAt: tDecay,
          recordedAt: tDecay,
        });

        // Persist live projections into DB
        await repos.skills.replaceAllSkills(userId, Object.values(liveState.skills));
        await repos.items.replaceAllCards(userId, Object.values(liveState.cards));
        await repos.plans.replaceAllPlanDays(userId, Object.values(liveState.plan_days));
        await repos.snapshot.upsertSnapshot(userId, {
          userId,
          stateVersion: liveState.state_version,
          engineVersion: liveState.engine_version,
          consecutiveSlips: liveState.consecutive_slips,
          throttlePercent: liveState.throttle_percent,
          sprintDayCounter: liveState.sprint_day_counter,
          lastActiveLocalDate: liveState.last_active_local_date,
          carryOver: liveState.carry_over_items,
          probeQueue: liveState.probe_queue,
          pairProbeTimestamps: liveState.pair_probe_timestamps,
          subskillProbeTimestamps: liveState.subskill_probe_timestamps,
          dailyProbeCounts: liveState.daily_probe_counts,
          planHints: liveState.plan_hints,
          updatedAt: tDecay,
        });
        await repos.decisions.replaceAllDecisions(userId, liveState.decisions);

        const liveProjection = await loadCurrentProjection(db, userId);

        // Wipe derived tables completely, then rebuild via replayUserFromEvents
        await db.orm.delete(skillState).where(eq(skillState.userId, userId));
        await db.orm.delete(itemState).where(eq(itemState.userId, userId));
        await db.orm.delete(planDays).where(eq(planDays.userId, userId));
        await db.orm.delete(engineDecisions).where(eq(engineDecisions.userId, userId));

        await replayUserFromEvents(db, userId, dag);
        const replayedProjection = await loadCurrentProjection(db, userId);

        expect(JSON.stringify(replayedProjection)).toBe(JSON.stringify(liveProjection));
        expect(
          replayedProjection.skills.find((s) => s.id === "ah.frequency_maps")?.verification_state,
        ).toBe("DECAYING");
      } finally {
        await db.close();
      }
    },
  );
});
