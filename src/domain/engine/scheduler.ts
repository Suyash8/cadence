import type {
  AttemptEvent,
  Clock,
  ContentItemMeta,
  EngineDecision,
  EngineState,
  FailureTag,
  PlanBlockType,
  PlanDay,
  PlanItem,
  SkillDag,
  SkillDagNode,
} from "../types";
import { ENGINE_VERSION, SCHEDULER_CONSTANTS } from "./constants";
import { clamp } from "./elo";
import { rankRecallDueItems } from "./fsrs";
import { computeCognitiveProfile } from "./profiler";
import { applyDecay, cloneEngineState } from "./skill-model";
import { daysBetweenLocalDates, getLocalDateKey } from "./time";

export interface BuildPlanOptions {
  is_recovery_day?: boolean;
  mandatory_blocks?: PlanBlockType[];
  allowed_subskills?: ReadonlySet<string>;
}

export function getParMinutes(
  item: Pick<ContentItemMeta, "par_minutes" | "difficulty_elo" | "difficulty_label">,
): number {
  if (item.par_minutes !== undefined) {
    return item.par_minutes;
  }
  if (item.difficulty_label === "easy") return SCHEDULER_CONSTANTS.PAR_EASY;
  if (item.difficulty_label === "medium") return SCHEDULER_CONSTANTS.PAR_MEDIUM;
  if (item.difficulty_label === "hard") return SCHEDULER_CONSTANTS.PAR_HARD;
  if (item.difficulty_elo < 1350) return SCHEDULER_CONSTANTS.PAR_EASY;
  if (item.difficulty_elo <= 1850) return SCHEDULER_CONSTANTS.PAR_MEDIUM;
  return SCHEDULER_CONSTANTS.PAR_HARD;
}

function isHardItem(item: Pick<ContentItemMeta, "difficulty_elo" | "difficulty_label">): boolean {
  return item.difficulty_label === "hard" || item.difficulty_elo > 1850;
}

function buildNodeMap(dag: SkillDag): Map<string, SkillDagNode> {
  const map = new Map<string, SkillDagNode>();
  for (const node of dag.nodes) {
    map.set(node.id, node);
  }
  return map;
}

const BLOCK_RANK: Record<PlanBlockType, number> = {
  recall: 0,
  verify_remedial: 1,
  core: 2,
  timed_stretch: 3,
};

/**
 * Total, deterministic ordering for daily plan items.
 * Never returns 0 for two distinct item_ids.
 */
export function orderPlanItems(
  items: readonly PlanItem[],
  mandatoryBlocks?: ReadonlySet<PlanBlockType> | null,
  /** Curriculum position per item, lowest first. Only passed for a learner with no history. */
  curriculumRank?: ReadonlyMap<string, number> | null,
): PlanItem[] {
  return [...items].sort((a, b) => {
    if (mandatoryBlocks && mandatoryBlocks.size > 0) {
      const ma = mandatoryBlocks.has(a.block) ? 0 : 1;
      const mb = mandatoryBlocks.has(b.block) ? 0 : 1;
      if (ma !== mb) return ma - mb;
    }
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    const ra = BLOCK_RANK[a.block];
    const rb = BLOCK_RANK[b.block];
    if (ra !== rb) return ra - rb;
    if (curriculumRank) {
      const ca = curriculumRank.get(a.item_id) ?? Number.MAX_SAFE_INTEGER;
      const cb = curriculumRank.get(b.item_id) ?? Number.MAX_SAFE_INTEGER;
      if (ca !== cb) return ca - cb;
    }
    if (a.priority_value !== b.priority_value) return b.priority_value - a.priority_value;
    if (a.difficulty_elo !== b.difficulty_elo) return b.difficulty_elo - a.difficulty_elo;
    return a.item_id.localeCompare(b.item_id);
  });
}

// Audit value only; queue ordering is owned exclusively by orderPlanItems.
export function computePriorityValue(
  subskillId: string,
  dag: SkillDag,
  state: EngineState,
  item: Pick<ContentItemMeta, "tags">,
  trackWeights: Record<string, number>,
  top3TrapTags: readonly FailureTag[],
  nowMs: number,
): number {
  const skill = state.skills[subskillId];
  const nodeMap = buildNodeMap(dag);
  const node = nodeMap.get(subskillId);
  if (!skill || !node) {
    return 0;
  }

  const wInterview =
    trackWeights[subskillId] ?? node.interview_weights[state.config.track_id] ?? 0.5;
  const uncertaintyFactor = 1 + (0.5 * skill.sigma) / 300;

  let prereqReadiness = 1.0;
  if (node.prerequisites.length > 0) {
    let minReadiness = 1.0;
    for (const prereqId of node.prerequisites) {
      const prereqSkill = state.skills[prereqId];
      const r = prereqSkill ? clamp(prereqSkill.p_mastery / 0.6, 0.25, 1.0) : 0.25;
      if (r < minReadiness) minReadiness = r;
    }
    prereqReadiness = minReadiness;
  }

  const trapSet = new Set<string>(top3TrapTags);
  let tagMatches = 0;
  for (const tag of item.tags) {
    if (trapSet.has(tag)) tagMatches += 1;
  }
  const trapMatch = Math.min(1.25, 1 + 0.1 * tagMatches);

  let hintMultiplier = 1.0;
  for (const hint of state.plan_hints) {
    if (hint.subskill_id === subskillId && hint.expires_at > nowMs) {
      hintMultiplier *= hint.priority_multiplier;
    }
  }
  hintMultiplier = clamp(hintMultiplier, 0.5, 2.0);

  return (
    wInterview *
    (1 - skill.p_mastery) *
    uncertaintyFactor *
    prereqReadiness *
    trapMatch *
    hintMultiplier
  );
}

function scoreItemAcrossSubskills(
  item: ContentItemMeta,
  dag: SkillDag,
  state: EngineState,
  trackWeights: Record<string, number>,
  top3TrapTags: readonly FailureTag[],
  nowMs: number,
): number {
  let maxVal = 0;
  for (const subskillId of item.subskills) {
    const val = computePriorityValue(
      subskillId,
      dag,
      state,
      item,
      trackWeights,
      top3TrapTags,
      nowMs,
    );
    if (val > maxVal) maxVal = val;
  }
  return maxVal;
}

export function buildDailyPlan(
  state: EngineState,
  dag: SkillDag,
  items: readonly ContentItemMeta[],
  trackWeights: Record<string, number>,
  localDate: string,
  clock: Clock,
  options: BuildPlanOptions = {},
): { state: EngineState; plan: PlanDay; decisions: EngineDecision[] } {
  const nowMs = clock.nowMs();
  const next = cloneEngineState(state);
  const newDecisions: EngineDecision[] = [];

  const existingDayPlan = next.plan_days[localDate];
  const dayNumber = existingDayPlan ? existingDayPlan.day_number : next.sprint_day_counter + 1;
  const phase: PlanDay["phase"] = dayNumber <= next.config.sprint_days ? "sprint" : "maintenance";
  const baseMinutes =
    phase === "sprint" ? next.config.sprint_daily_minutes : next.config.maintenance_daily_minutes;
  const throttleFactor = clamp(1 - next.throttle_percent / 100, 0.6, 1.0);
  // Detect idle gap BEFORE updating last_active_local_date
  const gapDays =
    next.last_active_local_date !== null
      ? daysBetweenLocalDates(next.last_active_local_date, localDate)
      : 0;
  const autoRecovery = gapDays >= SCHEDULER_CONSTANTS.GAP_RECOVERY_IDLE_DAYS + 1;
  const isRecoveryDay = options.is_recovery_day ?? autoRecovery;
  const recoveryFactor = isRecoveryDay ? SCHEDULER_CONSTANTS.RECOVERY_LOAD_FACTOR : 1.0;
  const mandatoryBlockSet =
    options.mandatory_blocks && options.mandatory_blocks.length > 0
      ? new Set<PlanBlockType>(options.mandatory_blocks)
      : null;

  const totalBudget = Math.max(15, Math.floor(baseMinutes * throttleFactor * recoveryFactor));
  const blockBudgets: Record<PlanBlockType, number> = {
    recall: Math.floor(totalBudget * SCHEDULER_CONSTANTS.BLOCK_BUDGETS.recall),
    core: Math.floor(totalBudget * SCHEDULER_CONSTANTS.BLOCK_BUDGETS.core),
    verify_remedial: Math.floor(totalBudget * SCHEDULER_CONSTANTS.BLOCK_BUDGETS.verify_remedial),
    timed_stretch: Math.floor(totalBudget * SCHEDULER_CONSTANTS.BLOCK_BUDGETS.timed_stretch),
  };

  const blockUsed: Record<PlanBlockType, number> = {
    recall: 0,
    core: 0,
    verify_remedial: 0,
    timed_stretch: 0,
  };
  let totalUsed = 0;
  let hardCount = 0;

  const eligibleItems = options.allowed_subskills
    ? items.filter(
        (item) =>
          item.subskills.length === 0 ||
          item.subskills.some((s) => options.allowed_subskills!.has(s)),
      )
    : items;

  const profile = computeCognitiveProfile(next.attempts, next.config.timezone);
  const top3Traps = profile.top_trap_tags;
  const itemById = new Map<string, ContentItemMeta>();
  for (const item of eligibleItems) {
    itemById.set(item.id, item);
  }

  const placedIds = new Set<string>();
  const carryOverIds = new Set<string>();
  const placedItems: PlanItem[] = [];
  const nextCarryOver: PlanItem[] = [];

  const pushCarryOverUnique = (item: PlanItem): void => {
    if (carryOverIds.has(item.item_id) || placedIds.has(item.item_id)) return;
    carryOverIds.add(item.item_id);
    nextCarryOver.push(item);
  };

  const tryPlace = (
    planItem: PlanItem,
    enforceHardCap: boolean,
    allowBorrowTotal: boolean = false,
  ): boolean => {
    if (placedIds.has(planItem.item_id)) return false;
    const blockCap = blockBudgets[planItem.block];
    if (!allowBorrowTotal && blockUsed[planItem.block] + planItem.expected_minutes > blockCap) {
      return false;
    }
    if (totalUsed + planItem.expected_minutes > totalBudget) return false;
    if (
      enforceHardCap &&
      planItem.difficulty_elo > 1850 &&
      hardCount >= SCHEDULER_CONSTANTS.MAX_HARD_ITEMS_PER_DAY
    ) {
      return false;
    }
    placedIds.add(planItem.item_id);
    placedItems.push(planItem);
    blockUsed[planItem.block] += planItem.expected_minutes;
    totalUsed += planItem.expected_minutes;
    if (planItem.difficulty_elo > 1850) hardCount += 1;
    return true;
  };

  // 1. Mandatory carry-overs (hard prerequisites first; may borrow from totalBudget if block slice is too small)
  const sortedCarryOvers = [...next.carry_over_items].sort(
    (a, b) =>
      Number(b.is_hard_prereq) - Number(a.is_hard_prereq) ||
      b.priority_value - a.priority_value ||
      a.item_id.localeCompare(b.item_id),
  );
  for (const carry of sortedCarryOvers) {
    if (
      options.allowed_subskills &&
      carry.subskills.length > 0 &&
      !carry.subskills.some((s) => options.allowed_subskills!.has(s))
    ) {
      continue;
    }
    const candidate: PlanItem = {
      ...carry,
      badge: "CARRIED-OVER",
      completed: false,
    };
    if (!tryPlace(candidate, false, candidate.mandatory)) {
      pushCarryOverUnique(candidate);
    }
  }

  const seenSet = new Set(next.seen_item_ids);

  // 2. Recovery day warm-up (easy previously CONFIRMED item; allowed to borrow from totalBudget)
  if (isRecoveryDay) {
    const confirmedEasy = eligibleItems
      .filter(
        (it) =>
          !placedIds.has(it.id) &&
          it.difficulty_elo <= 1350 &&
          it.subskills.some((s) => next.skills[s]?.verification_state === "CONFIRMED"),
      )
      .sort((a, b) => a.difficulty_elo - b.difficulty_elo || a.id.localeCompare(b.id));
    const warmup = confirmedEasy[0];
    if (warmup) {
      tryPlace(
        {
          item_id: warmup.id,
          position: 0,
          subskills: warmup.subskills,
          block: "recall",
          badge: "FSRS-DUE",
          expected_minutes: getParMinutes(warmup),
          difficulty_elo: warmup.difficulty_elo,
          priority_value: 1.0,
          mandatory: true,
          completed: false,
          is_hard_prereq: false,
        },
        false,
        true,
      );
    }
  }

  // 3. Recall block: FSRS-due items ranked by interview_weight * (1 - R)
  const dueRecall = rankRecallDueItems(next.cards, trackWeights, nowMs);
  for (const due of dueRecall) {
    const meta = itemById.get(due.item_id);
    if (!meta) continue;
    const expectedMinutes = getParMinutes(meta);
    tryPlace(
      {
        item_id: meta.id,
        position: 0,
        subskills: meta.subskills,
        block: "recall",
        badge: "FSRS-DUE",
        expected_minutes: expectedMinutes,
        difficulty_elo: meta.difficulty_elo,
        priority_value: due.urgency,
        mandatory: true,
        completed: false,
        is_hard_prereq: Boolean(meta.is_hard_prereq),
      },
      true,
    );
  }

  // 4. Verify-Remedial block: queued probes + remedial-flagged subskills
  for (const probe of next.probe_queue) {
    if (probe.completed) continue;
    const allMatching = eligibleItems.filter(
      (it) => !placedIds.has(it.id) && it.subskills.includes(probe.target_subskill_id),
    );
    const unseenMatching = allMatching.filter((it) => !seenSet.has(it.id));
    const probeItems = unseenMatching.length > 0 ? unseenMatching : allMatching;
    const targetElo = next.skills[probe.target_subskill_id]?.elo ?? 1200;
    const chosen = probeItems.sort(
      (a, b) =>
        Math.abs(a.difficulty_elo - targetElo) - Math.abs(b.difficulty_elo - targetElo) ||
        a.id.localeCompare(b.id),
    )[0];
    if (chosen) {
      const candidate: PlanItem = {
        item_id: chosen.id,
        position: 0,
        subskills: chosen.subskills,
        block: "verify_remedial",
        badge: "VERIFY-PROBE",
        expected_minutes: getParMinutes(chosen),
        difficulty_elo: chosen.difficulty_elo,
        priority_value: 2.0,
        mandatory: true,
        completed: false,
        is_hard_prereq: true,
      };
      if (!tryPlace(candidate, true, true)) {
        pushCarryOverUnique(candidate);
      }
    }
  }

  const remedialSubskills = new Set(
    Object.values(next.skills)
      .filter((s) => s.remedial_flagged)
      .map((s) => s.id),
  );
  if (remedialSubskills.size > 0) {
    const remedialCandidates = eligibleItems
      .filter((it) => !placedIds.has(it.id) && it.subskills.some((s) => remedialSubskills.has(s)))
      .map((it) => {
        const expected = getParMinutes(it);
        const val = scoreItemAcrossSubskills(it, dag, next, trackWeights, top3Traps, nowMs);
        return { it, expected, val, density: val / Math.max(1, expected) };
      })
      .sort((a, b) => b.density - a.density || a.it.id.localeCompare(b.it.id));

    for (const c of remedialCandidates) {
      const candidate: PlanItem = {
        item_id: c.it.id,
        position: 0,
        subskills: c.it.subskills,
        block: "verify_remedial",
        badge: "REMEDIAL",
        expected_minutes: c.expected,
        difficulty_elo: c.it.difficulty_elo,
        priority_value: c.density,
        mandatory: true,
        completed: false,
        is_hard_prereq: Boolean(c.it.is_hard_prereq),
      };
      tryPlace(candidate, true);
    }
  }

  // Spill unused recall and verify_remedial minutes into core so total budget is utilized
  const unusedRecall = Math.max(0, blockBudgets.recall - blockUsed.recall);
  const unusedVerify = Math.max(0, blockBudgets.verify_remedial - blockUsed.verify_remedial);
  if (unusedRecall > 0 || unusedVerify > 0) {
    blockBudgets.recall = blockUsed.recall;
    blockBudgets.verify_remedial = blockUsed.verify_remedial;
    blockBudgets.core += unusedRecall + unusedVerify;
  }

  // 5. Core & Timed-Stretch blocks: interleave domains (DSA, SQL, Core CS) so 2-min
  // recall cards never starve longer coding/SQL drills, while preserving density rank within each domain.
  const unseenScored = eligibleItems
    .filter((it) => !placedIds.has(it.id) && !seenSet.has(it.id))
    .map((it) => {
      const expected = getParMinutes(it);
      const val = scoreItemAcrossSubskills(it, dag, next, trackWeights, top3Traps, nowMs);
      return { it, expected, val, density: val / Math.max(1, expected) };
    })
    .sort((a, b) => b.density - a.density || a.it.id.localeCompare(b.it.id));

  const domainBuckets: Record<"dsa" | "sql" | "core_cs", typeof unseenScored> = {
    dsa: [],
    sql: [],
    core_cs: [],
  };
  for (const cand of unseenScored) {
    const dom = cand.it.domain === "sql" ? "sql" : cand.it.domain === "core_cs" ? "core_cs" : "dsa";
    domainBuckets[dom].push(cand);
  }
  const interleavedUnseen: typeof unseenScored = [];
  const maxBucketLen = Math.max(
    domainBuckets.dsa.length,
    domainBuckets.sql.length,
    domainBuckets.core_cs.length,
  );
  for (let i = 0; i < maxBucketLen; i += 1) {
    if (domainBuckets.dsa[i]) interleavedUnseen.push(domainBuckets.dsa[i]!);
    if (domainBuckets.sql[i]) interleavedUnseen.push(domainBuckets.sql[i]!);
    if (domainBuckets.core_cs[i]) interleavedUnseen.push(domainBuckets.core_cs[i]!);
  }

  for (const cand of interleavedUnseen) {
    const targetBlock: PlanBlockType =
      !isRecoveryDay &&
      isHardItem(cand.it) &&
      blockUsed.timed_stretch + cand.expected <= blockBudgets.timed_stretch
        ? "timed_stretch"
        : "core";
    const planItem: PlanItem = {
      item_id: cand.it.id,
      position: 0,
      subskills: cand.it.subskills,
      block: targetBlock,
      badge: "CORE",
      expected_minutes: cand.expected,
      difficulty_elo: cand.it.difficulty_elo,
      priority_value: cand.density,
      mandatory: targetBlock === "core",
      completed: false,
      is_hard_prereq: Boolean(cand.it.is_hard_prereq),
    };
    tryPlace(planItem, true);
  }

  // Fill remaining timed_stretch with highest-value remaining items if not recovery day
  if (!isRecoveryDay) {
    for (const cand of interleavedUnseen) {
      if (placedIds.has(cand.it.id)) continue;
      const planItem: PlanItem = {
        item_id: cand.it.id,
        position: 0,
        subskills: cand.it.subskills,
        block: "timed_stretch",
        badge: "CORE",
        expected_minutes: cand.expected,
        difficulty_elo: cand.it.difficulty_elo,
        priority_value: cand.density,
        mandatory: false,
        completed: false,
        is_hard_prereq: Boolean(cand.it.is_hard_prereq),
      };
      tryPlace(planItem, true);
    }
  }

  const markedItems = mandatoryBlockSet
    ? placedItems.map((it) => (mandatoryBlockSet.has(it.block) ? { ...it, mandatory: true } : it))
    : placedItems;

  // Re-planning a day that already has a plan (a diagnostic retest re-runs this for today) must
  // not throw away the work already done on it: carry completion across by item_id, and keep a
  // closed day closed.
  const previousItemsById = new Map<string, PlanItem>();
  for (const item of existingDayPlan?.items ?? []) {
    previousItemsById.set(item.item_id, item);
  }
  // With no history, priority mostly reflects how short a drill is. Follow the curriculum instead,
  // so a new learner opens on fundamentals and not on whichever short card scores highest.
  let curriculumRank: Map<string, number> | null = null;
  if (next.seen_item_ids.length === 0) {
    const slots = new Map(dag.nodes.map((n, i) => [n.id, n.slotIndex ?? i]));
    curriculumRank = new Map(
      markedItems.map((it) => [
        it.item_id,
        Math.min(Number.MAX_SAFE_INTEGER, ...it.subskills.map((s) => slots.get(s) ?? Infinity)),
      ]),
    );
  }
  const finalItems = orderPlanItems(markedItems, mandatoryBlockSet, curriculumRank).map(
    (it, index) => ({
      ...it,
      position: index,
      completed: previousItemsById.get(it.item_id)?.completed ?? false,
    }),
  );
  const completedMinutes = finalItems
    .filter((it) => it.completed)
    .reduce((acc, it) => acc + it.expected_minutes, 0);

  const plan: PlanDay = {
    local_date: localDate,
    day_number: dayNumber,
    phase,
    planned_minutes: totalUsed,
    completed_minutes: completedMinutes,
    throttle_percent: next.throttle_percent,
    is_recovery_day: isRecoveryDay,
    blocks: blockBudgets,
    items: finalItems,
    closed: existingDayPlan?.closed ?? false,
    slipped: existingDayPlan?.slipped ?? false,
    pull_forward_count: finalItems.filter((it) => it.badge === "FAST-TRACK").length,
  };

  next.plan_days[localDate] = plan;
  next.carry_over_items = nextCarryOver;
  next.sprint_day_counter = dayNumber;
  // "Last active" records activity, not plan construction. close-day builds tomorrow's plan while
  // the user is still on today, so stamping localDate unconditionally put last_active in the future
  // and swallowed the first idle day of the next absence (the recovery day then never fired).
  const todayKey = getLocalDateKey(nowMs, next.config.timezone, next.config.rollover_hour);
  if (localDate <= todayKey) {
    next.last_active_local_date = localDate;
  }

  newDecisions.push({
    timestamp: nowMs,
    trigger_event_id: `plan:${localDate}`,
    rule_name: "buildDailyPlan",
    inputs_json: {
      local_date: localDate,
      day_number: dayNumber,
      phase,
      total_budget: totalBudget,
      throttle_percent: next.throttle_percent,
      is_recovery_day: isRecoveryDay,
      placed_count: placedItems.length,
    },
    action_taken: `built ${phase} plan for ${localDate} (${placedItems.length} items, ${totalUsed}/${totalBudget} min)`,
    explanation: `Scheduled day ${dayNumber} across recall/core/verify_remedial/timed_stretch within ${totalBudget}m budget.`,
    engine_version: ENGINE_VERSION,
  });

  next.decisions.push(...newDecisions);
  next.state_version += 1;

  return { state: next, plan, decisions: newDecisions };
}

/**
 * Idempotent per (user, localDate): evaluates slip/throttle/recovery and carries unplaced items forward (§4.11).
 */
export function closeDay(
  state: EngineState,
  _dag: SkillDag,
  _items: readonly ContentItemMeta[],
  _trackWeights: Record<string, number>,
  localDate: string,
  clock: Clock,
): {
  state: EngineState;
  plan: PlanDay | null;
  recoveryNeeded: boolean;
  decisions: EngineDecision[];
} {
  const existingPlan = state.plan_days[localDate];
  if (existingPlan?.closed) {
    return {
      state,
      plan: existingPlan,
      recoveryNeeded: existingPlan.is_recovery_day,
      decisions: [],
    };
  }

  const nowMs = clock.nowMs();
  let next = cloneEngineState(state);
  const newDecisions: EngineDecision[] = [];

  // Check idle gap recovery (>= 2 full idle days)
  let recoveryNeeded = false;
  if (next.last_active_local_date !== null) {
    const gapDays = daysBetweenLocalDates(next.last_active_local_date, localDate);
    if (gapDays >= SCHEDULER_CONSTANTS.GAP_RECOVERY_IDLE_DAYS + 1) {
      recoveryNeeded = true;
      const decayed = applyDecay(next, clock);
      next = decayed.state;
      newDecisions.push(...decayed.decisions);
      newDecisions.push({
        timestamp: nowMs,
        trigger_event_id: `close:${localDate}`,
        rule_name: "closeDay.gapRecovery",
        inputs_json: {
          last_active_local_date: next.last_active_local_date,
          local_date: localDate,
          gap_days: gapDays,
        },
        action_taken: "triggered FSRS decay recompute and 50% Recovery Day",
        explanation: `Detected >= 2 full idle days (${gapDays - 1} idle days) before ${localDate}.`,
        engine_version: ENGINE_VERSION,
      });
    }
  }

  const plan = next.plan_days[localDate];
  if (!plan) {
    // Nothing was planned, so nothing was done: do not claim the user was active today. Stamping
    // the date here hid the next absence from the idle-gap check.
    next.decisions.push(...newDecisions);
    if (newDecisions.length > 0) next.state_version += 1;
    return { state: next, plan: null, recoveryNeeded, decisions: newDecisions };
  }

  const completedMinutes = plan.items
    .filter((i) => i.completed)
    .reduce((acc, i) => acc + i.expected_minutes, 0);
  const mandatoryIncomplete = plan.items.some((i) => i.mandatory && !i.completed);
  const slipped =
    completedMinutes < SCHEDULER_CONSTANTS.SLIP_COMPLETION_RATIO * plan.planned_minutes ||
    mandatoryIncomplete;

  // A day with nothing scheduled is not evidence either way: it is neither a slip nor a clean day.
  // Closing one used to read as clean (0 completed is not < 0.6 x 0 planned) and hand back load
  // capacity the learner never earned. Empty days are reachable: a recovery day in maintenance
  // budgets 15 minutes, less than the shortest item.
  const isEmptyDay = plan.items.length === 0;

  if (isEmptyDay) {
    // leave consecutive_slips and throttle_percent untouched
  } else if (slipped) {
    next.consecutive_slips += 1;
    if (next.consecutive_slips >= SCHEDULER_CONSTANTS.SLIPS_FOR_THROTTLE) {
      const nextThrottle = Math.min(
        SCHEDULER_CONSTANTS.MAX_THROTTLE,
        next.throttle_percent + SCHEDULER_CONSTANTS.THROTTLE_STEP,
      );
      if (nextThrottle !== next.throttle_percent) {
        next.throttle_percent = nextThrottle;
        newDecisions.push({
          timestamp: nowMs,
          trigger_event_id: `close:${localDate}`,
          rule_name: "closeDay.slipThrottle",
          inputs_json: {
            consecutive_slips: next.consecutive_slips,
            throttle_percent: nextThrottle,
          },
          action_taken: `throttled load to -${nextThrottle}%`,
          explanation: `2+ consecutive slips triggered a ${SCHEDULER_CONSTANTS.THROTTLE_STEP}% load throttle.`,
          engine_version: ENGINE_VERSION,
        });
      }
    }
  } else {
    next.consecutive_slips = 0;
    if (next.throttle_percent > 0) {
      next.throttle_percent = Math.max(0, next.throttle_percent - SCHEDULER_CONSTANTS.RESTORE_STEP);
      newDecisions.push({
        timestamp: nowMs,
        trigger_event_id: `close:${localDate}`,
        rule_name: "closeDay.throttleRestore",
        inputs_json: { throttle_percent: next.throttle_percent },
        action_taken: `restored load throttle to -${next.throttle_percent}%`,
        explanation: `Fully completed day restored +${SCHEDULER_CONSTANTS.RESTORE_STEP}% daily load capacity.`,
        engine_version: ENGINE_VERSION,
      });
    }
  }

  // Carry incomplete mandatory and hard-prereq items forward (hard prereqs first)
  const carryItems = plan.items
    .filter((i) => !i.completed && (i.mandatory || i.is_hard_prereq))
    .map((i) => ({ ...i, badge: "CARRIED-OVER" as const }))
    .sort((a, b) => Number(b.is_hard_prereq) - Number(a.is_hard_prereq));

  const existingIds = new Set(next.carry_over_items.map((c) => c.item_id));
  for (const c of carryItems) {
    if (!existingIds.has(c.item_id)) {
      next.carry_over_items.push(c);
      existingIds.add(c.item_id);
    }
  }
  next.carry_over_items.sort((a, b) => Number(b.is_hard_prereq) - Number(a.is_hard_prereq));

  const closedPlan: PlanDay = {
    ...plan,
    completed_minutes: completedMinutes,
    closed: true,
    slipped,
  };
  next.plan_days[localDate] = closedPlan;
  next.last_active_local_date = localDate;

  newDecisions.push({
    timestamp: nowMs,
    trigger_event_id: `close:${localDate}`,
    rule_name: "closeDay.summary",
    inputs_json: {
      local_date: localDate,
      completed_minutes: completedMinutes,
      planned_minutes: plan.planned_minutes,
      slipped,
      carried_over_count: carryItems.length,
    },
    action_taken: `closed ${localDate} (slipped=${slipped}, carried=${carryItems.length})`,
    explanation: `Closed day ${localDate} with ${completedMinutes}/${plan.planned_minutes} minutes completed.`,
    engine_version: ENGINE_VERSION,
  });

  next.decisions.push(...newDecisions);
  next.state_version += 1;

  return { state: next, plan: closedPlan, recoveryNeeded, decisions: newDecisions };
}

/**
 * Idempotent per (user, localDate) fast-track pull-forward (§4.11):
 * 3 consecutive clean solves <= 0.70*par in one session pulls forward <= 2 escalated items.
 */
export function pullForwardFastTrack(
  state: EngineState,
  dag: SkillDag,
  sessionAttempts: readonly AttemptEvent[],
  reserveItems: readonly ContentItemMeta[],
  trackWeights: Record<string, number>,
  localDate: string,
  clock: Clock,
): { state: EngineState; pulledItems: PlanItem[]; decisions: EngineDecision[] } {
  const existingPlan = state.plan_days[localDate];
  const alreadyTriggeredForDate = state.decisions.some(
    (d) =>
      d.rule_name === "pullForwardFastTrack" && d.trigger_event_id === `fast-track:${localDate}`,
  );
  if ((existingPlan && existingPlan.pull_forward_count > 0) || alreadyTriggeredForDate) {
    return {
      state,
      pulledItems: existingPlan ? existingPlan.items.filter((i) => i.badge === "FAST-TRACK") : [],
      decisions: [],
    };
  }

  // Check for 3 consecutive fast clean solves in sessionAttempts
  let streak = 0;
  let maxStreak = 0;
  for (const a of sessionAttempts) {
    const safePar = Math.max(a.par_minutes, 1);
    if (
      a.solved &&
      a.hints_used === 0 &&
      a.elapsed_minutes <= SCHEDULER_CONSTANTS.FAST_TRACK_PAR_RATIO * safePar
    ) {
      streak += 1;
      if (streak > maxStreak) maxStreak = streak;
    } else {
      streak = 0;
    }
  }

  if (maxStreak < SCHEDULER_CONSTANTS.FAST_TRACK_STREAK) {
    return { state, pulledItems: [], decisions: [] };
  }

  const nowMs = clock.nowMs();
  const next = cloneEngineState(state);
  const seenSet = new Set(next.seen_item_ids);
  const alreadyPlanned = new Set((existingPlan?.items ?? []).map((i) => i.item_id));
  const profile = computeCognitiveProfile(next.attempts, next.config.timezone);

  const candidates = reserveItems
    .filter((it) => !seenSet.has(it.id) && !alreadyPlanned.has(it.id))
    .map((it) => ({
      it,
      expected: getParMinutes(it),
      val: scoreItemAcrossSubskills(it, dag, next, trackWeights, profile.top_trap_tags, nowMs),
    }))
    .sort(
      (a, b) =>
        b.it.difficulty_elo - a.it.difficulty_elo ||
        b.val - a.val ||
        a.it.id.localeCompare(b.it.id),
    )
    .slice(0, SCHEDULER_CONSTANTS.MAX_PULL_FORWARD);

  const basePosition = existingPlan ? existingPlan.items.length : 0;
  const pulledItems: PlanItem[] = candidates.map((c, idx) => ({
    item_id: c.it.id,
    position: basePosition + idx,
    subskills: c.it.subskills,
    block: "timed_stretch",
    badge: "FAST-TRACK",
    expected_minutes: c.expected,
    difficulty_elo: c.it.difficulty_elo,
    priority_value: c.val,
    mandatory: false,
    completed: false,
    is_hard_prereq: false,
  }));

  if (pulledItems.length === 0) {
    return { state, pulledItems: [], decisions: [] };
  }

  if (existingPlan) {
    // The pulled items are real work for today: grow the day's planned minutes and the block they
    // land in, so the plan's own accounting still bounds its items and close-day measures
    // completion against the work the day actually contains.
    const pulledMinutes = pulledItems.reduce((acc, i) => acc + i.expected_minutes, 0);
    next.plan_days[localDate] = {
      ...existingPlan,
      items: [...existingPlan.items, ...pulledItems],
      planned_minutes: existingPlan.planned_minutes + pulledMinutes,
      blocks: {
        ...existingPlan.blocks,
        timed_stretch: existingPlan.blocks.timed_stretch + pulledMinutes,
      },
      pull_forward_count: existingPlan.pull_forward_count + pulledItems.length,
    };
  }

  const decision: EngineDecision = {
    timestamp: nowMs,
    trigger_event_id: `fast-track:${localDate}`,
    rule_name: "pullForwardFastTrack",
    inputs_json: {
      local_date: localDate,
      streak: maxStreak,
      pulled_ids: pulledItems.map((i) => i.item_id),
    },
    action_taken: `pulled forward ${pulledItems.length} FAST-TRACK item(s)`,
    explanation: `Detected ${maxStreak} consecutive clean fast solves (<= 0.70x par); escalated difficulty via reserve bank.`,
    engine_version: ENGINE_VERSION,
  };

  next.decisions.push(decision);
  next.state_version += 1;

  return { state: next, pulledItems, decisions: [decision] };
}
