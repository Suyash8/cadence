import { forReplay } from "../replay-payload";
import { optionOrder } from "@/domain/engine/option-order";
import {
  ENGINE_VERSION,
  IRT_CONSTANTS,
  MS_PER_DAY,
  applyAttempt,
  applyDiagnosticDomainSeeds,
  bToDifficulty,
  buildDailyPlan,
  checkLevelBelowFloor,
  estimateThetaEap,
  evaluateBridgeTriggers,
  getLocalDateKey,
  selectNextIrtItem,
  shouldStopDomainDiagnostic,
  type AttemptEvent,
  type BridgeRequest,
  type Clock,
  type CodingProbeResult,
  type Domain,
  type EngineDecision,
  type IrtResponse,
  type PlanDay,
} from "@/domain/engine";
import type {
  CodeExecutionAdapter,
  CodeExecutionResult,
  CodingProbeRecord,
  ContentCatalogPort,
  DiagnosticMcqRecord,
  IdGenerator,
} from "../ports/adapters";
import type { TelemetryEventRecord, UnitOfWork } from "../ports/repositories";
import { loadUserEngineStateTx, persistEngineStateToRepos } from "../state-helpers";
import { getTotalActiveTimerMs } from "./start-timer-phase";

const DOMAINS: readonly Domain[] = ["dsa", "sql", "core_cs"];
const PROBE_GROUPS: ReadonlyArray<CodingProbeRecord["probe_group"]> = [
  "arrays_hashing",
  "sliding_window_binary_search",
  "recursion_graph_basics",
];

const DIAGNOSTIC_RETEST_COOLDOWN_MS = 14 * MS_PER_DAY;
const MCQ_CAP_MS = 90_000;
const CODING_PROBE_CAP_MINUTES = 12;

export type DiagnosticNextStepResult =
  | {
      stepType: "cooldown";
      cooldownRemainingMs: number;
      nextAllowedAtMs: number;
    }
  | {
      stepType: "mcq";
      item: Omit<DiagnosticMcqRecord, "correct_index" | "rationale">;
      domainProgress: Record<Domain, { answered: number; cap: number; se: number }>;
    }
  | {
      stepType: "coding_probe";
      probe: Omit<CodingProbeRecord, "reference_solution_python">;
      completedGroups: number;
      totalGroups: number;
      executionMode: "sandbox" | "manual";
    }
  | {
      stepType: "ready_to_synthesize";
      domainEstimates: Partial<Record<Domain, { theta: number; se: number; count: number }>>;
    };

export interface AnswerMcqInput {
  userId: string;
  itemId: string;
  selectedIndex: 0 | 1 | 2 | 3;
  responseTimeMs: number;
  clientEventId: string;
}

export interface AnswerMcqOutput {
  correct: boolean;
  correctIndex: 0 | 1 | 2 | 3;
  rationale: string;
  domain: Domain;
  theta: number;
  se: number;
  domainComplete: boolean;
  decisions: EngineDecision[];
}

export interface SubmitCodingProbeInput {
  userId: string;
  probeId: string;
  sourceCode: string;
  timerSessionId?: string;
  elapsedMinutes?: number;
  manualSolved?: boolean;
  clientEventId: string;
}

export interface SubmitCodingProbeOutput {
  probeId: string;
  solved: boolean;
  tier: "T1" | "T3";
  executionVerified: boolean;
  executionResult: CodeExecutionResult;
  decisions: EngineDecision[];
}

export interface CompleteDiagnosticInput {
  userId: string;
  skippedDomains?: readonly Domain[];
  skipCoding?: boolean;
  clientEventId: string;
  allowedSubskills?: ReadonlySet<string>;
}

export interface CompleteDiagnosticOutput {
  seededDomains: Domain[];
  skippedDomains: Domain[];
  levelBelowFloor: boolean;
  plan: PlanDay;
  decisions: EngineDecision[];
}

interface DiagnosticProgress {
  lastSeedAt: number | null;
  mcqByDomain: Record<Domain, IrtResponse[]>;
  seenMcqIds: string[];
  answeredProbeGroups: Set<string>;
  codingResults: CodingProbeResult[];
}

function extractDiagnosticProgress(
  events: readonly TelemetryEventRecord[],
  mcqMap: Map<string, DiagnosticMcqRecord>,
  probeMap: Map<string, CodingProbeRecord>,
): DiagnosticProgress {
  let lastSeedAt: number | null = null;
  let lastSeedSeq = -1;
  for (const ev of events) {
    if (ev.eventType === "diagnostic_seed" && ev.eventSeq > lastSeedSeq) {
      lastSeedSeq = ev.eventSeq;
      lastSeedAt = ev.occurredAt;
    }
  }

  const mcqByDomain: Record<Domain, IrtResponse[]> = {
    dsa: [],
    sql: [],
    core_cs: [],
  };
  const seenMcqIds: string[] = [];
  const answeredProbeGroups = new Set<string>();
  const codingResults: CodingProbeResult[] = [];

  for (const ev of events) {
    if (ev.eventType !== "attempt") continue;
    const p = ev.payloadJson as {
      attempt?: AttemptEvent;
      diagnostic_mcq?: boolean;
      diagnostic_probe?: boolean;
    };
    const att = p.attempt;
    if (!att) continue;
    if (p.diagnostic_mcq) {
      seenMcqIds.push(att.item_id);
      if (ev.eventSeq > lastSeedSeq) {
        const mcq = mcqMap.get(att.item_id);
        if (mcq) {
          mcqByDomain[mcq.domain].push({
            b: mcq.irt.b,
            a: mcq.irt.a,
            c: mcq.irt.c,
            correct: att.solved,
          });
        }
      }
    } else if (p.diagnostic_probe && ev.eventSeq > lastSeedSeq) {
      const probe = probeMap.get(att.item_id);
      if (probe) {
        answeredProbeGroups.add(probe.probe_group);
        codingResults.push({
          subskill_id: probe.subskills[0] ?? "ah.frequency_maps",
          difficulty_elo: probe.difficulty_elo,
          solved: att.solved,
        });
      }
    }
  }

  return { lastSeedAt, mcqByDomain, seenMcqIds, answeredProbeGroups, codingResults };
}

export class RunDiagnosticStepUseCase {
  private readonly mcqMap: Map<string, DiagnosticMcqRecord>;
  private readonly probeMap: Map<string, CodingProbeRecord>;

  constructor(
    private readonly uow: UnitOfWork,
    private readonly catalog: ContentCatalogPort,
    private readonly codeExecutor: CodeExecutionAdapter,
    private readonly clock: Clock,
    private readonly idGen: IdGenerator,
  ) {
    this.mcqMap = new Map(catalog.mcqDiagnostic.map((m) => [m.id, m]));
    this.probeMap = new Map(catalog.codingProbes.map((p) => [p.id, p]));
  }

  async getNextStep(
    userId: string,
    options: { skippedDomains?: readonly Domain[]; skipCoding?: boolean } = {},
  ): Promise<DiagnosticNextStepResult> {
    const nowMs = this.clock.nowMs();
    const skipped = new Set(options.skippedDomains ?? []);

    return this.uow.withTransaction(async (repos) => {
      const profile = await repos.userData.getProfile(userId);
      if (!profile) {
        throw new Error(`User "${userId}" not found.`);
      }
      const [events, flaggedRows] = await Promise.all([
        repos.telemetry.listRecentEvents(userId, 120),
        repos.userContent.listFlaggedItems(userId),
      ]);
      const flaggedIds = new Set(flaggedRows.map((f) => f.itemId));
      const progress = extractDiagnosticProgress(events, this.mcqMap, this.probeMap);

      if (
        profile.onboarding_completed &&
        progress.lastSeedAt !== null &&
        nowMs - progress.lastSeedAt < DIAGNOSTIC_RETEST_COOLDOWN_MS
      ) {
        return {
          stepType: "cooldown",
          cooldownRemainingMs: DIAGNOSTIC_RETEST_COOLDOWN_MS - (nowMs - progress.lastSeedAt),
          nextAllowedAtMs: progress.lastSeedAt + DIAGNOSTIC_RETEST_COOLDOWN_MS,
        };
      }

      const irtBank = this.catalog.mcqDiagnostic
        .filter((m) => !flaggedIds.has(m.id))
        .map((m) => ({
          id: m.id,
          domain: m.domain,
          subskill_id: m.subskill_id,
          b: m.irt.b,
          a: m.irt.a,
          c: m.irt.c,
        }));

      const unseenBank = irtBank.filter((m) => !progress.seenMcqIds.includes(m.id));
      const domainProgress: Record<Domain, { answered: number; cap: number; se: number }> = {
        dsa: { answered: 0, cap: IRT_CONSTANTS.CAPS.dsa, se: 1 },
        sql: { answered: 0, cap: IRT_CONSTANTS.CAPS.sql, se: 1 },
        core_cs: { answered: 0, cap: IRT_CONSTANTS.CAPS.core_cs, se: 1 },
      };

      for (const domain of DOMAINS) {
        const resps = progress.mcqByDomain[domain];
        const est = estimateThetaEap(resps);
        domainProgress[domain] = {
          answered: resps.length,
          cap: IRT_CONSTANTS.CAPS[domain],
          se: est.se,
        };
      }

      for (const domain of DOMAINS) {
        if (skipped.has(domain)) continue;
        const resps = progress.mcqByDomain[domain];
        const est = estimateThetaEap(resps);
        if (!shouldStopDomainDiagnostic(domain, resps.length, est.se)) {
          // §3.4: draw unseen items first, fall back to seen if needed
          const nextUnseen = selectNextIrtItem(domain, est.theta, unseenBank, []);
          const selected = nextUnseen ?? selectNextIrtItem(domain, est.theta, irtBank, []);
          if (selected) {
            const fullMcq = this.mcqMap.get(selected.id);
            if (fullMcq) {
              const { correct_index: _c, rationale: _r, ...publicItem } = fullMcq;
              void _c;
              void _r;
              const order = optionOrder(`${userId}:${fullMcq.id}`, publicItem.options.length);
              return {
                stepType: "mcq",
                item: {
                  ...publicItem,
                  options: order.map((i) => publicItem.options[i]!) as typeof publicItem.options,
                },
                domainProgress,
              };
            }
          }
        }
      }

      if (!options.skipCoding) {
        for (const group of PROBE_GROUPS) {
          if (progress.answeredProbeGroups.has(group)) continue;
          const probe =
            this.catalog.codingProbes.find(
              (p) => p.probe_group === group && !flaggedIds.has(p.id),
            ) ?? this.catalog.codingProbes.find((p) => p.probe_group === group);
          if (probe) {
            const { reference_solution_python: _ref, ...publicProbe } = probe;
            void _ref;
            return {
              stepType: "coding_probe",
              probe: publicProbe,
              completedGroups: progress.answeredProbeGroups.size,
              totalGroups: PROBE_GROUPS.length,
              executionMode: this.codeExecutor.mode,
            };
          }
        }
      }

      const domainEstimates: Partial<Record<Domain, { theta: number; se: number; count: number }>> =
        {};
      for (const domain of DOMAINS) {
        if (skipped.has(domain)) continue;
        const resps = progress.mcqByDomain[domain];
        if (resps.length > 0) {
          const est = estimateThetaEap(resps);
          domainEstimates[domain] = { theta: est.theta, se: est.se, count: resps.length };
        }
      }

      return {
        stepType: "ready_to_synthesize",
        domainEstimates,
      };
    });
  }

  async answerMcq(input: AnswerMcqInput): Promise<AnswerMcqOutput> {
    const mcq = this.mcqMap.get(input.itemId);
    if (!mcq) {
      throw new Error(`Unknown diagnostic MCQ "${input.itemId}".`);
    }

    const nowMs = this.clock.nowMs();
    const cappedRtMs = Math.min(Math.max(0, input.responseTimeMs), MCQ_CAP_MS);
    // The learner answers in the shuffled order they were shown.
    const order = optionOrder(`${input.userId}:${mcq.id}`, mcq.options.length);
    const solved = order[input.selectedIndex] === mcq.correct_index;
    const shownCorrectIndex = order.indexOf(mcq.correct_index) as 0 | 1 | 2 | 3;

    return this.uow.withTransaction(
      async (repos) => {
        const [userNodes, userEdges] = await Promise.all([
          repos.userContent.listNodes(input.userId),
          repos.userContent.listEdges(input.userId),
        ]);
        const dag = this.catalog.buildEffectiveDag(userNodes, userEdges);
        const { profile, state } = await loadUserEngineStateTx(input.userId, repos, dag);

        const existing = await repos.telemetry.getEventByClientId(
          input.userId,
          input.clientEventId,
        );
        const events = await repos.telemetry.listRecentEvents(input.userId, 120);
        const progress = extractDiagnosticProgress(events, this.mcqMap, this.probeMap);

        if (existing) {
          const est = estimateThetaEap(progress.mcqByDomain[mcq.domain]);
          return {
            correct: solved,
            correctIndex: shownCorrectIndex,
            rationale: mcq.rationale,
            domain: mcq.domain,
            theta: est.theta,
            se: est.se,
            domainComplete: shouldStopDomainDiagnostic(
              mcq.domain,
              progress.mcqByDomain[mcq.domain].length,
              est.se,
            ),
            decisions: [],
          };
        }

        if (
          profile.onboarding_completed &&
          progress.lastSeedAt !== null &&
          nowMs - progress.lastSeedAt < DIAGNOSTIC_RETEST_COOLDOWN_MS
        ) {
          const nextAllowedIso = new Date(
            progress.lastSeedAt + DIAGNOSTIC_RETEST_COOLDOWN_MS,
          ).toISOString();
          throw new Error(`Diagnostic retest cooldown is active until ${nextAllowedIso}.`);
        }

        const attemptEvent: AttemptEvent = {
          event_id: input.clientEventId,
          item_id: mcq.id,
          subskills: [mcq.subskill_id],
          archetype: "diagnostic_mcq",
          difficulty_elo: Math.round(bToDifficulty(mcq.irt.b)),
          par_minutes: 1.5,
          tier: "T3",
          solved,
          hints_used: 0,
          elapsed_minutes: Math.max(0.05, cappedRtMs / 60_000),
          timed: true,
          is_mcq: true,
          response_time_ms: cappedRtMs,
          median_response_time_ms: mcq.median_response_time_ms,
          confidence: null,
          failure_tags: solved ? [] : ["concept_gap"],
          pattern_correct: solved,
          tactic_arm: "diagnostic_mcq",
          session_id: null,
          session_elapsed_minutes: null,
          is_probe_attempt: true,
          occurred_at: nowMs,
        };

        const { state: nextState, decisions } = applyAttempt(
          state,
          attemptEvent,
          { dag },
          { nowMs: () => nowMs },
        );

        await repos.telemetry.appendEvent(input.userId, {
          id: this.idGen.nextId(),
          clientEventId: input.clientEventId,
          eventType: "attempt",
          payloadJson: {
            attempt: attemptEvent,
            diagnostic_mcq: true,
          },
          engineVersion: ENGINE_VERSION,
          occurredAt: nowMs,
          recordedAt: nowMs,
        });

        await persistEngineStateToRepos(input.userId, repos, state, nextState, decisions, nowMs);

        const updatedDomainResponses = [
          ...progress.mcqByDomain[mcq.domain],
          { b: mcq.irt.b, a: mcq.irt.a, c: mcq.irt.c, correct: solved },
        ];
        const est = estimateThetaEap(updatedDomainResponses);
        return {
          correct: solved,
          correctIndex: shownCorrectIndex,
          rationale: mcq.rationale,
          domain: mcq.domain,
          theta: est.theta,
          se: est.se,
          domainComplete: shouldStopDomainDiagnostic(
            mcq.domain,
            updatedDomainResponses.length,
            est.se,
          ),
          decisions,
        };
      },
      { lockUserId: input.userId },
    );
  }

  async submitCodingProbe(input: SubmitCodingProbeInput): Promise<SubmitCodingProbeOutput> {
    const probe = this.probeMap.get(input.probeId);
    if (!probe) {
      throw new Error(`Unknown coding probe "${input.probeId}".`);
    }

    const preCheck = await this.uow.withTransaction(async (repos) => {
      const [profile, existingEvent] = await Promise.all([
        repos.userData.getProfile(input.userId),
        repos.telemetry.getEventByClientId(input.userId, input.clientEventId),
      ]);
      return { profile, existingEvent };
    });
    if (!preCheck.profile) {
      throw new Error(`User "${input.userId}" not found.`);
    }
    if (preCheck.existingEvent) {
      const p = preCheck.existingEvent.payloadJson as {
        attempt?: AttemptEvent;
        execution_verified?: boolean;
      };
      return {
        probeId: probe.id,
        solved: p.attempt?.solved ?? false,
        tier: (p.attempt?.tier as "T1" | "T3") ?? "T3",
        executionVerified: p.execution_verified ?? false,
        executionResult: {
          mode: "manual",
          execution_verified: false,
          reason: "That answer was already recorded.",
        },
        decisions: [],
      };
    }
    const profile = preCheck.profile;

    // Run external code execution strictly OUTSIDE DB transactions (§5)
    const executionResult = await this.codeExecutor.execute({
      language: profile.target_language,
      source_code: input.sourceCode,
      test_cases: probe.test_cases,
    });

    const nowMs = this.clock.nowMs();
    const executionVerified = executionResult.execution_verified;
    const tier: "T1" | "T3" = executionVerified ? "T1" : "T3";
    const solved =
      executionResult.mode === "sandbox" ? executionResult.all_passed : Boolean(input.manualSolved);

    return this.uow.withTransaction(
      async (repos) => {
        const existing = await repos.telemetry.getEventByClientId(
          input.userId,
          input.clientEventId,
        );
        if (existing) {
          const p = existing.payloadJson as {
            attempt?: AttemptEvent;
            execution_verified?: boolean;
          };
          return {
            probeId: probe.id,
            solved: p.attempt?.solved ?? solved,
            tier: (p.attempt?.tier as "T1" | "T3") ?? tier,
            executionVerified: p.execution_verified ?? executionVerified,
            executionResult,
            decisions: [],
          };
        }

        const [userNodes, userEdges] = await Promise.all([
          repos.userContent.listNodes(input.userId),
          repos.userContent.listEdges(input.userId),
        ]);
        const dag = this.catalog.buildEffectiveDag(userNodes, userEdges);
        const { state } = await loadUserEngineStateTx(input.userId, repos, dag);

        let elapsedMinutes = Math.min(
          CODING_PROBE_CAP_MINUTES,
          Math.max(0.5, input.elapsedMinutes ?? probe.par_minutes),
        );
        if (input.timerSessionId) {
          const timerSess = await repos.timer.getSession(input.userId, input.timerSessionId);
          if (timerSess) {
            elapsedMinutes = Math.min(
              CODING_PROBE_CAP_MINUTES,
              Math.max(0.5, getTotalActiveTimerMs(timerSess) / 60_000),
            );
          }
        }

        const attemptEvent: AttemptEvent = {
          event_id: input.clientEventId,
          item_id: probe.id,
          subskills: [...probe.subskills],
          archetype: probe.archetype,
          difficulty_elo: probe.difficulty_elo,
          par_minutes: probe.par_minutes,
          tier,
          solved,
          hints_used: 0,
          elapsed_minutes: elapsedMinutes,
          timed: true,
          is_mcq: false,
          response_time_ms: null,
          median_response_time_ms: null,
          confidence: null,
          failure_tags: solved ? [] : ["implementation_bug"],
          pattern_correct: null,
          tactic_arm: `diagnostic_probe:${this.codeExecutor.mode}`,
          session_id: input.timerSessionId ?? null,
          session_elapsed_minutes: elapsedMinutes,
          is_probe_attempt: true,
          occurred_at: nowMs,
        };

        const { state: nextState, decisions } = applyAttempt(
          state,
          attemptEvent,
          { dag },
          { nowMs: () => nowMs },
        );

        await repos.telemetry.appendEvent(input.userId, {
          id: this.idGen.nextId(),
          clientEventId: input.clientEventId,
          eventType: "attempt",
          payloadJson: {
            attempt: attemptEvent,
            diagnostic_probe: true,
            execution_verified: executionVerified,
          },
          engineVersion: ENGINE_VERSION,
          occurredAt: nowMs,
          recordedAt: nowMs,
        });

        await persistEngineStateToRepos(input.userId, repos, state, nextState, decisions, nowMs);

        return {
          probeId: probe.id,
          solved,
          tier,
          executionVerified,
          executionResult,
          decisions,
        };
      },
      { lockUserId: input.userId },
    );
  }

  async completeDiagnostic(input: CompleteDiagnosticInput): Promise<CompleteDiagnosticOutput> {
    const nowMs = this.clock.nowMs();
    const skippedSet = new Set(input.skippedDomains ?? []);

    return this.uow.withTransaction(
      async (repos) => {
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

        const { profile, state } = await loadUserEngineStateTx(input.userId, repos, dag);
        const localDate = getLocalDateKey(nowMs, profile.timezone, profile.rollover_hour);
        const trackWeights = this.catalog.getTrackWeights(profile.track_id);

        const existingPlan = state.plan_days[localDate];
        const existingEvent = await repos.telemetry.getEventByClientId(
          input.userId,
          `${input.clientEventId}:plan`,
        );
        if (existingEvent && existingPlan) {
          return {
            seededDomains: [],
            skippedDomains: [...skippedSet],
            levelBelowFloor: false,
            plan: existingPlan,
            decisions: [],
          };
        }

        const events = await repos.telemetry.listRecentEvents(input.userId, 120);
        const progress = extractDiagnosticProgress(events, this.mcqMap, this.probeMap);

        if (
          profile.onboarding_completed &&
          progress.lastSeedAt !== null &&
          nowMs - progress.lastSeedAt < DIAGNOSTIC_RETEST_COOLDOWN_MS
        ) {
          const nextAllowedIso = new Date(
            progress.lastSeedAt + DIAGNOSTIC_RETEST_COOLDOWN_MS,
          ).toISOString();
          throw new Error(`Diagnostic retest cooldown is active until ${nextAllowedIso}.`);
        }

        const domainEstimates: Partial<Record<Domain, number>> = {};
        const seededDomains: Domain[] = [];
        const skippedDomains: Domain[] = [];

        let dsaTheta: number | null = null;
        let dsaSe: number | null = null;

        for (const domain of DOMAINS) {
          const resps = progress.mcqByDomain[domain];
          if (skippedSet.has(domain) || resps.length === 0) {
            skippedDomains.push(domain);
            continue;
          }
          const est = estimateThetaEap(resps);
          domainEstimates[domain] = est.theta;
          seededDomains.push(domain);
          if (domain === "dsa") {
            dsaTheta = est.theta;
            dsaSe = est.se;
          }
        }

        const allDecisions: EngineDecision[] = [];
        let nextState = state;

        if (Object.keys(domainEstimates).length > 0) {
          const seedRes = applyDiagnosticDomainSeeds(nextState, dag, domainEstimates, {
            nowMs: () => nowMs,
          });
          nextState = seedRes.state;
          allDecisions.push(...seedRes.decisions);

          await repos.telemetry.appendEvent(input.userId, {
            id: this.idGen.nextId(),
            clientEventId: `${input.clientEventId}:seed`,
            eventType: "diagnostic_seed",
            payloadJson: { domain_estimates: domainEstimates },
            engineVersion: ENGINE_VERSION,
            occurredAt: nowMs,
            recordedAt: nowMs,
          });
        }

        const codingResults = input.skipCoding ? [] : progress.codingResults;
        const levelBelowFloor = checkLevelBelowFloor(dsaTheta, dsaSe, codingResults);

        const planRes = buildDailyPlan(
          nextState,
          dag,
          effectiveItems,
          trackWeights,
          localDate,
          { nowMs: () => nowMs },
          input.allowedSubskills ? { allowed_subskills: input.allowedSubskills } : {},
        );
        nextState = planRes.state;
        allDecisions.push(...planRes.decisions);

        await repos.telemetry.appendEvent(input.userId, {
          id: this.idGen.nextId(),
          clientEventId: `${input.clientEventId}:plan`,
          eventType: "plan_build",
          payloadJson: {
            items: forReplay(effectiveItems),
            track_weights: trackWeights,
            local_date: localDate,
            is_recovery_day: false,
          },
          engineVersion: ENGINE_VERSION,
          occurredAt: nowMs,
          recordedAt: nowMs,
        });

        const scheduledSubskills = planRes.plan.items.flatMap((i) => i.subskills);
        const bridgeGaps = evaluateBridgeTriggers(
          nextState,
          dag,
          {
            scheduledSubskillsNext7Days: scheduledSubskills,
            items: effectiveItems,
            diagnosticSummary: {
              dsaTheta,
              dsaSe,
              codingProbes: codingResults,
            },
          },
          { nowMs: () => nowMs },
        );

        for (const gap of bridgeGaps) {
          const req: BridgeRequest = {
            prompt_id: this.idGen.nextId(),
            trigger: gap.trigger,
            scope: gap.scope,
            status: "open",
            created_at: nowMs,
            expires_at: nowMs + 7 * MS_PER_DAY,
            dismissed_at: null,
          };
          nextState = {
            ...nextState,
            bridge_requests: [...nextState.bridge_requests, req],
          };
        }

        await repos.userData.updateSettings(input.userId, { onboarding_completed: true }, nowMs);
        await persistEngineStateToRepos(input.userId, repos, state, nextState, allDecisions, nowMs);

        return {
          seededDomains,
          skippedDomains,
          levelBelowFloor,
          plan: planRes.plan,
          decisions: allDecisions,
        };
      },
      { lockUserId: input.userId },
    );
  }
}
