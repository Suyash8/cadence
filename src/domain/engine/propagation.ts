import type {
  Clock,
  EngineDecision,
  EngineState,
  ProbeQueueItem,
  SkillDag,
  SkillDagNode,
} from "../types";
import { ENGINE_VERSION, MS_PER_DAY, PROPAGATION_CONSTANTS, SIGMA_CONSTANTS } from "./constants";
import { cloneEngineState } from "./skill-model";
import { getLocalDateKey } from "./time";

function buildNodeLookup(dag: SkillDag): Map<string, SkillDagNode> {
  const map = new Map<string, SkillDagNode>();
  for (const node of dag.nodes) {
    map.set(node.id, node);
  }
  return map;
}

function canEnqueueProbeForSubskill(
  state: EngineState,
  targetSubskillId: string,
  localDate: string,
  nowMs: number,
): boolean {
  const dailyCount = state.daily_probe_counts[localDate] ?? 0;
  if (dailyCount >= PROPAGATION_CONSTANTS.MAX_PROBES_PER_DAY) {
    return false;
  }
  const lastProbeAt = state.subskill_probe_timestamps[targetSubskillId];
  if (
    lastProbeAt !== undefined &&
    nowMs - lastProbeAt < PROPAGATION_CONSTANTS.PROBE_SUBSKILL_COOLDOWN_DAYS * MS_PER_DAY
  ) {
    return false;
  }
  const alreadyQueued = state.probe_queue.some(
    (p) => !p.completed && p.target_subskill_id === targetSubskillId,
  );
  return !alreadyQueued;
}

function enqueueProbe(
  state: EngineState,
  targetSubskillId: string,
  triggeredBySubskillId: string | null,
  reason: ProbeQueueItem["reason"],
  localDate: string,
  nowMs: number,
): ProbeQueueItem {
  const probe: ProbeQueueItem = {
    id: `probe:${reason}:${targetSubskillId}:${localDate}:${state.probe_queue.length + 1}`,
    target_subskill_id: targetSubskillId,
    triggered_by_subskill_id: triggeredBySubskillId,
    reason,
    enqueued_at: nowMs,
    local_date: localDate,
    item_ids: [],
    completed: false,
  };
  state.probe_queue.push(probe);
  state.daily_probe_counts[localDate] = (state.daily_probe_counts[localDate] ?? 0) + 1;
  state.subskill_probe_timestamps[targetSubskillId] = nowMs;
  return probe;
}

/**
 * Asymmetric failure propagation (§4.7):
 * Fair failures (D <= elo + 150) raise sigma on direct (+25) and second-level (+12.5) prerequisites,
 * never lowering prerequisite p_mastery. Probe failures mark remedial work and stop at depth 1.
 */
export function propagateFailure(
  state: EngineState,
  dag: SkillDag,
  failedSubskillId: string,
  itemDifficulty: number,
  isProbeAttempt: boolean,
  triggerEventId: string,
  clock: Clock,
  preAttemptElo?: number,
): { state: EngineState; decisions: EngineDecision[] } {
  const nowMs = clock.nowMs();
  const next = cloneEngineState(state);
  const newDecisions: EngineDecision[] = [];

  const failedSkill = next.skills[failedSubskillId];
  const nodeMap = buildNodeLookup(dag);
  const failedNode = nodeMap.get(failedSubskillId);
  if (!failedSkill || !failedNode) {
    return { state: next, decisions: newDecisions };
  }

  // Depth-1 cap: probe failure schedules remedial work and never enqueues further probes
  if (isProbeAttempt) {
    next.skills[failedSubskillId] = {
      ...failedSkill,
      remedial_flagged: true,
    };
    newDecisions.push({
      timestamp: nowMs,
      trigger_event_id: triggerEventId,
      rule_name: "propagateFailure.probeRemedial",
      inputs_json: {
        subskill_id: failedSubskillId,
        is_probe_attempt: true,
      },
      action_taken: `flagged ${failedSubskillId} for remedial work (depth-1 cap)`,
      explanation: "Probe failure schedules remedial work and does not enqueue further probes.",
      engine_version: ENGINE_VERSION,
    });
    next.decisions.push(...newDecisions);
    next.state_version += 1;
    return { state: next, decisions: newDecisions };
  }

  // Only fair failures (D <= elo_N + 150) propagate uncertainty backward (use pre-attempt Elo if provided)
  const referenceElo = preAttemptElo ?? failedSkill.elo;
  if (itemDifficulty > referenceElo + PROPAGATION_CONSTANTS.FAIR_FAIL_MARGIN) {
    return { state: next, decisions: newDecisions };
  }

  const localDate = getLocalDateKey(nowMs, next.config.timezone, next.config.rollover_hour);
  const directPrereqs = failedNode.prerequisites;
  const directSet = new Set<string>(directPrereqs);
  const secondLevelSet = new Set<string>();

  for (const prereqId of directPrereqs) {
    const prereqSkill = next.skills[prereqId];
    if (!prereqSkill) continue;

    const prevSigma = prereqSkill.sigma;
    const nextSigma = Math.min(
      SIGMA_CONSTANTS.MAX,
      prevSigma + PROPAGATION_CONSTANTS.DIRECT_SIGMA_BUMP,
    );
    next.skills[prereqId] = {
      ...prereqSkill,
      sigma: nextSigma,
    };

    const isStale =
      prereqSkill.last_evidence_at === null ||
      nowMs - prereqSkill.last_evidence_at > PROPAGATION_CONSTANTS.STALE_EVIDENCE_DAYS * MS_PER_DAY;
    const needsProbe =
      prereqSkill.verification_state === "UNVERIFIED" ||
      prereqSkill.verification_state === "PROVISIONAL" ||
      isStale;

    let enqueued = false;
    if (needsProbe && canEnqueueProbeForSubskill(next, prereqId, localDate, nowMs)) {
      enqueueProbe(next, prereqId, failedSubskillId, "failure_propagation", localDate, nowMs);
      enqueued = true;
    }

    newDecisions.push({
      timestamp: nowMs,
      trigger_event_id: triggerEventId,
      rule_name: "propagateFailure.directPrereq",
      inputs_json: {
        failed_subskill: failedSubskillId,
        prereq_id: prereqId,
        item_difficulty: itemDifficulty,
        prev_sigma: prevSigma,
        next_sigma: nextSigma,
        enqueued_probe: enqueued,
      },
      action_taken: `sigma ${prevSigma.toFixed(1)}->${nextSigma.toFixed(1)}${enqueued ? ", queued VERIFY_PROBE" : ""}`,
      explanation: `Fair failure on ${failedSubskillId} raised uncertainty on prerequisite ${prereqId}.`,
      engine_version: ENGINE_VERSION,
    });

    const prereqNode = nodeMap.get(prereqId);
    if (prereqNode) {
      for (const grandPrereq of prereqNode.prerequisites) {
        if (grandPrereq !== failedSubskillId && !directSet.has(grandPrereq)) {
          secondLevelSet.add(grandPrereq);
        }
      }
    }
  }

  for (const secondId of secondLevelSet) {
    const secondSkill = next.skills[secondId];
    if (!secondSkill) continue;
    const prevSigma = secondSkill.sigma;
    const nextSigma = Math.min(
      SIGMA_CONSTANTS.MAX,
      prevSigma + PROPAGATION_CONSTANTS.SECOND_LEVEL_SIGMA_BUMP,
    );
    next.skills[secondId] = {
      ...secondSkill,
      sigma: nextSigma,
    };
    newDecisions.push({
      timestamp: nowMs,
      trigger_event_id: triggerEventId,
      rule_name: "propagateFailure.secondLevelPrereq",
      inputs_json: {
        failed_subskill: failedSubskillId,
        prereq_id: secondId,
        prev_sigma: prevSigma,
        next_sigma: nextSigma,
      },
      action_taken: `sigma ${prevSigma.toFixed(1)}->${nextSigma.toFixed(1)} (no probe)`,
      explanation: `Fair failure on ${failedSubskillId} applied half uncertainty bump to second-level prerequisite ${secondId}.`,
      engine_version: ENGINE_VERSION,
    });
  }

  if (newDecisions.length > 0) {
    next.decisions.push(...newDecisions);
    next.state_version += 1;
  }
  return { state: next, decisions: newDecisions };
}

/**
 * Pass-side verification probe injection and lucky-solve guard (§4.7).
 * Never mutates any prerequisite's elo, sigma, p_mastery, or verification_state.
 */
export function injectProbes(
  state: EngineState,
  dag: SkillDag,
  passedSubskillId: string,
  triggerEventId: string,
  clock: Clock,
): { state: EngineState; decisions: EngineDecision[] } {
  const nowMs = clock.nowMs();
  const next = cloneEngineState(state);
  const newDecisions: EngineDecision[] = [];

  const passedSkill = next.skills[passedSubskillId];
  const nodeMap = buildNodeLookup(dag);
  const passedNode = nodeMap.get(passedSubskillId);
  if (!passedSkill || !passedNode) {
    return { state: next, decisions: newDecisions };
  }

  const localDate = getLocalDateKey(nowMs, next.config.timezone, next.config.rollover_hour);

  // 1. Unverified or high-sigma prerequisites -> Verification Probe (1 per (P, N) per 7 days)
  for (const prereqId of passedNode.prerequisites) {
    const prereqSkill = next.skills[prereqId];
    if (!prereqSkill) continue;
    const needsCheck =
      prereqSkill.verification_state === "UNVERIFIED" ||
      prereqSkill.sigma > PROPAGATION_CONSTANTS.PASS_PROBE_SIGMA_THRESHOLD;
    if (!needsCheck) continue;

    const pairKey = `${prereqId}->${passedSubskillId}`;
    const lastPairAt = next.pair_probe_timestamps[pairKey];
    if (
      lastPairAt !== undefined &&
      nowMs - lastPairAt < PROPAGATION_CONSTANTS.PASS_PROBE_PAIR_COOLDOWN_DAYS * MS_PER_DAY
    ) {
      continue;
    }

    if (canEnqueueProbeForSubskill(next, prereqId, localDate, nowMs)) {
      enqueueProbe(next, prereqId, passedSubskillId, "pass_prerequisite_gap", localDate, nowMs);
      next.pair_probe_timestamps[pairKey] = nowMs;
      newDecisions.push({
        timestamp: nowMs,
        trigger_event_id: triggerEventId,
        rule_name: "injectProbes.prereqVerification",
        inputs_json: {
          passed_subskill: passedSubskillId,
          prereq_id: prereqId,
          prereq_state: prereqSkill.verification_state,
          prereq_sigma: prereqSkill.sigma,
        },
        action_taken: `queued VERIFY_PROBE(${prereqId})`,
        explanation: `Pass on ${passedSubskillId} triggered verification probe for ${prereqId} without mutating prerequisite mastery.`,
        engine_version: ENGINE_VERSION,
      });
    }
  }

  // 2. Lucky-solve guard: PROVISIONAL subskill with elo >= 1700 and counted_solves < 3
  if (
    passedSkill.verification_state === "PROVISIONAL" &&
    passedSkill.elo >= PROPAGATION_CONSTANTS.LUCKY_SOLVE_ELO &&
    passedSkill.counted_solves < 3 &&
    canEnqueueProbeForSubskill(next, passedSubskillId, localDate, nowMs)
  ) {
    enqueueProbe(next, passedSubskillId, null, "lucky_solve_guard", localDate, nowMs);
    newDecisions.push({
      timestamp: nowMs,
      trigger_event_id: triggerEventId,
      rule_name: "injectProbes.luckySolveGuard",
      inputs_json: {
        subskill_id: passedSubskillId,
        elo: passedSkill.elo,
        counted_solves: passedSkill.counted_solves,
      },
      action_taken: `queued VERIFY_PROBE(${passedSubskillId})`,
      explanation: `PROVISIONAL subskill ${passedSubskillId} reached Elo ${passedSkill.elo.toFixed(0)} with < 3 counted solves.`,
      engine_version: ENGINE_VERSION,
    });
  }

  if (newDecisions.length > 0) {
    next.decisions.push(...newDecisions);
    next.state_version += 1;
  }

  return { state: next, decisions: newDecisions };
}
