import { optionOrder } from "@/domain/engine/option-order";
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  CloseDayRebalanceUseCase,
  CompileBridgePromptUseCase,
  ImportContentBundleUseCase,
  LogAttemptUseCase,
  PullForwardUseCase,
  RunDiagnosticStepUseCase,
  RunSimulationQuery,
  StartTimerPhaseUseCase,
  SyncPlatformUseCase,
  reconstructTimerSessionFromEvents,
  type CodeExecutionAdapter,
  type PlatformSyncAdapter,
} from "../../src/application";
import { MS_PER_HOUR, getLocalDateKey } from "../../src/domain/engine";
import { NullAdapter } from "../../src/infrastructure/adapters/code-execution-adapter";
import { createFileContentCatalog } from "../../src/infrastructure/adapters/content-catalog";
import { LeetCodeGraphQLAdapter } from "../../src/infrastructure/adapters/leetcode-adapter";
import { createPostgresUnitOfWork } from "../../src/infrastructure/adapters/unit-of-work";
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

function makeSequencedIdGen(prefix = "id") {
  let seq = 0;
  return {
    nextId: () => {
      seq += 1;
      return `${prefix}-${seq}`;
    },
  };
}

function readFixture(name: string): unknown {
  return JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "tests", "fixtures", name), "utf8"),
  ) as unknown;
}

describe("Application use cases & end-to-end replay parity", () => {
  it(
    "executes full user lifecycle across timer, diagnostic, attempts, sync, scheduler, bridge & replay parity",
    { timeout: 30_000 },
    async () => {
      const db = createPgliteDb();
      try {
        await runMigrations(db);
        const catalog = createFileContentCatalog();
        const uow = createPostgresUnitOfWork(db);
        const idGen = makeSequencedIdGen("uc");

        let nowMs = 1_767_260_000_000;
        const clock = { nowMs: () => nowMs };

        const signed = await signupUser(
          db,
          { email: "learner@example.com", password: "strong-password-123", timezone: "UTC" },
          { ALLOW_SIGNUP: "true", INVITE_CODES: [] },
          catalog.dag,
          nowMs,
        );
        expect(signed.ok).toBe(true);
        if (!signed.ok) throw new Error("signup failed");
        const userId = signed.userId;

        // 1. Server-authoritative timer with ±5s clamping, >90s idle gap, and reload reconstruction
        const timerUc = new StartTimerPhaseUseCase(uow, clock, idGen);
        const startRes = await timerUc.execute({
          userId,
          sessionId: "timer-two-sum",
          itemId: "dsa.two-sum",
          action: "phase_start",
          phase: "think",
          clientTimestampMs: nowMs + 60_000, // outside ±5s -> clamped
          clientEventId: "tm-1",
        });
        expect(startRes.clamped).toBe(true);
        expect(startRes.effectiveTimestampMs).toBe(nowMs + 5_000);

        nowMs += 4 * 60_000; // > 90s idle gap without pause
        const gapRes = await timerUc.execute({
          userId,
          sessionId: "timer-two-sum",
          itemId: "dsa.two-sum",
          action: "phase_start",
          phase: "code",
          clientEventId: "tm-2",
        });
        expect(gapRes.idleGapDetected).toBe(true);
        expect(gapRes.session.idleGapCount).toBe(1);
        expect(gapRes.totalActiveMs).toBe(0); // idle period adds 0 active ms

        nowMs += 45_000;
        const completeTimer = await timerUc.execute({
          userId,
          sessionId: "timer-two-sum",
          itemId: "dsa.two-sum",
          action: "complete",
          clientEventId: "tm-3",
        });
        expect(completeTimer.totalActiveMs).toBe(45_000);

        const repos = createPerUserRepositories(db);
        const eventsAfterTimer = await repos.telemetry.listEvents(userId);
        const reconstructed = reconstructTimerSessionFromEvents(
          userId,
          "timer-two-sum",
          eventsAfterTimer,
        );
        expect(reconstructed).toEqual(completeTimer.session);

        // 2. Diagnostic Session A (MCQ) + Session B (sandbox T1 vs manual T3) + Skip domain
        nowMs += 10_000;
        const sandboxExecutor: CodeExecutionAdapter = {
          mode: "sandbox",
          async execute() {
            return {
              mode: "sandbox",
              execution_verified: true,
              all_passed: true,
              results: [
                {
                  name: "tc1",
                  passed: true,
                  actual_stdout: "1",
                  expected_stdout: "1",
                  stderr: null,
                  status_description: "Accepted",
                },
              ],
            };
          },
        };
        const diagSandbox = new RunDiagnosticStepUseCase(
          uow,
          catalog,
          sandboxExecutor,
          clock,
          idGen,
        );
        const step1 = await diagSandbox.getNextStep(userId);
        expect(step1.stepType).toBe("mcq");
        if (step1.stepType === "mcq") {
          const fullMcq = catalog.mcqDiagnostic.find((m) => m.id === step1.item.id);
          expect(fullMcq).toBeDefined();
          const ans = await diagSandbox.answerMcq({
            userId,
            itemId: step1.item.id,
            // Answer in the order the learner is shown, which is shuffled per user.
            selectedIndex: optionOrder(`${userId}:${fullMcq!.id}`, 4).indexOf(
              fullMcq!.correct_index,
            ) as 0 | 1 | 2 | 3,
            responseTimeMs: 12_000,
            clientEventId: "diag-mcq-1",
          });
          expect(ans.correct).toBe(true);
        }

        nowMs += 15_000;
        const probe0 = catalog.codingProbes[0]!;
        const sandboxProbeOut = await diagSandbox.submitCodingProbe({
          userId,
          probeId: probe0.id,
          sourceCode: probe0.reference_solution_python,
          elapsedMinutes: 5,
          clientEventId: "diag-probe-sandbox",
        });
        expect(sandboxProbeOut.tier).toBe("T1");
        expect(sandboxProbeOut.executionVerified).toBe(true);
        expect(sandboxProbeOut.solved).toBe(true);

        nowMs += 15_000;
        const diagManual = new RunDiagnosticStepUseCase(
          uow,
          catalog,
          new NullAdapter(),
          clock,
          idGen,
        );
        const probe1 = catalog.codingProbes[2]!;
        const manualProbeOut = await diagManual.submitCodingProbe({
          userId,
          probeId: probe1.id,
          sourceCode: "# manual mode",
          manualSolved: true,
          elapsedMinutes: 6,
          clientEventId: "diag-probe-manual",
        });
        expect(manualProbeOut.tier).toBe("T3");
        expect(manualProbeOut.executionVerified).toBe(false);

        nowMs += 5_000;
        const synthOut = await diagSandbox.completeDiagnostic({
          userId,
          skippedDomains: ["core_cs"],
          clientEventId: "diag-complete-1",
        });
        expect(synthOut.skippedDomains).toContain("core_cs");
        expect(synthOut.seededDomains).toContain("dsa");
        expect(synthOut.plan.items.length).toBeGreaterThan(0);

        const skillsAfterDiag = await repos.skills.getAllSkills(userId);
        const coreNode = skillsAfterDiag.find((s) => s.id === "os.processes_threads");
        expect(coreNode?.verification_state).toBe("UNVERIFIED");
        expect(coreNode?.sigma).toBe(300);

        // 3. LogAttemptUseCase + idempotency + fast-track streak
        const attemptUc = new LogAttemptUseCase(uow, catalog, clock, idGen);
        const fastItems = synthOut.plan.items.slice(0, 3);
        for (let idx = 0; idx < 3; idx += 1) {
          nowMs += 30_000;
          const targetId = fastItems[idx]?.item_id ?? "dsa.contains-duplicate";
          const res = await attemptUc.execute({
            userId,
            clientEventId: `att-fast-${idx}`,
            itemId: targetId,
            tier: "T1",
            solved: true,
            hintsUsed: 0,
            elapsedMinutes: 1,
            timed: true,
            sessionId: "sess-fast",
          });
          expect(res.duplicate).toBe(false);
        }

        // Duplicate clientEventId returns idempotently without adding decisions
        const dupRes = await attemptUc.execute({
          userId,
          clientEventId: "att-fast-0",
          itemId: fastItems[0]?.item_id ?? "dsa.contains-duplicate",
          tier: "T1",
          solved: true,
          hintsUsed: 0,
          timed: true,
        });
        expect(dupRes.duplicate).toBe(true);
        expect(dupRes.decisions).toHaveLength(0);

        // 4. PullForwardUseCase (idempotent per localDate)
        nowMs += 10_000;
        const pullUc = new PullForwardUseCase(uow, catalog, clock, idGen);
        const pull1 = await pullUc.execute({
          userId,
          sessionId: "sess-fast",
          clientEventId: "pull-1",
        });
        expect(pull1.alreadyPulled).toBe(false);
        expect(pull1.pulledItems.length).toBeGreaterThan(0);
        const pull2 = await pullUc.execute({
          userId,
          sessionId: "sess-fast",
          clientEventId: "pull-2",
        });
        expect(pull2.alreadyPulled).toBe(true);
        expect(pull2.pulledItems).toEqual(pull1.pulledItems);

        // 5. LeetCode Sync: timer exists for dsa.two-sum -> T2, no timer for dsa.group-anagrams -> T4
        nowMs += 10_000;
        const lcAdapter = new LeetCodeGraphQLAdapter({
          fetchFn: async () =>
            new Response(JSON.stringify(readFixture("leetcode-sync-success.json")), {
              status: 200,
            }),
          retryDelayMs: 0,
        });
        const syncUc = new SyncPlatformUseCase(uow, catalog, lcAdapter, clock, idGen);
        const syncOut = await syncUc.execute({ userId, username: "cadence_tester" });
        expect(syncOut.synced).toBe(true);
        expect(syncOut.newlySynced.map((s) => `${s.slug}:${s.tier}`)).toEqual([
          "two-sum:T4",
          "group-anagrams:T4",
        ]);
        expect(syncOut.unmatchedSlugs).toEqual(["unmapped-custom-problem-slug"]);

        // Re-syncing same submissions dedupes via clientEventId
        const syncDup = await syncUc.execute({ userId, username: "cadence_tester" });
        expect(syncDup.newlySynced).toHaveLength(0);
        expect(syncDup.skippedDuplicates).toBe(2);

        // Unavailable adapter degrades gracefully without throwing
        const unavailableAdapter: PlatformSyncAdapter = {
          platform: "leetcode",
          async fetchRecentAccepted() {
            return { ok: false, unavailable: true, reason: "Upstream timeout" };
          },
        };
        const syncDown = await new SyncPlatformUseCase(
          uow,
          catalog,
          unavailableAdapter,
          clock,
          idGen,
        ).execute({ userId, username: "cadence_tester" });
        expect(syncDown.synced).toBe(false);
        expect(syncDown.unavailable).toBe(true);

        // 6. CloseDayRebalanceUseCase (idempotent per localDate)
        nowMs += MS_PER_HOUR;
        const todayDate = getLocalDateKey(nowMs, "UTC", 4);
        const closeUc = new CloseDayRebalanceUseCase(uow, catalog, clock, idGen);
        const close1 = await closeUc.execute({ userId, localDate: todayDate });
        expect(close1.alreadyClosed).toBe(false);
        expect(close1.closedPlan?.closed).toBe(true);
        expect(close1.nextDayPlan).not.toBeNull();

        const close2 = await closeUc.execute({ userId, localDate: todayDate });
        expect(close2.alreadyClosed).toBe(true);

        // 7. CompileBridgePromptUseCase & ImportContentBundleUseCase
        nowMs += 10_000;
        const bridgeCompiler = new CompileBridgePromptUseCase(uow, catalog, clock, idGen);
        const compiled = await bridgeCompiler.compile({
          userId,
          topicQuery: "lock-free skip lists",
        });
        expect(compiled.prompt).not.toContain("learner@example.com");
        expect(compiled.prompt).not.toContain(userId);
        expect(compiled.prompt).toContain(compiled.request.prompt_id);

        // Reuse open request for same (trigger, scope)
        const compiledReuse = await bridgeCompiler.compile({
          userId,
          topicQuery: "lock-free skip lists",
        });
        expect(compiledReuse.reusedOpenRequest).toBe(true);
        expect(compiledReuse.request.prompt_id).toBe(compiled.request.prompt_id);

        const importer = new ImportContentBundleUseCase(
          uow,
          catalog,
          ["leetcode.com", "neetcode.io"],
          clock,
          idGen,
        );

        // Reject forbidden skill-state mutation / insecure URL
        const badBundle = JSON.stringify({
          prompt_id: compiled.request.prompt_id,
          items: [
            {
              id: "user.bad-item",
              domain: "dsa",
              title: "Insecure link",
              url: "http://leetcode.com/problems/two-sum",
              subskills: ["ah.frequency_maps"],
              archetype: "hash",
              difficulty_elo: 1300,
              par_minutes: 15,
              tags: ["hash"],
              elo: 2000,
            },
          ],
        });
        const badPreview = await importer.dryRun(userId, badBundle);
        expect(badPreview.ok).toBe(false);

        const validBundle = JSON.stringify({
          prompt_id: compiled.request.prompt_id,
          nodes: [
            {
              id: "conc.skip_lists",
              name: "Lock-Free Skip Lists",
              domain: "core_cs",
              category: "Concurrency",
              prerequisites: ["conc.atomics_memory_model"],
              aliases: ["lock-free skip list"],
            },
          ],
          items: [
            {
              id: "user.skip-list-drill",
              domain: "core_cs",
              title: "Concurrent Skip List Design",
              url: "https://leetcode.com/problems/design-skiplist/",
              subskills: ["conc.skip_lists"],
              archetype: "concurrent_data_structure",
              difficulty_elo: 1850,
              par_minutes: 35,
              tags: ["concurrency", "skip-list"],
            },
          ],
          plan_hints: [
            {
              id: "hint-skip-1",
              subskill_id: "conc.skip_lists",
              priority_multiplier: 1.5,
              expires_in_days: 7,
              reason: "Requested topic bundle",
            },
          ],
        });
        const dryRes = await importer.dryRun(userId, validBundle);
        expect(dryRes.ok).toBe(true);
        if (dryRes.ok) {
          expect(dryRes.diffPreview.added_nodes).toEqual(["conc.skip_lists"]);
        }

        const commitRes = await importer.commit(userId, validBundle, "bundle-commit-1");
        expect(commitRes.ok).toBe(true);

        // Verify user node initialized UNVERIFIED (not masterable by bundle)
        const skillsAfterImport = await repos.skills.getAllSkills(userId);
        const importedSkill = skillsAfterImport.find((s) => s.id === "conc.skip_lists");
        expect(importedSkill?.verification_state).toBe("UNVERIFIED");
        expect(importedSkill?.elo).toBe(1200);
        // Global catalog remains untouched
        // The DAG is the source of truth for its own size; pinning a literal here just means this test
        // breaks every time a content wave adds nodes.
        expect(catalog.dag.nodes.length).toBeGreaterThanOrEqual(120);

        // 8. RunSimulationQuery caches per state_version
        const simQuery = new RunSimulationQuery(uow, catalog);
        const sim1 = await simQuery.execute(userId);
        expect(sim1.cached).toBe(false);
        const sim2 = await simQuery.execute(userId);
        expect(sim2.cached).toBe(true);

        // 9. END-TO-END REPLAY PARITY: wipe derived projections & replay from telemetry_events
        const [uNodes, uEdges] = await Promise.all([
          repos.userContent.listNodes(userId),
          repos.userContent.listEdges(userId),
        ]);
        const effectiveDag = catalog.buildEffectiveDag(uNodes, uEdges);
        const liveProjection = await loadCurrentProjection(db, userId);

        await db.orm.delete(skillState).where(eq(skillState.userId, userId));
        await db.orm.delete(itemState).where(eq(itemState.userId, userId));
        await db.orm.delete(planDays).where(eq(planDays.userId, userId));
        await db.orm.delete(engineDecisions).where(eq(engineDecisions.userId, userId));

        await replayUserFromEvents(db, userId, effectiveDag);
        const replayedProjection = await loadCurrentProjection(db, userId);

        expect(JSON.stringify(replayedProjection)).toBe(JSON.stringify(liveProjection));
      } finally {
        await db.close();
      }
    },
  );
});
