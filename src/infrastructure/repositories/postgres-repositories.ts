import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import crypto from "node:crypto";
import type {
  BridgeRequest,
  EngineConfig,
  EngineDecision,
  FsrsCardState,
  PlanDay,
  SubSkillState,
  ValidatedContentBundle,
} from "@/domain/engine";
import type { CadenceDb, DrizzleDb } from "../db/client";
import {
  bridgeRequests,
  engineDecisions,
  flaggedItems,
  itemState,
  planDays,
  profileSnapshot,
  skillState,
  telemetryEvents,
  timerSessions,
  userContentCards,
  userContentEdges,
  userContentItems,
  userContentNodes,
  users,
} from "../db/schema";
import type {
  AppendTelemetryInput,
  BridgeRepository,
  DecisionsRepository,
  ExportedUserData,
  FlaggedItemRecord,
  ItemsRepository,
  PerUserRepositories,
  PlansRepository,
  ProfileSnapshotRecord,
  SkillsRepository,
  SnapshotRepository,
  TelemetryEventRecord,
  TelemetryEventType,
  TelemetryRepository,
  TimerRepository,
  TimerSessionRecord,
  UserContentCardRecord,
  UserContentEdgeRecord,
  UserContentItemRecord,
  UserContentNodeRecord,
  UserContentRepository,
  UserDataRepository,
  UserProfileRecord,
  UserSettingsPatch,
} from "./types";

function mapTelemetryRow(r: typeof telemetryEvents.$inferSelect): TelemetryEventRecord {
  return {
    id: r.id,
    userId: r.userId,
    eventSeq: r.eventSeq,
    clientEventId: r.clientEventId,
    eventType: r.eventType as TelemetryEventType,
    payloadJson: r.payloadJson,
    engineVersion: r.engineVersion,
    occurredAt: r.occurredAt,
    recordedAt: r.recordedAt,
  };
}

function mapSkillRow(r: typeof skillState.$inferSelect): SubSkillState {
  return {
    id: r.subskillId,
    elo: r.elo,
    sigma: r.sigma,
    p_mastery: r.pMastery,
    distinct_archetypes: [...r.distinctArchetypes],
    seen_archetypes: [...r.seenArchetypes],
    counted_solves: r.countedSolves,
    assisted_solves: r.assistedSolves,
    earliest_counted_solve_at: r.earliestCountedSolveAt,
    latest_counted_solve_at: r.latestCountedSolveAt,
    last_evidence_at: r.lastEvidenceAt,
    consecutive_easy_fails: r.consecutiveEasyFails,
    verification_state: r.verificationState,
    skill_retrievability: r.skillRetrievability,
    remedial_flagged: r.remedialFlagged,
  };
}

function mapCardRow(r: typeof itemState.$inferSelect): FsrsCardState {
  return {
    item_id: r.itemId,
    subskills: [...r.subskills],
    stability: r.stability,
    difficulty: r.difficulty,
    elapsed_days: r.elapsedDays,
    scheduled_days: r.scheduledDays,
    reps: r.reps,
    lapses: r.lapses,
    state: r.state,
    last_review_ms: r.lastReviewMs,
    due_ms: r.dueMs,
  };
}

function mapPlanRow(r: typeof planDays.$inferSelect): PlanDay {
  return {
    local_date: r.localDate,
    day_number: r.dayNumber,
    phase: r.phase,
    planned_minutes: r.plannedMinutes,
    completed_minutes: r.completedMinutes,
    throttle_percent: r.throttlePercent,
    is_recovery_day: r.isRecoveryDay,
    blocks: r.blocksJson,
    items: r.itemsJson,
    closed: r.closed,
    slipped: r.slipped,
    pull_forward_count: r.pullForwardCount,
  };
}

function mapSnapshotRow(r: typeof profileSnapshot.$inferSelect): ProfileSnapshotRecord {
  return {
    userId: r.userId,
    stateVersion: r.stateVersion,
    engineVersion: r.engineVersion,
    consecutiveSlips: r.consecutiveSlips,
    throttlePercent: r.throttlePercent,
    sprintDayCounter: r.sprintDayCounter,
    lastActiveLocalDate: r.lastActiveLocalDate,
    carryOver: r.carryOverJson,
    probeQueue: r.probeQueueJson,
    pairProbeTimestamps: r.pairProbeTimestampsJson,
    subskillProbeTimestamps: r.subskillProbeTimestampsJson,
    dailyProbeCounts: r.dailyProbeCountsJson,
    planHints: r.planHintsJson,
    updatedAt: r.updatedAt,
  };
}

function mapDecisionRow(r: typeof engineDecisions.$inferSelect): EngineDecision {
  return {
    timestamp: r.timestamp,
    trigger_event_id: r.triggerEventId,
    rule_name: r.ruleName,
    inputs_json: r.inputsJson,
    action_taken: r.actionTaken,
    explanation: r.explanation,
    engine_version: r.engineVersion,
  };
}

function mapBridgeRow(r: typeof bridgeRequests.$inferSelect): BridgeRequest {
  return {
    prompt_id: r.promptId,
    trigger: r.trigger as BridgeRequest["trigger"],
    scope: r.scope,
    status: r.status,
    created_at: r.createdAt,
    expires_at: r.expiresAt,
    dismissed_at: r.dismissedAt,
  };
}

function mapUserRow(r: typeof users.$inferSelect): UserProfileRecord {
  return {
    id: r.id,
    email: r.email,
    target_language: r.targetLanguage as EngineConfig["target_language"],
    track_id: r.trackId,
    loop_profile_id: r.loopProfileId,
    sprint_days: r.sprintDays,
    sprint_daily_minutes: r.sprintDailyMinutes,
    maintenance_daily_minutes: r.maintenanceDailyMinutes,
    timezone: r.timezone,
    rollover_hour: r.rolloverHour,
    leetcode_username: r.leetcodeUsername,
    onboarding_completed: r.onboardingCompleted,
    created_at: r.createdAt,
    updated_at: r.updatedAt,
  };
}

function mapTimerRow(r: typeof timerSessions.$inferSelect): TimerSessionRecord {
  return {
    id: r.id,
    userId: r.userId,
    itemId: r.itemId,
    currentPhase: r.currentPhase as TimerSessionRecord["currentPhase"],
    phaseStartedAt: r.phaseStartedAt,
    pausedAt: r.pausedAt,
    accumulatedThinkMs: r.accumulatedThinkMs,
    accumulatedCodeMs: r.accumulatedCodeMs,
    accumulatedDebugMs: r.accumulatedDebugMs,
    lastActivityAt: r.lastActivityAt,
    idleGapCount: r.idleGapCount,
    completedAt: r.completedAt,
  };
}

export function createPostgresRepositories(db: CadenceDb): PerUserRepositories {
  const executor = (tx?: DrizzleDb): DrizzleDb => tx ?? db.orm;

  const telemetry: TelemetryRepository = {
    async appendEvent(
      userId: string,
      input: AppendTelemetryInput,
      tx?: DrizzleDb,
    ): Promise<{ event: TelemetryEventRecord; duplicate: boolean }> {
      const exec = executor(tx);
      const existing = await exec
        .select()
        .from(telemetryEvents)
        .where(
          and(
            eq(telemetryEvents.userId, userId),
            eq(telemetryEvents.clientEventId, input.clientEventId),
          ),
        )
        .limit(1);

      if (existing[0]) {
        return { event: mapTelemetryRow(existing[0]), duplicate: true };
      }

      const maxRes = await exec
        .select({ maxSeq: sql<number>`COALESCE(MAX(${telemetryEvents.eventSeq}), 0)` })
        .from(telemetryEvents)
        .where(eq(telemetryEvents.userId, userId));

      const nextSeq = Number(maxRes[0]?.maxSeq ?? 0) + 1;
      const recordedAt = input.recordedAt ?? Date.now();

      const inserted = await exec
        .insert(telemetryEvents)
        .values({
          id: input.id,
          userId,
          eventSeq: nextSeq,
          clientEventId: input.clientEventId,
          eventType: input.eventType,
          payloadJson: input.payloadJson,
          engineVersion: input.engineVersion,
          occurredAt: input.occurredAt,
          recordedAt,
        })
        .onConflictDoNothing({
          target: [telemetryEvents.userId, telemetryEvents.clientEventId],
        })
        .returning();

      const row = inserted[0];
      if (!row) {
        const conflicted = await exec
          .select()
          .from(telemetryEvents)
          .where(
            and(
              eq(telemetryEvents.userId, userId),
              eq(telemetryEvents.clientEventId, input.clientEventId),
            ),
          )
          .limit(1);
        if (conflicted[0]) {
          return { event: mapTelemetryRow(conflicted[0]), duplicate: true };
        }
        throw new Error("Failed to insert telemetry event.");
      }
      return { event: mapTelemetryRow(row), duplicate: false };
    },

    async listEvents(userId: string, tx?: DrizzleDb): Promise<TelemetryEventRecord[]> {
      const rows = await executor(tx)
        .select()
        .from(telemetryEvents)
        .where(eq(telemetryEvents.userId, userId))
        .orderBy(asc(telemetryEvents.eventSeq));
      return rows.map(mapTelemetryRow);
    },

    async listRecentEvents(
      userId: string,
      limit: number,
      tx?: DrizzleDb,
    ): Promise<TelemetryEventRecord[]> {
      const safeLimit = Math.max(1, Math.min(1000, Math.floor(limit)));
      const rows = await executor(tx)
        .select()
        .from(telemetryEvents)
        .where(eq(telemetryEvents.userId, userId))
        .orderBy(desc(telemetryEvents.eventSeq))
        .limit(safeLimit);
      return rows.reverse().map(mapTelemetryRow);
    },

    async listRecentEventsOfTypes(
      userId: string,
      eventTypes: readonly TelemetryEventType[],
      limit: number,
      tx?: DrizzleDb,
    ): Promise<TelemetryEventRecord[]> {
      if (eventTypes.length === 0) return [];
      const safeLimit = Math.max(1, Math.min(1000, Math.floor(limit)));
      const rows = await executor(tx)
        .select()
        .from(telemetryEvents)
        .where(
          and(
            eq(telemetryEvents.userId, userId),
            inArray(telemetryEvents.eventType, [...eventTypes]),
          ),
        )
        .orderBy(desc(telemetryEvents.eventSeq))
        .limit(safeLimit);
      return rows.reverse().map(mapTelemetryRow);
    },

    async listEventsByType(
      userId: string,
      eventType: TelemetryEventType,
      tx?: DrizzleDb,
    ): Promise<TelemetryEventRecord[]> {
      const rows = await executor(tx)
        .select()
        .from(telemetryEvents)
        .where(and(eq(telemetryEvents.userId, userId), eq(telemetryEvents.eventType, eventType)))
        .orderBy(asc(telemetryEvents.eventSeq));
      return rows.map(mapTelemetryRow);
    },

    async getEventByClientId(
      userId: string,
      clientEventId: string,
      tx?: DrizzleDb,
    ): Promise<TelemetryEventRecord | null> {
      const rows = await executor(tx)
        .select()
        .from(telemetryEvents)
        .where(
          and(eq(telemetryEvents.userId, userId), eq(telemetryEvents.clientEventId, clientEventId)),
        )
        .limit(1);
      return rows[0] ? mapTelemetryRow(rows[0]) : null;
    },
  };

  const skills: SkillsRepository = {
    async getAllSkills(userId: string, tx?: DrizzleDb): Promise<SubSkillState[]> {
      const rows = await executor(tx)
        .select()
        .from(skillState)
        .where(eq(skillState.userId, userId))
        .orderBy(asc(skillState.subskillId));
      return rows.map(mapSkillRow);
    },

    async upsertSkills(
      userId: string,
      items: readonly SubSkillState[],
      tx?: DrizzleDb,
    ): Promise<void> {
      if (items.length === 0) return;
      await executor(tx)
        .insert(skillState)
        .values(
          items.map((sk) => ({
            userId,
            subskillId: sk.id,
            elo: sk.elo,
            sigma: sk.sigma,
            pMastery: sk.p_mastery,
            distinctArchetypes: sk.distinct_archetypes,
            seenArchetypes: sk.seen_archetypes,
            countedSolves: sk.counted_solves,
            assistedSolves: sk.assisted_solves,
            earliestCountedSolveAt: sk.earliest_counted_solve_at,
            latestCountedSolveAt: sk.latest_counted_solve_at,
            lastEvidenceAt: sk.last_evidence_at,
            consecutiveEasyFails: sk.consecutive_easy_fails,
            verificationState: sk.verification_state,
            skillRetrievability: sk.skill_retrievability,
            remedialFlagged: sk.remedial_flagged,
          })),
        )
        .onConflictDoUpdate({
          target: [skillState.userId, skillState.subskillId],
          set: {
            elo: sql`excluded.elo`,
            sigma: sql`excluded.sigma`,
            pMastery: sql`excluded.p_mastery`,
            distinctArchetypes: sql`excluded.distinct_archetypes`,
            seenArchetypes: sql`excluded.seen_archetypes`,
            countedSolves: sql`excluded.counted_solves`,
            assistedSolves: sql`excluded.assisted_solves`,
            earliestCountedSolveAt: sql`excluded.earliest_counted_solve_at`,
            latestCountedSolveAt: sql`excluded.latest_counted_solve_at`,
            lastEvidenceAt: sql`excluded.last_evidence_at`,
            consecutiveEasyFails: sql`excluded.consecutive_easy_fails`,
            verificationState: sql`excluded.verification_state`,
            skillRetrievability: sql`excluded.skill_retrievability`,
            remedialFlagged: sql`excluded.remedial_flagged`,
          },
        });
    },

    async replaceAllSkills(
      userId: string,
      items: readonly SubSkillState[],
      tx?: DrizzleDb,
    ): Promise<void> {
      const exec = executor(tx);
      await exec.delete(skillState).where(eq(skillState.userId, userId));
      await skills.upsertSkills(userId, items, exec);
    },
  };

  const items: ItemsRepository = {
    async getAllCards(userId: string, tx?: DrizzleDb): Promise<FsrsCardState[]> {
      const rows = await executor(tx)
        .select()
        .from(itemState)
        .where(eq(itemState.userId, userId))
        .orderBy(asc(itemState.itemId));
      return rows.map(mapCardRow);
    },

    async upsertCards(
      userId: string,
      cards: readonly FsrsCardState[],
      tx?: DrizzleDb,
    ): Promise<void> {
      if (cards.length === 0) return;
      await executor(tx)
        .insert(itemState)
        .values(
          cards.map((c) => ({
            userId,
            itemId: c.item_id,
            subskills: c.subskills,
            stability: c.stability,
            difficulty: c.difficulty,
            elapsedDays: c.elapsed_days,
            scheduledDays: c.scheduled_days,
            reps: c.reps,
            lapses: c.lapses,
            state: c.state,
            lastReviewMs: c.last_review_ms,
            dueMs: c.due_ms,
          })),
        )
        .onConflictDoUpdate({
          target: [itemState.userId, itemState.itemId],
          set: {
            subskills: sql`excluded.subskills`,
            stability: sql`excluded.stability`,
            difficulty: sql`excluded.difficulty`,
            elapsedDays: sql`excluded.elapsed_days`,
            scheduledDays: sql`excluded.scheduled_days`,
            reps: sql`excluded.reps`,
            lapses: sql`excluded.lapses`,
            state: sql`excluded.state`,
            lastReviewMs: sql`excluded.last_review_ms`,
            dueMs: sql`excluded.due_ms`,
          },
        });
    },

    async replaceAllCards(
      userId: string,
      cards: readonly FsrsCardState[],
      tx?: DrizzleDb,
    ): Promise<void> {
      const exec = executor(tx);
      await exec.delete(itemState).where(eq(itemState.userId, userId));
      await items.upsertCards(userId, cards, exec);
    },
  };

  const plans: PlansRepository = {
    async getPlanDay(userId: string, localDate: string, tx?: DrizzleDb): Promise<PlanDay | null> {
      const rows = await executor(tx)
        .select()
        .from(planDays)
        .where(and(eq(planDays.userId, userId), eq(planDays.localDate, localDate)))
        .limit(1);
      return rows[0] ? mapPlanRow(rows[0]) : null;
    },

    async listPlanDays(userId: string, tx?: DrizzleDb, latest?: number): Promise<PlanDay[]> {
      const query = executor(tx).select().from(planDays).where(eq(planDays.userId, userId));
      if (latest === undefined) {
        return (await query.orderBy(asc(planDays.localDate))).map(mapPlanRow);
      }
      const rows = await query.orderBy(desc(planDays.localDate)).limit(latest);
      return rows.reverse().map(mapPlanRow);
    },

    async upsertPlanDay(userId: string, plan: PlanDay, tx?: DrizzleDb): Promise<void> {
      await executor(tx)
        .insert(planDays)
        .values({
          userId,
          localDate: plan.local_date,
          dayNumber: plan.day_number,
          phase: plan.phase,
          plannedMinutes: plan.planned_minutes,
          completedMinutes: plan.completed_minutes,
          throttlePercent: plan.throttle_percent,
          isRecoveryDay: plan.is_recovery_day,
          blocksJson: plan.blocks,
          itemsJson: plan.items,
          closed: plan.closed,
          slipped: plan.slipped,
          pullForwardCount: plan.pull_forward_count,
        })
        .onConflictDoUpdate({
          target: [planDays.userId, planDays.localDate],
          set: {
            dayNumber: plan.day_number,
            phase: plan.phase,
            plannedMinutes: plan.planned_minutes,
            completedMinutes: plan.completed_minutes,
            throttlePercent: plan.throttle_percent,
            isRecoveryDay: plan.is_recovery_day,
            blocksJson: plan.blocks,
            itemsJson: plan.items,
            closed: plan.closed,
            slipped: plan.slipped,
            pullForwardCount: plan.pull_forward_count,
          },
        });
    },

    async replaceAllPlanDays(
      userId: string,
      list: readonly PlanDay[],
      tx?: DrizzleDb,
    ): Promise<void> {
      const exec = executor(tx);
      await exec.delete(planDays).where(eq(planDays.userId, userId));
      const BATCH_SIZE = 500;
      for (let i = 0; i < list.length; i += BATCH_SIZE) {
        const chunk = list.slice(i, i + BATCH_SIZE).map((plan) => ({
          userId,
          localDate: plan.local_date,
          dayNumber: plan.day_number,
          phase: plan.phase,
          plannedMinutes: plan.planned_minutes,
          completedMinutes: plan.completed_minutes,
          throttlePercent: plan.throttle_percent,
          isRecoveryDay: plan.is_recovery_day,
          blocksJson: plan.blocks,
          itemsJson: plan.items,
          closed: plan.closed,
          slipped: plan.slipped,
          pullForwardCount: plan.pull_forward_count,
        }));
        if (chunk.length > 0) {
          await exec.insert(planDays).values(chunk);
        }
      }
    },
  };

  const snapshot: SnapshotRepository = {
    async getSnapshot(userId: string, tx?: DrizzleDb): Promise<ProfileSnapshotRecord | null> {
      const rows = await executor(tx)
        .select()
        .from(profileSnapshot)
        .where(eq(profileSnapshot.userId, userId))
        .limit(1);
      return rows[0] ? mapSnapshotRow(rows[0]) : null;
    },

    async upsertSnapshot(
      userId: string,
      snap: ProfileSnapshotRecord,
      tx?: DrizzleDb,
    ): Promise<void> {
      await executor(tx)
        .insert(profileSnapshot)
        .values({
          userId,
          stateVersion: snap.stateVersion,
          engineVersion: snap.engineVersion,
          consecutiveSlips: snap.consecutiveSlips,
          throttlePercent: snap.throttlePercent,
          sprintDayCounter: snap.sprintDayCounter,
          lastActiveLocalDate: snap.lastActiveLocalDate,
          carryOverJson: snap.carryOver,
          probeQueueJson: snap.probeQueue,
          pairProbeTimestampsJson: snap.pairProbeTimestamps,
          subskillProbeTimestampsJson: snap.subskillProbeTimestamps,
          dailyProbeCountsJson: snap.dailyProbeCounts,
          planHintsJson: snap.planHints,
          updatedAt: snap.updatedAt,
        })
        .onConflictDoUpdate({
          target: profileSnapshot.userId,
          set: {
            stateVersion: snap.stateVersion,
            engineVersion: snap.engineVersion,
            consecutiveSlips: snap.consecutiveSlips,
            throttlePercent: snap.throttlePercent,
            sprintDayCounter: snap.sprintDayCounter,
            lastActiveLocalDate: snap.lastActiveLocalDate,
            carryOverJson: snap.carryOver,
            probeQueueJson: snap.probeQueue,
            pairProbeTimestampsJson: snap.pairProbeTimestamps,
            subskillProbeTimestampsJson: snap.subskillProbeTimestamps,
            dailyProbeCountsJson: snap.dailyProbeCounts,
            planHintsJson: snap.planHints,
            updatedAt: snap.updatedAt,
          },
        });
    },
  };

  const decisions: DecisionsRepository = {
    async appendDecisions(
      userId: string,
      list: readonly EngineDecision[],
      tx?: DrizzleDb,
    ): Promise<void> {
      if (list.length === 0) return;
      const exec = executor(tx);
      const maxRes = await exec
        .select({ maxSeq: sql<number>`COALESCE(MAX(${engineDecisions.seq}), 0)` })
        .from(engineDecisions)
        .where(eq(engineDecisions.userId, userId));
      let seq = Number(maxRes[0]?.maxSeq ?? 0);
      const rows = list.map((d) => {
        seq += 1;
        return {
          id: crypto.randomUUID(),
          userId,
          seq,
          timestamp: d.timestamp,
          triggerEventId: d.trigger_event_id,
          ruleName: d.rule_name,
          inputsJson: d.inputs_json,
          actionTaken: d.action_taken,
          explanation: d.explanation,
          engineVersion: d.engine_version,
        };
      });
      const BATCH_SIZE = 500;
      for (let i = 0; i < rows.length; i += BATCH_SIZE) {
        const chunk = rows.slice(i, i + BATCH_SIZE);
        if (chunk.length > 0) {
          await exec.insert(engineDecisions).values(chunk);
        }
      }
    },

    async listDecisions(
      userId: string,
      limit: number = 200,
      tx?: DrizzleDb,
    ): Promise<EngineDecision[]> {
      const rows = await executor(tx)
        .select()
        .from(engineDecisions)
        .where(eq(engineDecisions.userId, userId))
        .orderBy(asc(engineDecisions.seq))
        .limit(limit);
      return rows.map(mapDecisionRow);
    },

    async replaceAllDecisions(
      userId: string,
      list: readonly EngineDecision[],
      tx?: DrizzleDb,
    ): Promise<void> {
      const exec = executor(tx);
      await exec.delete(engineDecisions).where(eq(engineDecisions.userId, userId));
      await decisions.appendDecisions(userId, list, exec);
    },
  };

  const bridge: BridgeRepository = {
    async listRequests(userId: string, tx?: DrizzleDb): Promise<BridgeRequest[]> {
      const rows = await executor(tx)
        .select()
        .from(bridgeRequests)
        .where(eq(bridgeRequests.userId, userId))
        .orderBy(desc(bridgeRequests.createdAt));
      return rows.map(mapBridgeRow);
    },

    async getRequest(
      userId: string,
      promptId: string,
      tx?: DrizzleDb,
    ): Promise<BridgeRequest | null> {
      const rows = await executor(tx)
        .select()
        .from(bridgeRequests)
        .where(and(eq(bridgeRequests.userId, userId), eq(bridgeRequests.promptId, promptId)))
        .limit(1);
      return rows[0] ? mapBridgeRow(rows[0]) : null;
    },

    async upsertRequest(userId: string, req: BridgeRequest, tx?: DrizzleDb): Promise<void> {
      await executor(tx)
        .insert(bridgeRequests)
        .values({
          promptId: req.prompt_id,
          userId,
          trigger: req.trigger,
          scope: req.scope,
          status: req.status,
          createdAt: req.created_at,
          expiresAt: req.expires_at,
          dismissedAt: req.dismissed_at,
        })
        .onConflictDoUpdate({
          target: bridgeRequests.promptId,
          set: {
            status: req.status,
            dismissedAt: req.dismissed_at,
          },
          where: eq(bridgeRequests.userId, userId),
        });
    },
  };

  const userContent: UserContentRepository = {
    async listNodes(userId: string, tx?: DrizzleDb): Promise<UserContentNodeRecord[]> {
      const rows = await executor(tx)
        .select()
        .from(userContentNodes)
        .where(eq(userContentNodes.userId, userId))
        .orderBy(asc(userContentNodes.nodeId));
      return rows.map((r) => ({
        nodeId: r.nodeId,
        name: r.name,
        domain: r.domain,
        category: r.category,
        prerequisites: [...r.prerequisites],
        aliases: [...r.aliases],
        createdAt: r.createdAt,
      }));
    },

    async listEdges(userId: string, tx?: DrizzleDb): Promise<UserContentEdgeRecord[]> {
      const rows = await executor(tx)
        .select()
        .from(userContentEdges)
        .where(eq(userContentEdges.userId, userId))
        .orderBy(asc(userContentEdges.fromPrereqId), asc(userContentEdges.toNodeId));
      return rows.map((r) => ({
        fromPrereqId: r.fromPrereqId,
        toNodeId: r.toNodeId,
        createdAt: r.createdAt,
      }));
    },

    async listItems(userId: string, tx?: DrizzleDb): Promise<UserContentItemRecord[]> {
      const rows = await executor(tx)
        .select()
        .from(userContentItems)
        .where(eq(userContentItems.userId, userId))
        .orderBy(asc(userContentItems.itemId));
      return rows.map((r) => ({
        itemId: r.itemId,
        domain: r.domain,
        title: r.title,
        url: r.url,
        subskills: [...r.subskills],
        archetype: r.archetype,
        difficultyElo: r.difficultyElo,
        parMinutes: r.parMinutes,
        tags: [...r.tags],
        notes: r.notes,
        createdAt: r.createdAt,
      }));
    },

    async listCards(userId: string, tx?: DrizzleDb): Promise<UserContentCardRecord[]> {
      const rows = await executor(tx)
        .select()
        .from(userContentCards)
        .where(eq(userContentCards.userId, userId))
        .orderBy(asc(userContentCards.cardId));
      return rows.map((r) => ({
        cardId: r.cardId,
        subskillId: r.subskillId,
        prompt: r.prompt,
        answer: r.answer,
        createdAt: r.createdAt,
      }));
    },

    async importBundle(
      userId: string,
      bundle: ValidatedContentBundle,
      nowMs: number,
      tx?: DrizzleDb,
    ): Promise<void> {
      const exec = executor(tx);
      const BATCH_SIZE = 500;
      if (bundle.nodes.length > 0) {
        const nodeRows = bundle.nodes.map((n) => ({
          userId,
          nodeId: n.id,
          name: n.name,
          domain: n.domain,
          category: n.category,
          prerequisites: n.prerequisites,
          aliases: n.aliases,
          createdAt: nowMs,
        }));
        for (let i = 0; i < nodeRows.length; i += BATCH_SIZE) {
          await exec
            .insert(userContentNodes)
            .values(nodeRows.slice(i, i + BATCH_SIZE))
            .onConflictDoNothing();
        }
      }
      if (bundle.edges.length > 0) {
        const edgeRows = bundle.edges.map((e) => ({
          userId,
          fromPrereqId: e.from_prereq_id,
          toNodeId: e.to_node_id,
          createdAt: nowMs,
        }));
        for (let i = 0; i < edgeRows.length; i += BATCH_SIZE) {
          await exec
            .insert(userContentEdges)
            .values(edgeRows.slice(i, i + BATCH_SIZE))
            .onConflictDoNothing();
        }
      }
      if (bundle.items.length > 0) {
        const itemRows = bundle.items.map((it) => ({
          userId,
          itemId: it.id,
          domain: it.domain,
          title: it.title,
          url: it.url ?? null,
          subskills: it.subskills,
          archetype: it.archetype,
          difficultyElo: it.difficulty_elo,
          parMinutes: it.par_minutes,
          tags: it.tags,
          notes: it.notes ?? null,
          createdAt: nowMs,
        }));
        for (let i = 0; i < itemRows.length; i += BATCH_SIZE) {
          await exec
            .insert(userContentItems)
            .values(itemRows.slice(i, i + BATCH_SIZE))
            .onConflictDoNothing();
        }
      }
      if (bundle.cards.length > 0) {
        const cardRows = bundle.cards.map((c) => ({
          userId,
          cardId: c.id,
          subskillId: c.subskill_id,
          prompt: c.prompt,
          answer: c.answer,
          createdAt: nowMs,
        }));
        for (let i = 0; i < cardRows.length; i += BATCH_SIZE) {
          await exec
            .insert(userContentCards)
            .values(cardRows.slice(i, i + BATCH_SIZE))
            .onConflictDoNothing();
        }
      }
      const claimed = await exec
        .update(bridgeRequests)
        .set({ status: "imported" })
        .where(
          and(
            eq(bridgeRequests.userId, userId),
            eq(bridgeRequests.promptId, bundle.prompt_id),
            eq(bridgeRequests.status, "open"),
          ),
        )
        .returning();
      if (claimed.length === 0) {
        throw new Error(
          `Bridge request "${bundle.prompt_id}" is no longer open or already imported.`,
        );
      }
    },

    async flagItem(
      userId: string,
      itemId: string,
      reason: string,
      nowMs: number,
      tx?: DrizzleDb,
    ): Promise<void> {
      await executor(tx)
        .insert(flaggedItems)
        .values({
          userId,
          itemId,
          reason,
          createdAt: nowMs,
        })
        .onConflictDoUpdate({
          target: [flaggedItems.userId, flaggedItems.itemId],
          set: { reason, createdAt: nowMs },
        });
    },

    async listFlaggedItems(userId: string, tx?: DrizzleDb): Promise<FlaggedItemRecord[]> {
      const rows = await executor(tx)
        .select()
        .from(flaggedItems)
        .where(eq(flaggedItems.userId, userId))
        .orderBy(asc(flaggedItems.itemId));
      return rows.map((r) => ({
        itemId: r.itemId,
        reason: r.reason,
        createdAt: r.createdAt,
      }));
    },
  };

  const timer: TimerRepository = {
    async getSession(
      userId: string,
      sessionId: string,
      tx?: DrizzleDb,
    ): Promise<TimerSessionRecord | null> {
      const rows = await executor(tx)
        .select()
        .from(timerSessions)
        .where(and(eq(timerSessions.userId, userId), eq(timerSessions.id, sessionId)))
        .limit(1);
      return rows[0] ? mapTimerRow(rows[0]) : null;
    },

    async listActiveSessions(userId: string, tx?: DrizzleDb): Promise<TimerSessionRecord[]> {
      const rows = await executor(tx)
        .select()
        .from(timerSessions)
        .where(and(eq(timerSessions.userId, userId), isNull(timerSessions.completedAt)))
        .orderBy(desc(timerSessions.lastActivityAt));
      return rows.map(mapTimerRow);
    },

    async listSessionsByItem(
      userId: string,
      itemId: string,
      tx?: DrizzleDb,
    ): Promise<TimerSessionRecord[]> {
      const rows = await executor(tx)
        .select()
        .from(timerSessions)
        .where(and(eq(timerSessions.userId, userId), eq(timerSessions.itemId, itemId)))
        .orderBy(desc(timerSessions.lastActivityAt));
      return rows.map(mapTimerRow);
    },

    async upsertSession(
      userId: string,
      session: TimerSessionRecord,
      tx?: DrizzleDb,
    ): Promise<void> {
      const exec = executor(tx);
      const existingOwner = await exec
        .select({ userId: timerSessions.userId })
        .from(timerSessions)
        .where(eq(timerSessions.id, session.id))
        .limit(1);
      if (existingOwner[0] && existingOwner[0].userId !== userId) {
        throw new Error("Timer session ID belongs to another user.");
      }

      await exec
        .insert(timerSessions)
        .values({
          id: session.id,
          userId,
          itemId: session.itemId,
          currentPhase: session.currentPhase,
          phaseStartedAt: session.phaseStartedAt,
          pausedAt: session.pausedAt,
          accumulatedThinkMs: session.accumulatedThinkMs,
          accumulatedCodeMs: session.accumulatedCodeMs,
          accumulatedDebugMs: session.accumulatedDebugMs,
          lastActivityAt: session.lastActivityAt,
          idleGapCount: session.idleGapCount,
          completedAt: session.completedAt,
        })
        .onConflictDoUpdate({
          target: timerSessions.id,
          set: {
            currentPhase: session.currentPhase,
            phaseStartedAt: session.phaseStartedAt,
            pausedAt: session.pausedAt,
            accumulatedThinkMs: session.accumulatedThinkMs,
            accumulatedCodeMs: session.accumulatedCodeMs,
            accumulatedDebugMs: session.accumulatedDebugMs,
            lastActivityAt: session.lastActivityAt,
            idleGapCount: session.idleGapCount,
            completedAt: session.completedAt,
          },
          where: eq(timerSessions.userId, userId),
        });
    },
  };

  const userData: UserDataRepository = {
    async getProfile(userId: string, tx?: DrizzleDb): Promise<UserProfileRecord | null> {
      const rows = await executor(tx).select().from(users).where(eq(users.id, userId)).limit(1);
      return rows[0] ? mapUserRow(rows[0]) : null;
    },

    async updateSettings(
      userId: string,
      patch: UserSettingsPatch,
      nowMs: number,
      tx?: DrizzleDb,
    ): Promise<UserProfileRecord | null> {
      const setObj: Partial<typeof users.$inferInsert> = { updatedAt: nowMs };
      if (patch.target_language !== undefined) setObj.targetLanguage = patch.target_language;
      if (patch.track_id !== undefined) setObj.trackId = patch.track_id;
      if (patch.loop_profile_id !== undefined) setObj.loopProfileId = patch.loop_profile_id;
      if (patch.sprint_days !== undefined) setObj.sprintDays = patch.sprint_days;
      if (patch.sprint_daily_minutes !== undefined) {
        setObj.sprintDailyMinutes = patch.sprint_daily_minutes;
      }
      if (patch.maintenance_daily_minutes !== undefined) {
        setObj.maintenanceDailyMinutes = patch.maintenance_daily_minutes;
      }
      if (patch.timezone !== undefined) setObj.timezone = patch.timezone;
      if (patch.rollover_hour !== undefined) setObj.rolloverHour = patch.rollover_hour;
      if (patch.leetcode_username !== undefined) setObj.leetcodeUsername = patch.leetcode_username;
      if (patch.onboarding_completed !== undefined) {
        setObj.onboardingCompleted = patch.onboarding_completed;
      }

      const rows = await executor(tx)
        .update(users)
        .set(setObj)
        .where(eq(users.id, userId))
        .returning();
      return rows[0] ? mapUserRow(rows[0]) : null;
    },

    async exportAllUserData(
      userId: string,
      nowMs: number,
      tx?: DrizzleDb,
    ): Promise<ExportedUserData | null> {
      const exec = executor(tx);
      const profile = await userData.getProfile(userId, exec);
      if (!profile) return null;

      const [
        eventsList,
        skillsList,
        cardsList,
        plansList,
        snap,
        decisionsList,
        bridgeList,
        nodesList,
        edgesList,
        itemsList,
        uCardsList,
        flaggedList,
        timerRows,
      ] = await Promise.all([
        telemetry.listEvents(userId, exec),
        skills.getAllSkills(userId, exec),
        items.getAllCards(userId, exec),
        plans.listPlanDays(userId, exec),
        snapshot.getSnapshot(userId, exec),
        decisions.listDecisions(userId, 10_000, exec),
        bridge.listRequests(userId, exec),
        userContent.listNodes(userId, exec),
        userContent.listEdges(userId, exec),
        userContent.listItems(userId, exec),
        userContent.listCards(userId, exec),
        userContent.listFlaggedItems(userId, exec),
        exec
          .select()
          .from(timerSessions)
          .where(eq(timerSessions.userId, userId))
          .orderBy(asc(timerSessions.id)),
      ]);

      return {
        exported_at: nowMs,
        profile,
        telemetry_events: eventsList,
        skills: skillsList,
        item_cards: cardsList,
        plan_days: plansList,
        snapshot: snap,
        decisions: decisionsList,
        bridge_requests: bridgeList,
        user_content: {
          nodes: nodesList,
          edges: edgesList,
          items: itemsList,
          cards: uCardsList,
          flagged_items: flaggedList,
        },
        timer_sessions: timerRows.map(mapTimerRow),
      };
    },

    async deleteAccount(userId: string, tx?: DrizzleDb): Promise<boolean> {
      const deleted = await executor(tx).delete(users).where(eq(users.id, userId)).returning();
      return deleted.length > 0;
    },
  };

  return {
    telemetry,
    skills,
    items,
    plans,
    snapshot,
    decisions,
    bridge,
    userContent,
    timer,
    userData,
  };
}
