import { sql } from "drizzle-orm";
import { applyBundleImportToState, markPlanItemCompleted } from "@/application/state-helpers";
import {
  applyAttempt,
  applyDecay,
  applyDiagnosticDomainSeeds,
  applyIdleGrowth,
  buildDailyPlan,
  closeDay,
  createInitialEngineState,
  injectProbes,
  propagateFailure,
  pullForwardFastTrack,
  type AttemptEvent,
  type ContentItemMeta,
  type Domain,
  type EngineConfig,
  type EngineDecision,
  type FsrsCardState,
  type PlanDay,
  type PlanHint,
  type SkillDag,
  type SkillDagNode,
  type SubSkillState,
} from "@/domain/engine";
import type { CadenceDb, DrizzleDb } from "../db/client";
import { createPostgresRepositories } from "../repositories/postgres-repositories";
import type { ProfileSnapshotRecord, TelemetryEventRecord } from "../repositories/types";

export interface CanonicalProjection {
  skills: SubSkillState[];
  cards: FsrsCardState[];
  plans: PlanDay[];
  snapshot: ProfileSnapshotRecord | null;
  decisions: EngineDecision[];
}

export interface ReplayPayloadAttempt {
  attempt: AttemptEvent;
  propagate_on_fail?: boolean;
  inject_probes_on_pass?: boolean;
  local_date?: string;
}

export interface ReplayPayloadBundleNode {
  id: string;
  name: string;
  domain: Domain;
  category: string;
  prerequisites: string[];
  aliases: string[];
}

export interface ReplayPayloadBundleEdge {
  from_prereq_id: string;
  to_node_id: string;
}

export interface ReplayPayloadBundleImport {
  added_nodes: string[];
  added_hints: PlanHint[];
  nodes?: ReplayPayloadBundleNode[];
  edges?: ReplayPayloadBundleEdge[];
}

export interface ReplayPayloadDiagnosticSeed {
  domain_estimates: Partial<Record<Domain, number>>;
}

export interface ReplayPayloadPlanBuild {
  items: ContentItemMeta[];
  track_weights: Record<string, number>;
  local_date: string;
  is_recovery_day?: boolean;
}

export interface ReplayPayloadDayClose {
  items: ContentItemMeta[];
  track_weights: Record<string, number>;
  local_date: string;
}

export interface ReplayPayloadPullForward {
  session_attempts: AttemptEvent[];
  reserve_items: ContentItemMeta[];
  track_weights: Record<string, number>;
  local_date: string;
}

export interface ReplayPayloadConfigUpdated {
  config: Partial<EngineConfig>;
}

function mergeImportedDag(
  currentDag: SkillDag,
  nodes: readonly ReplayPayloadBundleNode[] | undefined,
  edges: readonly ReplayPayloadBundleEdge[] | undefined,
): SkillDag {
  if ((!nodes || nodes.length === 0) && (!edges || edges.length === 0)) {
    return currentDag;
  }

  const nodeMap = new Map<string, SkillDagNode>();
  for (const n of currentDag.nodes) {
    nodeMap.set(n.id, { ...n, prerequisites: [...n.prerequisites], aliases: [...n.aliases] });
  }
  for (const n of nodes ?? []) {
    if (!nodeMap.has(n.id)) {
      nodeMap.set(n.id, {
        id: n.id,
        name: n.name,
        domain: n.domain,
        category: n.category,
        prerequisites: [...n.prerequisites],
        aliases: [...n.aliases],
        interview_weights: {},
        language_instantiated: false,
      });
    }
  }
  for (const e of edges ?? []) {
    const target = nodeMap.get(e.to_node_id);
    if (target && !target.prerequisites.includes(e.from_prereq_id)) {
      target.prerequisites.push(e.from_prereq_id);
    }
  }
  return {
    version: currentDag.version,
    nodes: [...nodeMap.values()],
  };
}

function sortProjection(proj: CanonicalProjection): CanonicalProjection {
  return {
    skills: [...proj.skills].sort((a, b) => a.id.localeCompare(b.id)),
    cards: [...proj.cards].sort((a, b) => a.item_id.localeCompare(b.item_id)),
    plans: [...proj.plans].sort((a, b) => a.local_date.localeCompare(b.local_date)),
    snapshot: proj.snapshot,
    decisions: [...proj.decisions],
  };
}

export async function loadCurrentProjection(
  db: CadenceDb,
  userId: string,
  tx?: DrizzleDb,
): Promise<CanonicalProjection> {
  const repos = createPostgresRepositories(db);
  const [skills, cards, plans, snapshot, decisions] = await Promise.all([
    repos.skills.getAllSkills(userId, tx),
    repos.items.getAllCards(userId, tx),
    repos.plans.listPlanDays(userId, tx),
    repos.snapshot.getSnapshot(userId, tx),
    repos.decisions.listDecisions(userId, 50_000, tx),
  ]);
  return sortProjection({ skills, cards, plans, snapshot, decisions });
}

export function applyTelemetryEventToState(
  state: ReturnType<typeof createInitialEngineState>,
  ev: TelemetryEventRecord,
  dag: SkillDag,
): ReturnType<typeof createInitialEngineState> {
  const clock = { nowMs: () => ev.occurredAt };
  const payload = ev.payloadJson;

  switch (ev.eventType) {
    case "config_updated": {
      const p = payload as unknown as ReplayPayloadConfigUpdated;
      return {
        ...state,
        config: {
          ...state.config,
          ...p.config,
        },
      };
    }
    case "attempt":
    case "leetcode_sync_ac": {
      const p = payload as unknown as ReplayPayloadAttempt;
      let next = applyAttempt(state, p.attempt, { dag }, clock).state;
      if (!p.attempt.solved && p.propagate_on_fail) {
        for (const s of p.attempt.subskills) {
          next = propagateFailure(
            next,
            dag,
            s,
            p.attempt.difficulty_elo,
            p.attempt.is_probe_attempt,
            p.attempt.event_id,
            clock,
            state.skills[s]?.elo,
          ).state;
        }
      } else if (p.attempt.solved && p.inject_probes_on_pass) {
        for (const s of p.attempt.subskills) {
          next = injectProbes(next, dag, s, p.attempt.event_id, clock).state;
        }
      }
      if (p.local_date) {
        next = markPlanItemCompleted(
          next,
          p.attempt.item_id,
          p.local_date,
          p.attempt.is_probe_attempt,
          p.attempt.subskills,
        );
      }
      return next;
    }
    case "bundle_import": {
      const p = payload as unknown as ReplayPayloadBundleImport;
      return applyBundleImportToState(state, p.added_nodes, p.added_hints, ev.clientEventId, clock)
        .state;
    }
    case "diagnostic_seed": {
      const p = payload as unknown as ReplayPayloadDiagnosticSeed;
      return applyDiagnosticDomainSeeds(state, dag, p.domain_estimates, clock).state;
    }
    case "idle_growth": {
      return applyIdleGrowth(state, clock).state;
    }
    case "decay": {
      return applyDecay(state, clock).state;
    }
    case "plan_build": {
      const p = payload as unknown as ReplayPayloadPlanBuild;
      return buildDailyPlan(
        state,
        dag,
        p.items,
        p.track_weights,
        p.local_date,
        clock,
        p.is_recovery_day !== undefined ? { is_recovery_day: p.is_recovery_day } : {},
      ).state;
    }
    case "day_close": {
      const p = payload as unknown as ReplayPayloadDayClose;
      return closeDay(state, dag, p.items, p.track_weights, p.local_date, clock).state;
    }
    case "pull_forward": {
      const p = payload as unknown as ReplayPayloadPullForward;
      return pullForwardFastTrack(
        state,
        dag,
        p.session_attempts,
        p.reserve_items,
        p.track_weights,
        p.local_date,
        clock,
      ).state;
    }
    default:
      return state;
  }
}

/**
 * Replays all telemetry_events for userId from initial state and atomically replaces
 * derived projections (skill_state, item_state, plan_days, profile_snapshot, engine_decisions).
 */
export async function replayUserFromEvents(
  db: CadenceDb,
  userId: string,
  dag: SkillDag,
): Promise<CanonicalProjection> {
  const repos = createPostgresRepositories(db);

  return db.withTransaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`);
    const profile = await repos.userData.getProfile(userId, tx);
    if (!profile) {
      throw new Error(`User "${userId}" not found.`);
    }

    const events = await repos.telemetry.listEvents(userId, tx);
    const hasInitialConfigEvent = events.some((e) => e.eventType === "config_updated");
    const initialConfig: EngineConfig = {
      track_id: profile.track_id,
      sprint_days: profile.sprint_days,
      sprint_daily_minutes: profile.sprint_daily_minutes,
      maintenance_daily_minutes: profile.maintenance_daily_minutes,
      timezone: profile.timezone,
      rollover_hour: profile.rollover_hour,
      target_language: profile.target_language,
    };

    const firstConfigEvent = hasInitialConfigEvent
      ? events.find((e) => e.eventType === "config_updated")
      : undefined;
    const seedConfig: EngineConfig =
      firstConfigEvent && firstConfigEvent.payloadJson["previous_config"]
        ? {
            ...initialConfig,
            ...(firstConfigEvent.payloadJson["previous_config"] as Partial<EngineConfig>),
          }
        : initialConfig;

    let effectiveDag = dag;
    let state = createInitialEngineState(effectiveDag, seedConfig, {
      nowMs: () => profile.created_at,
    });
    let lastMutationAt = profile.created_at;
    for (const ev of events) {
      if (ev.eventType === "timer_phase") continue;
      if (ev.eventType === "bundle_import") {
        const bp = ev.payloadJson as unknown as ReplayPayloadBundleImport;
        effectiveDag = mergeImportedDag(effectiveDag, bp.nodes, bp.edges);
      }
      state = applyTelemetryEventToState(state, ev, effectiveDag);
      lastMutationAt = ev.occurredAt;
    }

    const updatedAt = lastMutationAt;
    const snapshot: ProfileSnapshotRecord = {
      userId,
      stateVersion: state.state_version,
      engineVersion: state.engine_version,
      consecutiveSlips: state.consecutive_slips,
      throttlePercent: state.throttle_percent,
      sprintDayCounter: state.sprint_day_counter,
      lastActiveLocalDate: state.last_active_local_date,
      carryOver: state.carry_over_items,
      probeQueue: state.probe_queue,
      pairProbeTimestamps: state.pair_probe_timestamps,
      subskillProbeTimestamps: state.subskill_probe_timestamps,
      dailyProbeCounts: state.daily_probe_counts,
      planHints: state.plan_hints,
      updatedAt,
    };

    const skillsList = Object.values(state.skills);
    const cardsList = Object.values(state.cards);
    const plansList = Object.values(state.plan_days);

    await repos.skills.replaceAllSkills(userId, skillsList, tx);
    await repos.items.replaceAllCards(userId, cardsList, tx);
    await repos.plans.replaceAllPlanDays(userId, plansList, tx);
    await repos.snapshot.upsertSnapshot(userId, snapshot, tx);
    await repos.decisions.replaceAllDecisions(userId, state.decisions, tx);

    return sortProjection({
      skills: skillsList,
      cards: cardsList,
      plans: plansList,
      snapshot,
      decisions: state.decisions,
    });
  });
}
