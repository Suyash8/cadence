import type {
  AttemptEvent,
  Clock,
  EngineConfig,
  EngineDecision,
  EngineParams,
  EngineState,
  FsrsCardState,
  SkillDag,
  SubSkillState,
  VerificationState,
} from "../types";
import { updateBkt } from "./bkt";
import {
  BKT_CONSTANTS,
  ELO_CONSTANTS,
  ENGINE_VERSION,
  FSRS_CONSTANTS,
  MS_PER_DAY,
  SIGMA_CONSTANTS,
  VERIFICATION_CONSTANTS,
} from "./constants";
import { updateElo, updateSigma } from "./elo";
import { computeOutcomeScore, getEffectiveEvidenceWeight, isCleanCountedSolve } from "./evidence";
import {
  attemptToFsrsRating,
  computeSkillRetrievability,
  createEmptyCard,
  reviewCard,
  selfGradeToFsrsRating,
} from "./fsrs";

export function createInitialSubSkillState(id: string): SubSkillState {
  return {
    id,
    elo: ELO_CONSTANTS.INIT,
    sigma: SIGMA_CONSTANTS.INIT,
    p_mastery: BKT_CONSTANTS.P_INIT,
    distinct_archetypes: [],
    seen_archetypes: [],
    counted_solves: 0,
    assisted_solves: 0,
    earliest_counted_solve_at: null,
    latest_counted_solve_at: null,
    last_evidence_at: null,
    consecutive_easy_fails: 0,
    verification_state: "UNVERIFIED",
    skill_retrievability: 1.0,
    remedial_flagged: false,
  };
}

export function createInitialEngineState(
  dag: SkillDag,
  config: EngineConfig,
  clock: Clock,
): EngineState {
  const skills: Record<string, SubSkillState> = {};
  for (const node of dag.nodes) {
    skills[node.id] = createInitialSubSkillState(node.id);
  }
  return {
    state_version: 0,
    engine_version: ENGINE_VERSION,
    created_at: clock.nowMs(),
    config: { ...config },
    skills,
    cards: {},
    attempts: [],
    seen_item_ids: [],
    probe_queue: [],
    pair_probe_timestamps: {},
    subskill_probe_timestamps: {},
    daily_probe_counts: {},
    plan_days: {},
    carry_over_items: [],
    consecutive_slips: 0,
    throttle_percent: 0,
    sprint_day_counter: 0,
    last_active_local_date: null,
    plan_hints: [],
    bridge_requests: [],
    decisions: [],
  };
}

export function meetsConfirmedCriteria(skill: SubSkillState): boolean {
  if (skill.counted_solves < VERIFICATION_CONSTANTS.MIN_COUNTED_SOLVES) {
    return false;
  }
  if (skill.distinct_archetypes.length < VERIFICATION_CONSTANTS.MIN_DISTINCT_ARCHETYPES) {
    return false;
  }
  if (skill.earliest_counted_solve_at === null || skill.latest_counted_solve_at === null) {
    return false;
  }
  if (
    skill.latest_counted_solve_at - skill.earliest_counted_solve_at <
    VERIFICATION_CONSTANTS.MIN_SPACING_MS
  ) {
    return false;
  }
  if (skill.sigma > VERIFICATION_CONSTANTS.MAX_SIGMA_CONFIRMED) {
    return false;
  }
  if (skill.p_mastery < VERIFICATION_CONSTANTS.MIN_P_MASTERY_CONFIRMED) {
    return false;
  }
  return true;
}

export function evaluateVerificationState(
  skill: SubSkillState,
  prevState: VerificationState,
  isCleanTimedReview: boolean,
): VerificationState {
  if (skill.last_evidence_at === null) {
    return "UNVERIFIED";
  }

  if (prevState === "DECAYING") {
    if (
      isCleanTimedReview &&
      skill.skill_retrievability >= VERIFICATION_CONSTANTS.RECOVERY_RETRIEVABILITY_THRESHOLD &&
      meetsConfirmedCriteria(skill)
    ) {
      return "CONFIRMED";
    }
    return "DECAYING";
  }

  if (prevState === "CONFIRMED") {
    if (
      skill.skill_retrievability < VERIFICATION_CONSTANTS.DECAY_RETRIEVABILITY_THRESHOLD ||
      skill.consecutive_easy_fails >= VERIFICATION_CONSTANTS.CONSECUTIVE_EASY_FAILS_LIMIT
    ) {
      return "DECAYING";
    }
    return "CONFIRMED";
  }

  return meetsConfirmedCriteria(skill) ? "CONFIRMED" : "PROVISIONAL";
}

function cloneSubSkill(skill: SubSkillState): SubSkillState {
  return {
    ...skill,
    distinct_archetypes: [...skill.distinct_archetypes],
    seen_archetypes: [...skill.seen_archetypes],
  };
}

export function cloneEngineState(state: EngineState): EngineState {
  const skills: Record<string, SubSkillState> = {};
  for (const [id, sk] of Object.entries(state.skills)) {
    skills[id] = cloneSubSkill(sk);
  }
  const cards: Record<string, FsrsCardState> = {};
  for (const [id, card] of Object.entries(state.cards)) {
    cards[id] = { ...card, subskills: [...card.subskills] };
  }
  return {
    ...state,
    config: { ...state.config },
    skills,
    cards,
    attempts: [...state.attempts],
    seen_item_ids: [...state.seen_item_ids],
    probe_queue: state.probe_queue.map((p) => ({ ...p, item_ids: [...p.item_ids] })),
    pair_probe_timestamps: { ...state.pair_probe_timestamps },
    subskill_probe_timestamps: { ...state.subskill_probe_timestamps },
    daily_probe_counts: { ...state.daily_probe_counts },
    plan_days: { ...state.plan_days },
    carry_over_items: state.carry_over_items.map((item) => ({
      ...item,
      subskills: [...item.subskills],
    })),
    plan_hints: state.plan_hints.map((h) => ({ ...h })),
    bridge_requests: state.bridge_requests.map((b) => ({ ...b })),
    decisions: [...state.decisions],
  };
}

/**
 * Single mutation entry point for attempt evidence (§4.1).
 * Only function allowed to write elo, sigma, p_mastery, distinct_archetypes, counters, and verification_state.
 */
export function applyAttempt(
  state: EngineState,
  event: AttemptEvent,
  params: EngineParams,
  clock: Clock,
): { state: EngineState; decisions: EngineDecision[] } {
  const nowMs = clock.nowMs();
  // Structural sharing: copy top-level maps/arrays without deep-cloning untouched skills/cards
  const next: EngineState = {
    ...state,
    skills: { ...state.skills },
    cards: { ...state.cards },
    seen_item_ids: [...state.seen_item_ids],
    attempts: [...state.attempts],
    decisions: [...state.decisions],
  };
  const newDecisions: EngineDecision[] = [];
  const requestRetention = params.request_retention ?? FSRS_CONSTANTS.REQUEST_RETENTION;

  // 1. Update FSRS card for this item
  const existingCard =
    next.cards[event.item_id] ?? createEmptyCard(event.item_id, event.subskills, nowMs);
  // The learner's grade drives spacing when they gave one; it never changes what counts as solved.
  const fsrsRating =
    event.solved && event.self_grade !== undefined
      ? selfGradeToFsrsRating(event.self_grade, event.hints_used)
      : attemptToFsrsRating(
          event.solved,
          event.hints_used,
          event.elapsed_minutes,
          event.par_minutes,
        );
  const updatedCard = reviewCard(existingCard, fsrsRating, event.occurred_at, requestRetention);
  next.cards[event.item_id] = updatedCard;

  // 2. Compute evidence weight and outcome score S
  const { weight, fastGuessPenalty } = getEffectiveEvidenceWeight(
    event.tier,
    event.is_mcq,
    event.response_time_ms,
    event.median_response_time_ms,
  );
  const scoreS = computeOutcomeScore(
    event.solved,
    event.hints_used,
    event.elapsed_minutes,
    event.par_minutes,
  );
  const counted = isCleanCountedSolve(event.tier, event.solved, event.hints_used);
  const isCleanTimedReview =
    event.solved &&
    event.hints_used === 0 &&
    event.timed &&
    (event.tier === "T1" || event.tier === "T2");

  // 3. Update each unique tagged subskill once
  const uniqueSubskills = Array.from(new Set(event.subskills));
  for (const subskillId of uniqueSubskills) {
    const existing = next.skills[subskillId];
    if (!existing) {
      continue;
    }
    const prevState = existing.verification_state;
    const preElo = existing.elo;
    const isNewArchetype = !existing.seen_archetypes.includes(event.archetype);

    const eloResult = updateElo(existing.elo, existing.sigma, event.difficulty_elo, scoreS, weight);
    const nextSigma = updateSigma(existing.sigma, isNewArchetype, weight);
    const bktResult = updateBkt(
      existing.p_mastery,
      event.solved,
      weight,
      event.hints_used,
      event.is_mcq,
    );

    const seenArchetypes = isNewArchetype
      ? [...existing.seen_archetypes, event.archetype]
      : existing.seen_archetypes;

    let distinctArchetypes = existing.distinct_archetypes;
    let countedSolves = existing.counted_solves;
    let assistedSolves = existing.assisted_solves;
    let earliestCounted = existing.earliest_counted_solve_at;
    let latestCounted = existing.latest_counted_solve_at;

    if (counted) {
      countedSolves += 1;
      if (!distinctArchetypes.includes(event.archetype)) {
        distinctArchetypes = [...distinctArchetypes, event.archetype];
      }
      if (earliestCounted === null || event.occurred_at < earliestCounted) {
        earliestCounted = event.occurred_at;
      }
      if (latestCounted === null || event.occurred_at > latestCounted) {
        latestCounted = event.occurred_at;
      }
    } else if (event.solved) {
      assistedSolves += 1;
    }

    let consecutiveEasyFails = existing.consecutive_easy_fails;
    if (!event.solved && event.difficulty_elo <= preElo - VERIFICATION_CONSTANTS.EASY_FAIL_MARGIN) {
      consecutiveEasyFails += 1;
    } else if (event.solved) {
      consecutiveEasyFails = 0;
    }

    const skillRetrievability = computeSkillRetrievability(
      next.cards,
      subskillId,
      Math.max(nowMs, event.occurred_at),
    );

    const nextLastEvidenceAt =
      existing.last_evidence_at === null
        ? event.occurred_at
        : Math.max(existing.last_evidence_at, event.occurred_at);
    const updatedSkill: SubSkillState = {
      ...existing,
      elo: eloResult.nextElo,
      sigma: nextSigma,
      p_mastery: bktResult.nextMastery,
      distinct_archetypes: distinctArchetypes,
      seen_archetypes: seenArchetypes,
      counted_solves: countedSolves,
      assisted_solves: assistedSolves,
      earliest_counted_solve_at: earliestCounted,
      latest_counted_solve_at: latestCounted,
      last_evidence_at: nextLastEvidenceAt,
      last_idle_growth_at:
        existing.last_evidence_at === null || event.occurred_at >= existing.last_evidence_at
          ? null
          : (existing.last_idle_growth_at ?? null),
      consecutive_easy_fails: consecutiveEasyFails,
      skill_retrievability: skillRetrievability,
      verification_state: prevState,
      remedial_flagged: event.solved ? false : existing.remedial_flagged,
    };
    updatedSkill.verification_state = evaluateVerificationState(
      updatedSkill,
      prevState,
      isCleanTimedReview,
    );
    next.skills[subskillId] = updatedSkill;

    newDecisions.push({
      timestamp: nowMs,
      trigger_event_id: event.event_id,
      rule_name: "applyAttempt",
      inputs_json: {
        subskill_id: subskillId,
        tier: event.tier,
        weight,
        fast_guess_penalty: fastGuessPenalty,
        score_s: scoreS,
        difficulty_elo: event.difficulty_elo,
        fsrs_rating: fsrsRating,
      },
      action_taken: `elo ${preElo.toFixed(1)}->${updatedSkill.elo.toFixed(1)}, sigma ${existing.sigma.toFixed(1)}->${updatedSkill.sigma.toFixed(1)}, p ${existing.p_mastery.toFixed(3)}->${updatedSkill.p_mastery.toFixed(3)}, state ${prevState}->${updatedSkill.verification_state}`,
      explanation: `Applied ${event.tier} attempt (${event.solved ? "solved" : "failed"}, hints=${event.hints_used}) on ${event.item_id}.`,
      engine_version: ENGINE_VERSION,
    });
  }

  if (!next.seen_item_ids.includes(event.item_id)) {
    next.seen_item_ids.push(event.item_id);
  }
  next.attempts.push(event);
  next.decisions.push(...newDecisions);
  next.state_version += 1;

  return { state: next, decisions: newDecisions };
}

/**
 * Allowed pure writer (§4.1): increases sigma by +2/day beyond 7 idle days, capped at 300.
 */
export function applyIdleGrowth(
  state: EngineState,
  clock: Clock,
): { state: EngineState; decisions: EngineDecision[] } {
  const nowMs = clock.nowMs();
  const next = cloneEngineState(state);
  const newDecisions: EngineDecision[] = [];

  for (const [id, skill] of Object.entries(next.skills)) {
    if (skill.last_evidence_at === null) {
      continue;
    }
    const graceEndsAt = skill.last_evidence_at + SIGMA_CONSTANTS.IDLE_GRACE_DAYS * MS_PER_DAY;
    const anchorMs = Math.max(graceEndsAt, skill.last_idle_growth_at ?? graceEndsAt);
    const deltaWholeDays = Math.floor(Math.max(0, (nowMs - anchorMs) / MS_PER_DAY));
    if (deltaWholeDays <= 0) {
      continue;
    }
    const grownSigma = Math.min(
      SIGMA_CONSTANTS.MAX,
      skill.sigma + deltaWholeDays * SIGMA_CONSTANTS.IDLE_DAILY_GROWTH,
    );
    const nextIdleGrowthAt = anchorMs + deltaWholeDays * MS_PER_DAY;
    if (grownSigma > skill.sigma) {
      const prevSigma = skill.sigma;
      const totalIdleDays = Math.floor(Math.max(0, (nowMs - skill.last_evidence_at) / MS_PER_DAY));
      next.skills[id] = {
        ...skill,
        sigma: grownSigma,
        last_idle_growth_at: nextIdleGrowthAt,
      };
      newDecisions.push({
        timestamp: nowMs,
        trigger_event_id: `idle:${nowMs}`,
        rule_name: "applyIdleGrowth",
        inputs_json: {
          subskill_id: id,
          idle_days: totalIdleDays,
          applied_delta_days: deltaWholeDays,
          prev_sigma: prevSigma,
        },
        action_taken: `sigma ${prevSigma.toFixed(1)}->${grownSigma.toFixed(1)}`,
        explanation: `Applied idle uncertainty growth after ${totalIdleDays} idle days (+${deltaWholeDays}d incremental).`,
        engine_version: ENGINE_VERSION,
      });
    } else if (skill.last_idle_growth_at !== nextIdleGrowthAt) {
      next.skills[id] = {
        ...skill,
        last_idle_growth_at: nextIdleGrowthAt,
      };
    }
  }

  if (newDecisions.length > 0) {
    next.decisions.push(...newDecisions);
    next.state_version += 1;
  }

  return { state: next, decisions: newDecisions };
}

/**
 * Allowed pure writer (§4.1): recomputes FSRS skill retrievability and transitions CONFIRMED -> DECAYING when R < 0.85.
 */
export function applyDecay(
  state: EngineState,
  clock: Clock,
): { state: EngineState; decisions: EngineDecision[] } {
  const nowMs = clock.nowMs();
  const next = cloneEngineState(state);
  const newDecisions: EngineDecision[] = [];
  let changed = false;

  for (const [id, skill] of Object.entries(next.skills)) {
    const r = computeSkillRetrievability(next.cards, id, nowMs);
    const prevState = skill.verification_state;
    let nextState = prevState;
    if (prevState === "CONFIRMED" && r < VERIFICATION_CONSTANTS.DECAY_RETRIEVABILITY_THRESHOLD) {
      nextState = "DECAYING";
    }
    if (r !== skill.skill_retrievability || nextState !== prevState) {
      changed = true;
      next.skills[id] = {
        ...skill,
        skill_retrievability: r,
        verification_state: nextState,
      };
      if (nextState !== prevState) {
        newDecisions.push({
          timestamp: nowMs,
          trigger_event_id: `decay:${nowMs}`,
          rule_name: "applyDecay",
          inputs_json: {
            subskill_id: id,
            retrievability: r,
            threshold: VERIFICATION_CONSTANTS.DECAY_RETRIEVABILITY_THRESHOLD,
          },
          action_taken: `state ${prevState}->${nextState}`,
          explanation: `Skill retrievability ${r.toFixed(3)} dropped below ${VERIFICATION_CONSTANTS.DECAY_RETRIEVABILITY_THRESHOLD}.`,
          engine_version: ENGINE_VERSION,
        });
      }
    }
  }

  if (changed) {
    next.decisions.push(...newDecisions);
    next.state_version += 1;
  }

  return { state: next, decisions: newDecisions };
}

/**
 * Replays ordered AttemptEvents deterministically from an initial EngineState.
 */
export function replayEvents(
  initialState: EngineState,
  events: readonly AttemptEvent[],
  params: EngineParams,
): EngineState {
  let current = cloneEngineState(initialState);
  for (const event of events) {
    const res = applyAttempt(current, event, params, { nowMs: () => event.occurred_at });
    current = res.state;
  }
  return current;
}
