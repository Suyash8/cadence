export interface Clock {
  nowMs(): number;
}

export interface Rng {
  next(): number;
}

export type Domain = "dsa" | "sql" | "core_cs";
export type EvidenceTier = "T1" | "T2" | "T3" | "T4";
export type VerificationState = "UNVERIFIED" | "PROVISIONAL" | "CONFIRMED" | "DECAYING";
export type DifficultyLabel = "easy" | "medium" | "hard";

export type FailureTag =
  | "wrong_pattern"
  | "implementation_bug"
  | "off_by_one"
  | "pointer_null"
  | "edge_case_overflow"
  | "tle_complexity"
  | "sql_join_logic"
  | "concept_gap"
  | "careless_read"
  | "timeout";

export type FsrsRating = 1 | 2 | 3 | 4;
export type FsrsCardPhase = "New" | "Learning" | "Review" | "Relearning";

export interface FsrsCardState {
  item_id: string;
  subskills: string[];
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  reps: number;
  lapses: number;
  state: FsrsCardPhase;
  last_review_ms: number | null;
  due_ms: number;
}

export interface SkillDagNode {
  /** Position in the curriculum, when the pack states one. */
  slotIndex?: number | undefined;
  tier?: number | undefined;
  id: string;
  name: string;
  domain: Domain;
  category: string;
  prerequisites: string[];
  aliases: string[];
  interview_weights: Record<string, number>;
  language_instantiated: boolean;
}

export interface SkillDag {
  version: string;
  nodes: SkillDagNode[];
}

export interface SubSkillState {
  id: string;
  elo: number;
  sigma: number;
  p_mastery: number;
  distinct_archetypes: string[];
  seen_archetypes: string[];
  counted_solves: number;
  assisted_solves: number;
  earliest_counted_solve_at: number | null;
  latest_counted_solve_at: number | null;
  last_evidence_at: number | null;
  last_idle_growth_at?: number | null;
  consecutive_easy_fails: number;
  verification_state: VerificationState;
  skill_retrievability: number;
  remedial_flagged: boolean;
}

export interface AttemptEvent {
  event_id: string;
  item_id: string;
  subskills: string[];
  archetype: string;
  difficulty_elo: number;
  par_minutes: number;
  tier: EvidenceTier;
  solved: boolean;
  hints_used: number;
  elapsed_minutes: number;
  /** The button the learner pressed. Absent on events recorded before it was kept. */
  self_grade?: 1 | 2 | 3 | 4 | undefined;
  timed: boolean;
  is_mcq: boolean;
  response_time_ms: number | null;
  median_response_time_ms: number | null;
  confidence: 1 | 2 | 3 | 4 | 5 | null;
  failure_tags: FailureTag[];
  pattern_correct: boolean | null;
  tactic_arm: string | null;
  session_id: string | null;
  session_elapsed_minutes: number | null;
  is_probe_attempt: boolean;
  occurred_at: number;
}

export interface EngineDecision {
  timestamp: number;
  trigger_event_id: string;
  rule_name: string;
  inputs_json: Record<string, unknown>;
  action_taken: string;
  explanation: string;
  engine_version: string;
}

export interface ProbeQueueItem {
  id: string;
  target_subskill_id: string;
  triggered_by_subskill_id: string | null;
  reason: "failure_propagation" | "pass_prerequisite_gap" | "lucky_solve_guard";
  enqueued_at: number;
  local_date: string;
  item_ids: string[];
  completed: boolean;
}

export interface ContentItemMeta {
  id: string;
  domain: Domain;
  subskills: string[];
  archetype: string;
  difficulty_elo: number;
  difficulty_label?: DifficultyLabel;
  par_minutes?: number;
  tags: string[];
  tier_availability?: EvidenceTier[];
  url?: string;
  title: string;
  is_hard_prereq?: boolean;
  statement_md?: string;
  hints?: string[];
}

export interface LoopSection {
  domain: Domain;
  subskill_ids?: string[];
  item_count: number;
  difficulty_range: [number, number];
  time_budget_minutes: number;
}

export interface LoopRound {
  id: string;
  name: string;
  sections: LoopSection[];
  pass_rule: {
    min_items_passed: number;
  };
}

export interface LoopProfile {
  id: string;
  name: string;
  description: string;
  version: string;
  rounds: LoopRound[];
  overall_pass_rule: {
    min_rounds_passed: number;
    required_round_ids: string[];
  };
}

export type PlanBlockType = "recall" | "core" | "verify_remedial" | "timed_stretch";

export type PlanItemBadge =
  "CORE" | "REMEDIAL" | "VERIFY-PROBE" | "FAST-TRACK" | "CARRIED-OVER" | "FSRS-DUE";

export interface PlanItem {
  item_id: string;
  position: number;
  subskills: string[];
  block: PlanBlockType;
  badge: PlanItemBadge;
  expected_minutes: number;
  difficulty_elo: number;
  priority_value: number;
  mandatory: boolean;
  completed: boolean;
  is_hard_prereq: boolean;
}

export interface PlanDay {
  local_date: string;
  day_number: number;
  phase: "sprint" | "maintenance";
  planned_minutes: number;
  completed_minutes: number;
  throttle_percent: number;
  is_recovery_day: boolean;
  blocks: Record<PlanBlockType, number>;
  items: PlanItem[];
  closed: boolean;
  slipped: boolean;
  pull_forward_count: number;
}

export interface PlanHint {
  id: string;
  subskill_id: string;
  priority_multiplier: number;
  expires_at: number;
  reason: string;
}

export type BridgeTriggerType =
  | "LOW_INVENTORY"
  | "MATERIAL_EXHAUSTED"
  | "LEVEL_BELOW_FLOOR"
  | "ANOMALOUS_PROFILE"
  | "UNCOVERED_TOPIC";

export interface BridgeRequest {
  prompt_id: string;
  trigger: BridgeTriggerType;
  scope: string;
  status: "open" | "imported" | "dismissed";
  created_at: number;
  expires_at: number;
  dismissed_at: number | null;
}

export interface EngineConfig {
  track_id: string;
  sprint_days: number;
  sprint_daily_minutes: number;
  maintenance_daily_minutes: number;
  timezone: string;
  rollover_hour: number;
  target_language: "python" | "cpp" | "java" | "go";
}

export interface EngineState {
  state_version: number;
  engine_version: string;
  created_at: number;
  config: EngineConfig;
  skills: Record<string, SubSkillState>;
  cards: Record<string, FsrsCardState>;
  attempts: AttemptEvent[];
  seen_item_ids: string[];
  probe_queue: ProbeQueueItem[];
  pair_probe_timestamps: Record<string, number>;
  subskill_probe_timestamps: Record<string, number>;
  daily_probe_counts: Record<string, number>;
  plan_days: Record<string, PlanDay>;
  carry_over_items: PlanItem[];
  consecutive_slips: number;
  throttle_percent: number;
  sprint_day_counter: number;
  last_active_local_date: string | null;
  plan_hints: PlanHint[];
  bridge_requests: BridgeRequest[];
  decisions: EngineDecision[];
}

export interface EngineParams {
  dag: SkillDag;
  request_retention?: number;
}
