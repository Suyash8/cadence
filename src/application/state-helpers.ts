import {
  BKT_CONSTANTS,
  ELO_CONSTANTS,
  ENGINE_VERSION,
  SIGMA_CONSTANTS,
  createInitialEngineState,
  type AttemptEvent,
  type BridgeRequest,
  type Clock,
  type EngineConfig,
  type EngineDecision,
  type EngineState,
  type FsrsCardState,
  type PlanDay,
  type PlanHint,
  type SkillDag,
  type SubSkillState,
} from "@/domain/engine";
import type {
  ProfileSnapshotRecord,
  TelemetryEventRecord,
  TxRepositories,
  UserProfileRecord,
} from "./ports/repositories";

/** Event types the engine state is rebuilt from. */
const RECONSTRUCTION_EVENT_TYPES = ["attempt", "leetcode_sync_ac"] as const;

function createDefaultSkill(id: string): SubSkillState {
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

export function extractEngineConfig(profile: UserProfileRecord): EngineConfig {
  return {
    track_id: profile.track_id,
    sprint_days: profile.sprint_days,
    sprint_daily_minutes: profile.sprint_daily_minutes,
    maintenance_daily_minutes: profile.maintenance_daily_minutes,
    timezone: profile.timezone,
    rollover_hour: profile.rollover_hour,
    target_language: profile.target_language,
  };
}

/**
 * Reconstructs EngineState from stored DB projections and telemetry event log.
 */
export function reconstructEngineStateFromRepos(input: {
  profile: UserProfileRecord;
  skills: readonly SubSkillState[];
  cards: readonly FsrsCardState[];
  plans: readonly PlanDay[];
  snapshot: ProfileSnapshotRecord | null;
  decisions: readonly EngineDecision[];
  bridgeRequests: readonly BridgeRequest[];
  events: readonly TelemetryEventRecord[];
  dag: SkillDag;
}): EngineState {
  const config = extractEngineConfig(input.profile);
  const base = createInitialEngineState(input.dag, config, {
    nowMs: () => input.profile.created_at,
  });

  const skillsMap: Record<string, SubSkillState> = { ...base.skills };
  for (const sk of input.skills) {
    skillsMap[sk.id] = {
      ...sk,
      distinct_archetypes: [...sk.distinct_archetypes],
      seen_archetypes: [...sk.seen_archetypes],
    };
  }
  for (const node of input.dag.nodes) {
    if (!skillsMap[node.id]) {
      skillsMap[node.id] = createDefaultSkill(node.id);
    }
  }

  const cardsMap: Record<string, FsrsCardState> = {};
  for (const c of input.cards) {
    cardsMap[c.item_id] = { ...c, subskills: [...c.subskills] };
  }

  const plansMap: Record<string, PlanDay> = {};
  for (const p of input.plans) {
    plansMap[p.local_date] = {
      ...p,
      blocks: { ...p.blocks },
      items: p.items.map((item, idx) => ({
        ...item,
        position: typeof item.position === "number" ? item.position : idx,
        subskills: [...item.subskills],
      })),
    };
  }

  const attempts: AttemptEvent[] = [];
  const seenItemIds: string[] = [];
  const seenSet = new Set<string>();

  // Seed seenItemIds from materialized FSRS cards so bounded event tail never forgets older seen items
  for (const c of input.cards) {
    if (!seenSet.has(c.item_id)) {
      seenSet.add(c.item_id);
      seenItemIds.push(c.item_id);
    }
  }

  for (const ev of input.events) {
    if (ev.eventType === "attempt" || ev.eventType === "leetcode_sync_ac") {
      const payload = ev.payloadJson as { attempt?: AttemptEvent };
      if (payload.attempt) {
        attempts.push(payload.attempt);
        if (!seenSet.has(payload.attempt.item_id)) {
          seenSet.add(payload.attempt.item_id);
          seenItemIds.push(payload.attempt.item_id);
        }
      }
    }
  }

  const snap = input.snapshot;
  return {
    state_version: snap?.stateVersion ?? base.state_version,
    engine_version: snap?.engineVersion ?? ENGINE_VERSION,
    created_at: input.profile.created_at,
    config,
    skills: skillsMap,
    cards: cardsMap,
    attempts,
    seen_item_ids: seenItemIds,
    probe_queue: snap ? snap.probeQueue.map((p) => ({ ...p, item_ids: [...p.item_ids] })) : [],
    pair_probe_timestamps: snap ? { ...snap.pairProbeTimestamps } : {},
    subskill_probe_timestamps: snap ? { ...snap.subskillProbeTimestamps } : {},
    daily_probe_counts: snap ? { ...snap.dailyProbeCounts } : {},
    plan_days: plansMap,
    carry_over_items: snap
      ? snap.carryOver.map((item, idx) => ({
          ...item,
          position: typeof item.position === "number" ? item.position : idx,
          subskills: [...item.subskills],
        }))
      : [],
    consecutive_slips: snap?.consecutiveSlips ?? 0,
    throttle_percent: snap?.throttlePercent ?? 0,
    sprint_day_counter: snap?.sprintDayCounter ?? 0,
    last_active_local_date: snap?.lastActiveLocalDate ?? null,
    plan_hints: snap ? snap.planHints.map((h) => ({ ...h })) : [],
    bridge_requests: input.bridgeRequests.map((b) => ({ ...b })),
    decisions: [...input.decisions],
  };
}

/**
 * Plan days read on each request. The planner looks at today and tomorrow and the bridge at what is
 * scheduled, so older days only add load. Replay reads the whole history through its own path.
 */
const PLAN_DAY_WINDOW = 400;

/**
 * Loads full EngineState for userId within the active transaction.
 */
export async function loadUserEngineStateTx(
  userId: string,
  repos: TxRepositories,
  dag: SkillDag,
  options: {
    includeDecisions?: boolean;
    includeEvents?: boolean;
    /**
     * Load the attempt events even when the generic event tail is skipped. The recent-failures
     * list on the Today surface is derived from them, so a read that omits them reports no
     * failures at all however many misses the learner just logged.
     */
    includeAttemptEvents?: boolean;
  } = {},
): Promise<{ profile: UserProfileRecord; state: EngineState }> {
  const includeDecisions = options.includeDecisions ?? true;
  const includeEvents = options.includeEvents ?? true;
  const includeAttemptEvents = options.includeAttemptEvents ?? includeEvents;
  const profile = await repos.userData.getProfile(userId);
  if (!profile) {
    throw new Error(`User "${userId}" not found.`);
  }
  const [skills, cards, plans, snapshot, decisions, bridgeRequests, events] = await Promise.all([
    repos.skills.getAllSkills(userId),
    repos.items.getAllCards(userId),
    repos.plans.listPlanDays(userId, PLAN_DAY_WINDOW),
    repos.snapshot.getSnapshot(userId),
    includeDecisions ? repos.decisions.listDecisions(userId, 200) : Promise.resolve([]),
    repos.bridge.listRequests(userId),
    // Reconstructing attempts and seen items needs attempt events only. Reading the generic tail
    // pulled plan_build payloads that embed the whole item catalog (~165 KB each).
    includeEvents || includeAttemptEvents
      ? repos.telemetry.listRecentEventsOfTypes(userId, RECONSTRUCTION_EVENT_TYPES, 200)
      : Promise.resolve([]),
  ]);

  const state = reconstructEngineStateFromRepos({
    profile,
    skills,
    cards,
    plans,
    snapshot,
    decisions,
    bridgeRequests,
    events,
    dag,
  });

  return { profile, state };
}

/**
 * Persists delta changes from prevState -> nextState to repository projections inside one transaction.
 */
export async function persistEngineStateToRepos(
  userId: string,
  repos: TxRepositories,
  prevState: EngineState,
  nextState: EngineState,
  newDecisions: readonly EngineDecision[],
  nowMs: number,
): Promise<void> {
  const changedSkills: SubSkillState[] = [];
  for (const [id, sk] of Object.entries(nextState.skills)) {
    const prev = prevState.skills[id];
    if (!prev || JSON.stringify(prev) !== JSON.stringify(sk)) {
      changedSkills.push(sk);
    }
  }
  if (changedSkills.length > 0) {
    await repos.skills.upsertSkills(userId, changedSkills);
  }

  const changedCards: FsrsCardState[] = [];
  for (const [id, card] of Object.entries(nextState.cards)) {
    const prev = prevState.cards[id];
    if (!prev || JSON.stringify(prev) !== JSON.stringify(card)) {
      changedCards.push(card);
    }
  }
  if (changedCards.length > 0) {
    await repos.items.upsertCards(userId, changedCards);
  }

  for (const [dateKey, plan] of Object.entries(nextState.plan_days)) {
    const prev = prevState.plan_days[dateKey];
    if (!prev || JSON.stringify(prev) !== JSON.stringify(plan)) {
      await repos.plans.upsertPlanDay(userId, plan);
    }
  }

  const snapshot: ProfileSnapshotRecord = {
    userId,
    stateVersion: nextState.state_version,
    engineVersion: nextState.engine_version,
    consecutiveSlips: nextState.consecutive_slips,
    throttlePercent: nextState.throttle_percent,
    sprintDayCounter: nextState.sprint_day_counter,
    lastActiveLocalDate: nextState.last_active_local_date,
    carryOver: nextState.carry_over_items,
    probeQueue: nextState.probe_queue,
    pairProbeTimestamps: nextState.pair_probe_timestamps,
    subskillProbeTimestamps: nextState.subskill_probe_timestamps,
    dailyProbeCounts: nextState.daily_probe_counts,
    planHints: nextState.plan_hints,
    updatedAt: nowMs,
  };
  await repos.snapshot.upsertSnapshot(userId, snapshot);

  const prevBridgeMap = new Map(prevState.bridge_requests.map((r) => [r.prompt_id, r]));
  for (const req of nextState.bridge_requests) {
    const prev = prevBridgeMap.get(req.prompt_id);
    if (!prev || JSON.stringify(prev) !== JSON.stringify(req)) {
      await repos.bridge.upsertRequest(userId, req);
    }
  }

  if (newDecisions.length > 0) {
    await repos.decisions.appendDecisions(userId, newDecisions);
  }
}

/**
 * Pure projection helper: marks completed items on plan_days[localDate], removes matching carry-over,
 * and resolves matching probe queue items when isProbeAttempt is true.
 */
export function markPlanItemCompleted(
  state: EngineState,
  itemId: string,
  localDate: string,
  isProbeAttempt: boolean,
  attemptSubskills?: readonly string[],
): EngineState {
  const existingPlan = state.plan_days[localDate];
  let updatedPlan = existingPlan;
  let planChanged = false;

  if (existingPlan) {
    let anyMarked = false;
    const nextItems = existingPlan.items.map((item) => {
      if (item.item_id === itemId && !item.completed) {
        anyMarked = true;
        return { ...item, completed: true };
      }
      return item;
    });
    if (anyMarked) {
      const completedMinutes = nextItems
        .filter((i) => i.completed)
        .reduce((acc, i) => acc + i.expected_minutes, 0);
      updatedPlan = {
        ...existingPlan,
        items: nextItems,
        completed_minutes: completedMinutes,
      };
      planChanged = true;
    }
  }

  const nextCarryOver = state.carry_over_items.filter((c) => c.item_id !== itemId);
  const carryChanged = nextCarryOver.length !== state.carry_over_items.length;

  let probeChanged = false;
  const nextProbes = state.probe_queue.map((p) => {
    const matchesItem = p.item_ids.includes(itemId);
    const matchesSubskill =
      p.item_ids.length === 0 &&
      attemptSubskills !== undefined &&
      attemptSubskills.includes(p.target_subskill_id);
    if (!p.completed && isProbeAttempt && (matchesItem || matchesSubskill)) {
      probeChanged = true;
      return { ...p, completed: true };
    }
    return p;
  });

  if (!planChanged && !carryChanged && !probeChanged) {
    return state;
  }

  return {
    ...state,
    plan_days:
      planChanged && updatedPlan
        ? { ...state.plan_days, [localDate]: updatedPlan }
        : state.plan_days,
    carry_over_items: nextCarryOver,
    probe_queue: nextProbes,
  };
}

/**
 * Pure projection helper for Prompt-Bridge imports: initializes UNVERIFIED SubSkillState
 * for user-added DAG nodes and appends bounded PlanHints with an audit EngineDecision.
 */
export function applyBundleImportToState(
  state: EngineState,
  addedNodes: readonly string[],
  addedHints: readonly PlanHint[],
  triggerEventId: string,
  clock: Clock,
): { state: EngineState; decisions: EngineDecision[] } {
  const nowMs = clock.nowMs();
  const nextSkills = { ...state.skills };
  for (const nodeId of addedNodes) {
    if (!nextSkills[nodeId]) {
      nextSkills[nodeId] = createDefaultSkill(nodeId);
    }
  }

  const nextHints = [...state.plan_hints];
  const existingHintIds = new Set(nextHints.map((h) => h.id));
  for (const hint of addedHints) {
    if (!existingHintIds.has(hint.id)) {
      nextHints.push({ ...hint });
      existingHintIds.add(hint.id);
    }
  }

  const decision: EngineDecision = {
    timestamp: nowMs,
    trigger_event_id: triggerEventId,
    rule_name: "importContentBundle",
    inputs_json: {
      added_nodes: addedNodes,
      added_hints_count: addedHints.length,
    },
    action_taken: `imported ${addedNodes.length} node(s) and ${addedHints.length} plan hint(s)`,
    explanation:
      "Committed validated Prompt-Bridge bundle to per-user catalog with UNVERIFIED new nodes.",
    engine_version: ENGINE_VERSION,
  };

  return {
    state: {
      ...state,
      skills: nextSkills,
      plan_hints: nextHints,
      decisions: [...state.decisions, decision],
      state_version: state.state_version + 1,
    },
    decisions: [decision],
  };
}
