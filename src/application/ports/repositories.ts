import type {
  BridgeRequest,
  EngineConfig,
  EngineDecision,
  FsrsCardState,
  PlanDay,
  PlanHint,
  PlanItem,
  ProbeQueueItem,
  SubSkillState,
  ValidatedContentBundle,
} from "@/domain/engine";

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

export interface TxRepositories {
  telemetry: {
    appendEvent(
      userId: string,
      input: AppendTelemetryInput,
    ): Promise<{ event: TelemetryEventRecord; duplicate: boolean }>;
    listEvents(userId: string): Promise<TelemetryEventRecord[]>;
    listRecentEvents(userId: string, limit: number): Promise<TelemetryEventRecord[]>;
    listRecentEventsOfTypes(
      userId: string,
      eventTypes: readonly TelemetryEventType[],
      limit: number,
    ): Promise<TelemetryEventRecord[]>;
    listEventsByType(
      userId: string,
      eventType: TelemetryEventType,
    ): Promise<TelemetryEventRecord[]>;
    getEventByClientId(userId: string, clientEventId: string): Promise<TelemetryEventRecord | null>;
  };
  skills: {
    getAllSkills(userId: string): Promise<SubSkillState[]>;
    upsertSkills(userId: string, skills: readonly SubSkillState[]): Promise<void>;
    replaceAllSkills(userId: string, skills: readonly SubSkillState[]): Promise<void>;
  };
  items: {
    getAllCards(userId: string): Promise<FsrsCardState[]>;
    upsertCards(userId: string, cards: readonly FsrsCardState[]): Promise<void>;
    replaceAllCards(userId: string, cards: readonly FsrsCardState[]): Promise<void>;
  };
  plans: {
    getPlanDay(userId: string, localDate: string): Promise<PlanDay | null>;
    /** Oldest first; `latest` keeps only that many of the newest days. */
    listPlanDays(userId: string, latest?: number): Promise<PlanDay[]>;
    upsertPlanDay(userId: string, plan: PlanDay): Promise<void>;
    replaceAllPlanDays(userId: string, plans: readonly PlanDay[]): Promise<void>;
  };
  snapshot: {
    getSnapshot(userId: string): Promise<ProfileSnapshotRecord | null>;
    upsertSnapshot(userId: string, snapshot: ProfileSnapshotRecord): Promise<void>;
  };
  decisions: {
    appendDecisions(userId: string, decisions: readonly EngineDecision[]): Promise<void>;
    listDecisions(userId: string, limit?: number): Promise<EngineDecision[]>;
    replaceAllDecisions(userId: string, decisions: readonly EngineDecision[]): Promise<void>;
  };
  bridge: {
    listRequests(userId: string): Promise<BridgeRequest[]>;
    getRequest(userId: string, promptId: string): Promise<BridgeRequest | null>;
    upsertRequest(userId: string, request: BridgeRequest): Promise<void>;
  };
  userContent: {
    listNodes(userId: string): Promise<UserContentNodeRecord[]>;
    listEdges(userId: string): Promise<UserContentEdgeRecord[]>;
    listItems(userId: string): Promise<UserContentItemRecord[]>;
    listCards(userId: string): Promise<UserContentCardRecord[]>;
    importBundle(userId: string, bundle: ValidatedContentBundle, nowMs: number): Promise<void>;
    flagItem(userId: string, itemId: string, reason: string, nowMs: number): Promise<void>;
    listFlaggedItems(userId: string): Promise<FlaggedItemRecord[]>;
  };
  timer: {
    getSession(userId: string, sessionId: string): Promise<TimerSessionRecord | null>;
    listActiveSessions(userId: string): Promise<TimerSessionRecord[]>;
    listSessionsByItem(userId: string, itemId: string): Promise<TimerSessionRecord[]>;
    upsertSession(userId: string, session: TimerSessionRecord): Promise<void>;
  };
  userData: {
    getProfile(userId: string): Promise<UserProfileRecord | null>;
    updateSettings(
      userId: string,
      patch: UserSettingsPatch,
      nowMs: number,
    ): Promise<UserProfileRecord | null>;
    exportAllUserData(userId: string, nowMs: number): Promise<ExportedUserData | null>;
    deleteAccount(userId: string): Promise<boolean>;
  };
}

export interface UnitOfWork {
  withTransaction<T>(
    fn: (repos: TxRepositories) => Promise<T>,
    options?: { lockUserId?: string },
  ): Promise<T>;
}
