import {
  ENGINE_VERSION,
  MS_PER_DAY,
  applyAttempt,
  evaluateBridgeTriggers,
  getLocalDateKey,
  injectProbes,
  propagateFailure,
  type AttemptEvent,
  type BridgeRequest,
  type Clock,
  type EngineDecision,
  type EngineState,
  type EvidenceTier,
  type FailureTag,
  type VerificationState,
} from "@/domain/engine";
import type { ContentCatalogPort, IdGenerator } from "../ports/adapters";
import type { UnitOfWork, UserProfileRecord } from "../ports/repositories";
import {
  loadUserEngineStateTx,
  markPlanItemCompleted,
  persistEngineStateToRepos,
} from "../state-helpers";
import { getTotalActiveTimerMs } from "./start-timer-phase";

export interface LogAttemptInput {
  userId: string;
  clientEventId: string;
  itemId: string;
  subskills?: string[];
  archetype?: string;
  difficultyElo?: number;
  parMinutes?: number;
  tier: EvidenceTier;
  solved: boolean;
  hintsUsed: number;
  serverVerified?: boolean;
  elapsedMinutes?: number;
  selfGrade?: 1 | 2 | 3 | 4;
  timerSessionId?: string;
  timed: boolean;
  isMcq?: boolean;
  responseTimeMs?: number | null;
  medianResponseTimeMs?: number | null;
  confidence?: 1 | 2 | 3 | 4 | 5 | null;
  failureTags?: FailureTag[];
  patternCorrect?: boolean | null;
  tacticArm?: string | null;
  sessionId?: string | null;
  sessionElapsedMinutes?: number | null;
  isProbeAttempt?: boolean;
}

export interface AttemptSkillDelta {
  subskillId: string;
  eloBefore: number;
  eloAfter: number;
  masteryBefore: number;
  masteryAfter: number;
  stateBefore: VerificationState;
  stateAfter: VerificationState;
  newlyConfirmed: boolean;
}

export interface LogAttemptOutput {
  duplicate: boolean;
  attempt: AttemptEvent;
  decisions: EngineDecision[];
  openedBridgeRequests: BridgeRequest[];
  feedback?: {
    skillDeltas: AttemptSkillDelta[];
    nextReviewDays: number | null;
  };
  _projectionContext?: {
    profile: UserProfileRecord;
    nextState: EngineState;
  };
}

export class LogAttemptUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly catalog: ContentCatalogPort,
    private readonly clock: Clock,
    private readonly idGen: IdGenerator,
  ) {}

  async execute(input: LogAttemptInput): Promise<LogAttemptOutput> {
    const nowMs = this.clock.nowMs();

    return this.uow.withTransaction(
      async (repos) => {
        const existing = await repos.telemetry.getEventByClientId(
          input.userId,
          input.clientEventId,
        );
        if (existing) {
          const p = existing.payloadJson as { attempt?: AttemptEvent };
          return {
            duplicate: true,
            attempt: p.attempt ?? {
              event_id: input.clientEventId,
              item_id: input.itemId,
              subskills: input.subskills ?? [],
              archetype: input.archetype ?? "general",
              difficulty_elo: input.difficultyElo ?? 1400,
              par_minutes: input.parMinutes ?? 20,
              tier: input.tier,
              solved: input.solved,
              hints_used: input.hintsUsed,
              elapsed_minutes: input.elapsedMinutes ?? 15,
              timed: input.timed,
              is_mcq: input.isMcq ?? false,
              response_time_ms: input.responseTimeMs ?? null,
              median_response_time_ms: input.medianResponseTimeMs ?? null,
              confidence: input.confidence ?? null,
              failure_tags: input.failureTags ?? [],
              pattern_correct: input.patternCorrect ?? null,
              tactic_arm: input.tacticArm ?? null,
              session_id: input.sessionId ?? input.timerSessionId ?? null,
              session_elapsed_minutes: input.sessionElapsedMinutes ?? null,
              is_probe_attempt: input.isProbeAttempt ?? false,
              occurred_at: existing.occurredAt,
            },
            decisions: [],
            openedBridgeRequests: [],
          };
        }

        const [userNodes, userEdges, userItems, flaggedRows] = await Promise.all([
          repos.userContent.listNodes(input.userId),
          repos.userContent.listEdges(input.userId),
          repos.userContent.listItems(input.userId),
          repos.userContent.listFlaggedItems(input.userId),
        ]);
        const dag = this.catalog.buildEffectiveDag(userNodes, userEdges);
        const effectiveItems = this.catalog.buildEffectiveItems(
          userItems,
          flaggedRows.map((f) => f.itemId),
        );
        const itemMeta = effectiveItems.find((it) => it.id === input.itemId);

        const { profile, state } = await loadUserEngineStateTx(input.userId, repos, dag, {
          includeDecisions: false,
        });
        const localDate = getLocalDateKey(nowMs, profile.timezone, profile.rollover_hour);

        let elapsedMinutes = input.elapsedMinutes ?? itemMeta?.par_minutes ?? 15;
        if (input.timerSessionId) {
          const timerSess = await repos.timer.getSession(input.userId, input.timerSessionId);
          if (timerSess) {
            elapsedMinutes = Math.max(0.1, getTotalActiveTimerMs(timerSess) / 60_000);
          }
        }

        const subskills = itemMeta?.subskills ?? input.subskills ?? [];
        const archetype = itemMeta?.archetype ?? input.archetype ?? "general";
        const difficultyElo = itemMeta?.difficulty_elo ?? input.difficultyElo ?? 1400;
        const parMinutes = itemMeta?.par_minutes ?? input.parMinutes ?? 20;
        const isProbeAttempt = input.isProbeAttempt ?? false;
        // Only server-verified submissions (or legacy SQL drills in direct use-case calls)
        // may record T1 evidence; unverified manual logs are capped at T3 (§4.3).
        const isSqlDrill = this.catalog.sqlDrills.some((d) => d.id === input.itemId);
        const allowVerifiedT1 =
          input.serverVerified !== undefined ? input.serverVerified : isSqlDrill;
        const effectiveTier: EvidenceTier =
          input.tier === "T1" && !allowVerifiedT1 ? "T3" : input.tier;

        const attemptEvent: AttemptEvent = {
          event_id: input.clientEventId,
          item_id: input.itemId,
          subskills,
          archetype,
          difficulty_elo: difficultyElo,
          par_minutes: parMinutes,
          tier: effectiveTier,
          solved: input.solved,
          hints_used: input.hintsUsed,
          elapsed_minutes: elapsedMinutes,
          ...(input.selfGrade !== undefined ? { self_grade: input.selfGrade } : {}),
          timed: input.timed,
          is_mcq: input.isMcq ?? false,
          response_time_ms: input.responseTimeMs ?? null,
          median_response_time_ms: input.medianResponseTimeMs ?? null,
          confidence: input.confidence ?? null,
          failure_tags: input.failureTags ?? [],
          pattern_correct: input.patternCorrect ?? null,
          tactic_arm: input.tacticArm ?? null,
          session_id: input.sessionId ?? input.timerSessionId ?? null,
          session_elapsed_minutes: input.sessionElapsedMinutes ?? elapsedMinutes,
          is_probe_attempt: isProbeAttempt,
          occurred_at: nowMs,
        };

        const clockObj = { nowMs: () => nowMs };
        const attemptRes = applyAttempt(state, attemptEvent, { dag }, clockObj);
        let nextState = attemptRes.state;
        const newDecisions: EngineDecision[] = [...attemptRes.decisions];

        const propagateOnFail = !attemptEvent.solved;
        const injectProbesOnPass = attemptEvent.solved;

        if (propagateOnFail) {
          for (const s of attemptEvent.subskills) {
            const propRes = propagateFailure(
              nextState,
              dag,
              s,
              attemptEvent.difficulty_elo,
              attemptEvent.is_probe_attempt,
              attemptEvent.event_id,
              clockObj,
              state.skills[s]?.elo,
            );
            nextState = propRes.state;
            newDecisions.push(...propRes.decisions);
          }
        } else if (injectProbesOnPass) {
          for (const s of attemptEvent.subskills) {
            const probeRes = injectProbes(nextState, dag, s, attemptEvent.event_id, clockObj);
            nextState = probeRes.state;
            newDecisions.push(...probeRes.decisions);
          }
        }

        if (attemptEvent.solved) {
          nextState = markPlanItemCompleted(
            nextState,
            attemptEvent.item_id,
            localDate,
            attemptEvent.is_probe_attempt,
            attemptEvent.subskills,
          );
        }

        const todayPlan = nextState.plan_days[localDate];
        const scheduledSubskills = todayPlan
          ? todayPlan.items.flatMap((i) => i.subskills)
          : subskills;
        const gaps = evaluateBridgeTriggers(
          nextState,
          dag,
          {
            scheduledSubskillsNext7Days: scheduledSubskills,
            items: effectiveItems,
          },
          clockObj,
        );

        const openedBridgeRequests: BridgeRequest[] = [];
        for (const gap of gaps) {
          const req: BridgeRequest = {
            prompt_id: this.idGen.nextId(),
            trigger: gap.trigger,
            scope: gap.scope,
            status: "open",
            created_at: nowMs,
            expires_at: nowMs + 7 * MS_PER_DAY,
            dismissed_at: null,
          };
          openedBridgeRequests.push(req);
          nextState = {
            ...nextState,
            bridge_requests: [...nextState.bridge_requests, req],
          };
        }

        const appendRes = await repos.telemetry.appendEvent(input.userId, {
          id: this.idGen.nextId(),
          clientEventId: input.clientEventId,
          eventType: "attempt",
          payloadJson: {
            attempt: attemptEvent,
            propagate_on_fail: propagateOnFail,
            inject_probes_on_pass: injectProbesOnPass,
            local_date: attemptEvent.solved ? localDate : undefined,
          },
          engineVersion: ENGINE_VERSION,
          occurredAt: nowMs,
          recordedAt: nowMs,
        });

        if (appendRes.duplicate) {
          const p = appendRes.event.payloadJson as { attempt?: AttemptEvent };
          return {
            duplicate: true,
            attempt: p.attempt ?? attemptEvent,
            decisions: [],
            openedBridgeRequests: [],
          };
        }

        await persistEngineStateToRepos(input.userId, repos, state, nextState, newDecisions, nowMs);

        const skillDeltas: AttemptSkillDelta[] = attemptEvent.subskills
          .map((subId) => {
            const before = state.skills[subId];
            const after = nextState.skills[subId];
            if (!after) return null;
            const eloBefore = before?.elo ?? after.elo;
            const masteryBefore = before?.p_mastery ?? after.p_mastery;
            const stateBefore = before?.verification_state ?? after.verification_state;
            return {
              subskillId: subId,
              eloBefore: Math.round(eloBefore),
              eloAfter: Math.round(after.elo),
              masteryBefore,
              masteryAfter: after.p_mastery,
              stateBefore,
              stateAfter: after.verification_state,
              newlyConfirmed:
                stateBefore !== "CONFIRMED" && after.verification_state === "CONFIRMED",
            };
          })
          .filter((d): d is AttemptSkillDelta => d !== null);

        const card = nextState.cards[attemptEvent.item_id];
        const nextReviewDays =
          card && card.due_ms > nowMs
            ? Math.max(1, Math.round((card.due_ms - nowMs) / MS_PER_DAY))
            : card && card.scheduled_days > 0
              ? card.scheduled_days
              : null;

        return {
          duplicate: false,
          attempt: attemptEvent,
          decisions: newDecisions,
          openedBridgeRequests,
          feedback: {
            skillDeltas,
            nextReviewDays,
          },
          _projectionContext: {
            profile,
            nextState,
          },
        };
      },
      { lockUserId: input.userId },
    );
  }
}
