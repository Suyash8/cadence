import type {
  BridgeRequest,
  EngineConfig,
  EngineDecision,
  FsrsCardState,
  PlanBlockType,
  PlanDay,
  PlanHint,
  PlanItem,
  ProbeQueueItem,
  SubSkillState,
  ValidatedContentBundle,
} from "@/domain/engine";
import type { DrizzleDb } from "../db/client";

export type TelemetryEventType =
  | "attempt"
  | "diagnostic_seed"
  | "propagation"
  | "idle_growth"
  | "decay"
  | "plan_build"
  | "day_close"
  | "pull_forward"
  | "timer_phase"
  | "leetcode_sync_ac"
  | "bundle_import"
  | "config_updated"
  | "compensating";

export interface TelemetryEventRecord {
  id: string;
  userId: string;
  eventSeq: number;
  clientEventId: string;
  eventType: TelemetryEventType;
  payloadJson: Record<string, unknown>;
  engineVersion: string;
  occurredAt: number;
  recordedAt: number;
}

export interface AppendTelemetryInput {
  id: string;
  clientEventId: string;
  eventType: TelemetryEventType;
  payloadJson: Record<string, unknown>;
  engineVersion: string;
  occurredAt: number;
  recordedAt?: number;
}

export interface ProfileSnapshotRecord {
  userId: string;
  stateVersion: number;
  engineVersion: string;
  consecutiveSlips: number;
  throttlePercent: number;
  sprintDayCounter: number;
  lastActiveLocalDate: string | null;
  carryOver: PlanItem[];
  probeQueue: ProbeQueueItem[];
  pairProbeTimestamps: Record<string, number>;
  subskillProbeTimestamps: Record<string, number>;
  dailyProbeCounts: Record<string, number>;
  planHints: PlanHint[];
  updatedAt: number;
}

export interface UserProfileRecord extends EngineConfig {
  id: string;
  email: string;
  loop_profile_id: string;
  leetcode_username: string | null;
  onboarding_completed: boolean;
  created_at: number;
  updated_at: number;
}

export interface UserSettingsPatch {
  target_language?: EngineConfig["target_language"];
  track_id?: string;
  loop_profile_id?: string;
  sprint_days?: number;
  sprint_daily_minutes?: number;
  maintenance_daily_minutes?: number;
  timezone?: string;
  rollover_hour?: number;
  leetcode_username?: string | null;
  onboarding_completed?: boolean;
}

export interface TimerSessionRecord {
  id: string;
  userId: string;
  itemId: string;
  currentPhase: "think" | "code" | "debug" | "done";
  phaseStartedAt: number;
  pausedAt: number | null;
  accumulatedThinkMs: number;
  accumulatedCodeMs: number;
  accumulatedDebugMs: number;
  lastActivityAt: number;
  idleGapCount: number;
  completedAt: number | null;
}

export interface TelemetryRepository {
  appendEvent(
    userId: string,
    input: AppendTelemetryInput,
    tx?: DrizzleDb,
  ): Promise<{ event: TelemetryEventRecord; duplicate: boolean }>;
  listEvents(userId: string, tx?: DrizzleDb): Promise<TelemetryEventRecord[]>;
  listRecentEvents(userId: string, limit: number, tx?: DrizzleDb): Promise<TelemetryEventRecord[]>;
  listRecentEventsOfTypes(
    userId: string,
    eventTypes: readonly TelemetryEventType[],
    limit: number,
    tx?: DrizzleDb,
  ): Promise<TelemetryEventRecord[]>;
  listEventsByType(
    userId: string,
    eventType: TelemetryEventType,
    tx?: DrizzleDb,
  ): Promise<TelemetryEventRecord[]>;
  getEventByClientId(
    userId: string,
    clientEventId: string,
    tx?: DrizzleDb,
  ): Promise<TelemetryEventRecord | null>;
}

export interface SkillsRepository {
  getAllSkills(userId: string, tx?: DrizzleDb): Promise<SubSkillState[]>;
  upsertSkills(userId: string, skills: readonly SubSkillState[], tx?: DrizzleDb): Promise<void>;
  replaceAllSkills(userId: string, skills: readonly SubSkillState[], tx?: DrizzleDb): Promise<void>;
}

export interface ItemsRepository {
  getAllCards(userId: string, tx?: DrizzleDb): Promise<FsrsCardState[]>;
  upsertCards(userId: string, cards: readonly FsrsCardState[], tx?: DrizzleDb): Promise<void>;
  replaceAllCards(userId: string, cards: readonly FsrsCardState[], tx?: DrizzleDb): Promise<void>;
}

export interface PlansRepository {
  getPlanDay(userId: string, localDate: string, tx?: DrizzleDb): Promise<PlanDay | null>;
  listPlanDays(userId: string, tx?: DrizzleDb, latest?: number): Promise<PlanDay[]>;
  upsertPlanDay(userId: string, plan: PlanDay, tx?: DrizzleDb): Promise<void>;
  replaceAllPlanDays(userId: string, plans: readonly PlanDay[], tx?: DrizzleDb): Promise<void>;
}

export interface SnapshotRepository {
  getSnapshot(userId: string, tx?: DrizzleDb): Promise<ProfileSnapshotRecord | null>;
  upsertSnapshot(userId: string, snapshot: ProfileSnapshotRecord, tx?: DrizzleDb): Promise<void>;
}

export interface DecisionsRepository {
  appendDecisions(
    userId: string,
    decisions: readonly EngineDecision[],
    tx?: DrizzleDb,
  ): Promise<void>;
  listDecisions(userId: string, limit?: number, tx?: DrizzleDb): Promise<EngineDecision[]>;
  replaceAllDecisions(
    userId: string,
    decisions: readonly EngineDecision[],
    tx?: DrizzleDb,
  ): Promise<void>;
}

export interface BridgeRepository {
  listRequests(userId: string, tx?: DrizzleDb): Promise<BridgeRequest[]>;
  getRequest(userId: string, promptId: string, tx?: DrizzleDb): Promise<BridgeRequest | null>;
  upsertRequest(userId: string, request: BridgeRequest, tx?: DrizzleDb): Promise<void>;
}

export interface UserContentNodeRecord {
  nodeId: string;
  name: string;
  domain: "dsa" | "sql" | "core_cs";
  category: string;
  prerequisites: string[];
  aliases: string[];
  createdAt: number;
}

export interface UserContentEdgeRecord {
  fromPrereqId: string;
  toNodeId: string;
  createdAt: number;
}

export interface UserContentItemRecord {
  itemId: string;
  domain: "dsa" | "sql" | "core_cs";
  title: string;
  url: string | null;
  subskills: string[];
  archetype: string;
  difficultyElo: number;
  parMinutes: number;
  tags: string[];
  notes: string | null;
  createdAt: number;
}

export interface UserContentCardRecord {
  cardId: string;
  subskillId: string;
  prompt: string;
  answer: string;
  createdAt: number;
}

export interface FlaggedItemRecord {
  itemId: string;
  reason: string;
  createdAt: number;
}

export interface UserContentRepository {
  listNodes(userId: string, tx?: DrizzleDb): Promise<UserContentNodeRecord[]>;
  listEdges(userId: string, tx?: DrizzleDb): Promise<UserContentEdgeRecord[]>;
  listItems(userId: string, tx?: DrizzleDb): Promise<UserContentItemRecord[]>;
  listCards(userId: string, tx?: DrizzleDb): Promise<UserContentCardRecord[]>;
  importBundle(
    userId: string,
    bundle: ValidatedContentBundle,
    nowMs: number,
    tx?: DrizzleDb,
  ): Promise<void>;
  flagItem(
    userId: string,
    itemId: string,
    reason: string,
    nowMs: number,
    tx?: DrizzleDb,
  ): Promise<void>;
  listFlaggedItems(userId: string, tx?: DrizzleDb): Promise<FlaggedItemRecord[]>;
}

export interface TimerRepository {
  getSession(userId: string, sessionId: string, tx?: DrizzleDb): Promise<TimerSessionRecord | null>;
  listActiveSessions(userId: string, tx?: DrizzleDb): Promise<TimerSessionRecord[]>;
  listSessionsByItem(userId: string, itemId: string, tx?: DrizzleDb): Promise<TimerSessionRecord[]>;
  upsertSession(userId: string, session: TimerSessionRecord, tx?: DrizzleDb): Promise<void>;
}

export interface ExportedUserData {
  exported_at: number;
  profile: UserProfileRecord;
  telemetry_events: TelemetryEventRecord[];
  skills: SubSkillState[];
  item_cards: FsrsCardState[];
  plan_days: PlanDay[];
  snapshot: ProfileSnapshotRecord | null;
  decisions: EngineDecision[];
  bridge_requests: BridgeRequest[];
  user_content: {
    nodes: UserContentNodeRecord[];
    edges: UserContentEdgeRecord[];
    items: UserContentItemRecord[];
    cards: UserContentCardRecord[];
    flagged_items: FlaggedItemRecord[];
  };
  timer_sessions: TimerSessionRecord[];
}

export interface UserDataRepository {
  getProfile(userId: string, tx?: DrizzleDb): Promise<UserProfileRecord | null>;
  updateSettings(
    userId: string,
    patch: UserSettingsPatch,
    nowMs: number,
    tx?: DrizzleDb,
  ): Promise<UserProfileRecord | null>;
  exportAllUserData(
    userId: string,
    nowMs: number,
    tx?: DrizzleDb,
  ): Promise<ExportedUserData | null>;
  deleteAccount(userId: string, tx?: DrizzleDb): Promise<boolean>;
}

export interface PerUserRepositories {
  telemetry: TelemetryRepository;
  skills: SkillsRepository;
  items: ItemsRepository;
  plans: PlansRepository;
  snapshot: SnapshotRepository;
  decisions: DecisionsRepository;
  bridge: BridgeRepository;
  userContent: UserContentRepository;
  timer: TimerRepository;
  userData: UserDataRepository;
}

export type PlanBlocksMap = Record<PlanBlockType, number>;
