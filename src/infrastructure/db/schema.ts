import {
  bigint,
  bigserial,
  boolean,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});
import type {
  FailureTag,
  FsrsCardPhase,
  PlanBlockType,
  PlanHint,
  PlanItem,
  ProbeQueueItem,
  VerificationState,
} from "@/domain/types";

export const schemaMigrations = pgTable("schema_migrations", {
  version: text("version").primaryKey(),
  appliedAt: bigint("applied_at", { mode: "number" }).notNull(),
});

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  targetLanguage: text("target_language").notNull().default("python"),
  trackId: text("track_id").notNull().default("systems-backend"),
  loopProfileId: text("loop_profile_id").notNull().default("standard-swe-loop"),
  sprintDays: integer("sprint_days").notNull().default(15),
  sprintDailyMinutes: integer("sprint_daily_minutes").notNull().default(120),
  maintenanceDailyMinutes: integer("maintenance_daily_minutes").notNull().default(60),
  timezone: text("timezone").notNull().default("UTC"),
  rolloverHour: integer("rollover_hour").notNull().default(4),
  leetcodeUsername: text("leetcode_username"),
  onboardingCompleted: boolean("onboarding_completed").notNull().default(false),
  emailVerifiedAt: bigint("email_verified_at", { mode: "number" }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    csrfToken: text("csrf_token").notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    lastSeenAt: bigint("last_seen_at", { mode: "number" }).notNull(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    absoluteExpiresAt: bigint("absolute_expires_at", { mode: "number" }).notNull(),
    revokedAt: bigint("revoked_at", { mode: "number" }),
  },
  (t) => [
    index("sessions_user_id_idx").on(t.userId),
    index("sessions_expires_at_idx").on(t.expiresAt),
  ],
);

export const rateLimitCounters = pgTable(
  "rate_limit_counters",
  {
    key: text("key").primaryKey(),
    failures: integer("failures").notNull().default(0),
    windowStartMs: bigint("window_start_ms", { mode: "number" }).notNull(),
    blockedUntilMs: bigint("blocked_until_ms", { mode: "number" }).notNull().default(0),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [index("rate_limit_counters_updated_at_idx").on(t.updatedAt)],
);

export const telemetryEvents = pgTable(
  "telemetry_events",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    eventSeq: integer("event_seq").notNull(),
    clientEventId: text("client_event_id").notNull(),
    eventType: text("event_type").notNull(),
    payloadJson: jsonb("payload_json").$type<Record<string, unknown>>().notNull(),
    engineVersion: text("engine_version").notNull(),
    occurredAt: bigint("occurred_at", { mode: "number" }).notNull(),
    recordedAt: bigint("recorded_at", { mode: "number" }).notNull(),
  },
  (t) => [
    uniqueIndex("telemetry_user_seq_idx").on(t.userId, t.eventSeq),
    uniqueIndex("telemetry_user_client_id_idx").on(t.userId, t.clientEventId),
    index("telemetry_user_type_idx").on(t.userId, t.eventType),
  ],
);

export const skillState = pgTable(
  "skill_state",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    subskillId: text("subskill_id").notNull(),
    elo: doublePrecision("elo").notNull(),
    sigma: doublePrecision("sigma").notNull(),
    pMastery: doublePrecision("p_mastery").notNull(),
    distinctArchetypes: jsonb("distinct_archetypes").$type<string[]>().notNull(),
    seenArchetypes: jsonb("seen_archetypes").$type<string[]>().notNull(),
    countedSolves: integer("counted_solves").notNull(),
    assistedSolves: integer("assisted_solves").notNull(),
    earliestCountedSolveAt: bigint("earliest_counted_solve_at", { mode: "number" }),
    latestCountedSolveAt: bigint("latest_counted_solve_at", { mode: "number" }),
    lastEvidenceAt: bigint("last_evidence_at", { mode: "number" }),
    consecutiveEasyFails: integer("consecutive_easy_fails").notNull(),
    verificationState: text("verification_state").$type<VerificationState>().notNull(),
    skillRetrievability: doublePrecision("skill_retrievability").notNull(),
    remedialFlagged: boolean("remedial_flagged").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.subskillId] })],
);

export const itemState = pgTable(
  "item_state",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    subskills: jsonb("subskills").$type<string[]>().notNull(),
    stability: doublePrecision("stability").notNull(),
    difficulty: doublePrecision("difficulty").notNull(),
    elapsedDays: integer("elapsed_days").notNull(),
    scheduledDays: integer("scheduled_days").notNull(),
    reps: integer("reps").notNull(),
    lapses: integer("lapses").notNull(),
    state: text("state").$type<FsrsCardPhase>().notNull(),
    lastReviewMs: bigint("last_review_ms", { mode: "number" }),
    dueMs: bigint("due_ms", { mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.itemId] }),
    index("item_state_user_due_idx").on(t.userId, t.dueMs),
  ],
);

export const planDays = pgTable(
  "plan_days",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    localDate: text("local_date").notNull(),
    dayNumber: integer("day_number").notNull(),
    phase: text("phase").$type<"sprint" | "maintenance">().notNull(),
    plannedMinutes: integer("planned_minutes").notNull(),
    completedMinutes: integer("completed_minutes").notNull(),
    throttlePercent: integer("throttle_percent").notNull(),
    isRecoveryDay: boolean("is_recovery_day").notNull(),
    blocksJson: jsonb("blocks_json").$type<Record<PlanBlockType, number>>().notNull(),
    itemsJson: jsonb("items_json").$type<PlanItem[]>().notNull(),
    closed: boolean("closed").notNull(),
    slipped: boolean("slipped").notNull(),
    pullForwardCount: integer("pull_forward_count").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.localDate] })],
);

export const profileSnapshot = pgTable("profile_snapshot", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  stateVersion: integer("state_version").notNull(),
  engineVersion: text("engine_version").notNull(),
  consecutiveSlips: integer("consecutive_slips").notNull(),
  throttlePercent: integer("throttle_percent").notNull(),
  sprintDayCounter: integer("sprint_day_counter").notNull(),
  lastActiveLocalDate: text("last_active_local_date"),
  carryOverJson: jsonb("carry_over_json").$type<PlanItem[]>().notNull(),
  probeQueueJson: jsonb("probe_queue_json").$type<ProbeQueueItem[]>().notNull(),
  pairProbeTimestampsJson: jsonb("pair_probe_timestamps_json")
    .$type<Record<string, number>>()
    .notNull(),
  subskillProbeTimestampsJson: jsonb("subskill_probe_timestamps_json")
    .$type<Record<string, number>>()
    .notNull(),
  dailyProbeCountsJson: jsonb("daily_probe_counts_json").$type<Record<string, number>>().notNull(),
  planHintsJson: jsonb("plan_hints_json").$type<PlanHint[]>().notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export const engineDecisions = pgTable(
  "engine_decisions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    timestamp: bigint("timestamp", { mode: "number" }).notNull(),
    triggerEventId: text("trigger_event_id").notNull(),
    ruleName: text("rule_name").notNull(),
    inputsJson: jsonb("inputs_json").$type<Record<string, unknown>>().notNull(),
    actionTaken: text("action_taken").notNull(),
    explanation: text("explanation").notNull(),
    engineVersion: text("engine_version").notNull(),
  },
  (t) => [uniqueIndex("engine_decisions_user_seq_uidx").on(t.userId, t.seq)],
);

export const bridgeRequests = pgTable(
  "bridge_requests",
  {
    promptId: text("prompt_id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    trigger: text("trigger").notNull(),
    scope: text("scope").notNull(),
    status: text("status").$type<"open" | "imported" | "dismissed">().notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    dismissedAt: bigint("dismissed_at", { mode: "number" }),
  },
  (t) => [index("bridge_requests_user_idx").on(t.userId)],
);

export const userContentNodes = pgTable(
  "user_content_nodes",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    nodeId: text("node_id").notNull(),
    name: text("name").notNull(),
    domain: text("domain").$type<"dsa" | "sql" | "core_cs">().notNull(),
    category: text("category").notNull(),
    prerequisites: jsonb("prerequisites").$type<string[]>().notNull(),
    aliases: jsonb("aliases").$type<string[]>().notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.nodeId] })],
);

export const userContentEdges = pgTable(
  "user_content_edges",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fromPrereqId: text("from_prereq_id").notNull(),
    toNodeId: text("to_node_id").notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.fromPrereqId, t.toNodeId] })],
);

export const userContentItems = pgTable(
  "user_content_items",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    domain: text("domain").$type<"dsa" | "sql" | "core_cs">().notNull(),
    title: text("title").notNull(),
    url: text("url"),
    subskills: jsonb("subskills").$type<string[]>().notNull(),
    archetype: text("archetype").notNull(),
    difficultyElo: integer("difficulty_elo").notNull(),
    parMinutes: integer("par_minutes").notNull(),
    tags: jsonb("tags").$type<FailureTag[] | string[]>().notNull(),
    notes: text("notes"),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.itemId] })],
);

export const userContentCards = pgTable(
  "user_content_cards",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cardId: text("card_id").notNull(),
    subskillId: text("subskill_id").notNull(),
    prompt: text("prompt").notNull(),
    answer: text("answer").notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.cardId] })],
);

export const flaggedItems = pgTable(
  "flagged_items",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    reason: text("reason").notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.itemId] })],
);

export const timerSessions = pgTable(
  "timer_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    currentPhase: text("current_phase").$type<"think" | "code" | "debug" | "done">().notNull(),
    phaseStartedAt: bigint("phase_started_at", { mode: "number" }).notNull(),
    pausedAt: bigint("paused_at", { mode: "number" }),
    accumulatedThinkMs: integer("accumulated_think_ms").notNull().default(0),
    accumulatedCodeMs: integer("accumulated_code_ms").notNull().default(0),
    accumulatedDebugMs: integer("accumulated_debug_ms").notNull().default(0),
    lastActivityAt: bigint("last_activity_at", { mode: "number" }).notNull(),
    idleGapCount: integer("idle_gap_count").notNull().default(0),
    completedAt: bigint("completed_at", { mode: "number" }),
  },
  (t) => [
    index("timer_sessions_user_id_idx").on(t.userId, t.id),
    index("timer_sessions_user_item_idx").on(t.userId, t.itemId),
  ],
);

export const userEngineStateV3 = pgTable("user_engine_state_v3", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  stateVersion: integer("state_version").notNull().default(1),
  skillBlob3840b: bytea("skill_blob_3840b").notNull(),
  mlWeightsBlob: bytea("ml_weights_blob").notNull(),
  streakDays: smallint("streak_days").notNull().default(0),
  confirmedCount: smallint("confirmed_count").notNull().default(0),
  overallMasteryBp: smallint("overall_mastery_bp").notNull().default(0),
  startingFloorBand: smallint("starting_floor_band").notNull().default(2),
  explanationDepth: smallint("explanation_depth").notNull().default(1),
  targetCompanyCode: smallint("target_company_code").notNull().default(0),
  todayPlanCompact: jsonb("today_plan_compact").$type<Record<string, unknown>>().notNull(),
  recentFailuresTop8: jsonb("recent_failures_top8").$type<Record<string, unknown>>().notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export const attemptLedgerV3 = pgTable(
  "attempt_ledger_v3",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    clientEventId: text("client_event_id").notNull(),
    nodeSlot: smallint("node_slot").notNull(),
    itemHash: integer("item_hash").notNull(),
    outcomeFlags: smallint("outcome_flags").notNull(),
    elapsedSec: smallint("elapsed_sec").notNull(),
    prePredBp: smallint("pre_pred_bp").notNull(),
    occurredAt: bigint("occurred_at", { mode: "number" }).notNull(),
  },
  (t) => [
    uniqueIndex("attempt_ledger_v3_user_event_idx").on(t.userId, t.clientEventId),
    index("idx_attempt_ledger_user_time").on(t.userId, t.occurredAt),
  ],
);

export const userEntitlements = pgTable(
  "user_entitlements",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    tier: text("tier").notNull().default("starter"),
    status: text("status").notNull().default("active"),
    billingRail: text("billing_rail").notNull().default("none"),
    billingCycle: text("billing_cycle").notNull().default("none"),
    currency: text("currency").notNull().default("INR"),
    providerCustomerId: text("provider_customer_id"),
    providerSubscriptionId: text("provider_subscription_id"),
    currentPeriodStart: bigint("current_period_start", { mode: "number" }),
    currentPeriodEnd: bigint("current_period_end", { mode: "number" }),
    gracePeriodEndsAt: bigint("grace_period_ends_at", { mode: "number" }),
    // Signup trial (14 days of Pro, no card). Stored here rather than in a cookie so it
    // cannot be re-earned by clearing a browser; trial_consumed_at is never cleared.
    trialStartedAt: bigint("trial_started_at", { mode: "number" }),
    trialEndsAt: bigint("trial_ends_at", { mode: "number" }),
    trialConsumedAt: bigint("trial_consumed_at", { mode: "number" }),
    aiGenerationsUsed: integer("ai_generations_used").notNull().default(0),
    aiGenerationsLimit: integer("ai_generations_limit").notNull().default(0),
    choppedPromptsUsed: integer("chopped_prompts_used").notNull().default(0),
    quotaPeriodKey: text("quota_period_key").notNull().default(""),
    drillsToday: integer("drills_today").notNull().default(0),
    drillsResetDate: text("drills_reset_date").notNull().default(""),
    remoteRunsToday: integer("remote_runs_today").notNull().default(0),
    remoteRunsResetDate: text("remote_runs_reset_date").notNull().default(""),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [index("idx_user_entitlements_tier_status").on(t.tier, t.status)],
);

export const paymentWebhookEvents = pgTable(
  "payment_webhook_events",
  {
    eventId: text("event_id").primaryKey(),
    provider: text("provider").notNull(),
    eventType: text("event_type").notNull(),
    payloadSha256: text("payload_sha256").notNull(),
    userId: text("user_id"),
    processedAt: bigint("processed_at", { mode: "number" }).notNull(),
  },
  (t) => [index("idx_payment_webhook_provider_time").on(t.provider, t.processedAt)],
);

export const billingInvoices = pgTable(
  "billing_invoices",
  {
    invoiceId: text("invoice_id").primaryKey(),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    provider: text("provider").notNull(),
    providerPaymentId: text("provider_payment_id").notNull(),
    tier: text("tier").notNull(),
    billingCycle: text("billing_cycle").notNull(),
    currency: text("currency").notNull(),
    subtotalMinor: integer("subtotal_minor").notNull(),
    gstMinor: integer("gst_minor").notNull().default(0),
    totalMinor: integer("total_minor").notNull(),
    sacCode: text("sac_code").notNull().default("999293"),
    buyerGstin: text("buyer_gstin"),
    status: text("status").notNull().default("paid"),
    issuedAt: bigint("issued_at", { mode: "number" }).notNull(),
  },
  (t) => [
    index("idx_billing_invoices_user_issued").on(t.userId, t.issuedAt),
    uniqueIndex("idx_billing_invoices_provider_payment_uidx").on(t.provider, t.providerPaymentId),
  ],
);

export const authTokens = pgTable(
  "auth_tokens",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: text("purpose").$type<"password_reset" | "email_verify">().notNull(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    usedAt: bigint("used_at", { mode: "number" }),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [index("idx_auth_tokens_user_purpose").on(t.userId, t.purpose)],
);

export const judgeSubmissions = pgTable(
  "judge_submissions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    language: text("language").notNull(),
    verdict: text("verdict").notNull(),
    passedCases: integer("passed_cases").notNull().default(0),
    totalCases: integer("total_cases").notNull().default(0),
    runtimeMs: integer("runtime_ms").notNull().default(0),
    hintsUsed: integer("hints_used").notNull().default(0),
    timed: boolean("timed").notNull().default(false),
    timerSessionId: text("timer_session_id"),
    codeSha256: text("code_sha256").notNull().default(""),
    verified: boolean("verified").notNull().default(false),
    failureSummary: text("failure_summary"),
    attemptEventId: text("attempt_event_id"),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [index("idx_judge_submissions_user_item_created").on(t.userId, t.itemId, t.createdAt)],
);

// Quick lessons and XP (0014). Not read by the mastery engine.
export const gameEvents = pgTable(
  "game_events",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    ref: text("ref").notNull(),
    kind: text("kind").notNull(),
    questionId: text("question_id"),
    correct: boolean("correct"),
    xp: integer("xp").notNull(),
    dayKey: text("day_key").notNull(),
    occurredAt: bigint("occurred_at", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.ref] })],
);

export const lessonSessions = pgTable(
  "lesson_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mode: text("mode").$type<"skill" | "mix" | "rematch" | "lightning">().notNull(),
    skillId: text("skill_id"),
    questionIds: jsonb("question_ids").$type<string[]>().notNull(),
    answered: jsonb("answered").$type<Record<string, boolean>>().notNull(),
    combo: integer("combo").notNull().default(0),
    bestCombo: integer("best_combo").notNull().default(0),
    startedAt: bigint("started_at", { mode: "number" }).notNull(),
    completedAt: bigint("completed_at", { mode: "number" }),
  },
  (t) => [index("lesson_sessions_user_idx").on(t.userId, t.completedAt)],
);

export const gameProfile = pgTable("game_profile", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  dailyGoal: integer("daily_goal").notNull(),
});

// 10-Week Systems, C++ & Linux Refresher (0015). Separate from DAG mastery engine.
export const refresherState = pgTable("refresher_state", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  topicsJson: jsonb("topics_json").$type<Record<string, unknown>>().notNull().default({}),
  labsJson: jsonb("labs_json").$type<Record<string, unknown>>().notNull().default({}),
  dsaCountsJson: jsonb("dsa_counts_json").$type<Record<string, unknown>>().notNull().default({}),
  dailyLoopDay: text("daily_loop_day").notNull().default(""),
  dailyLoopStepsJson: jsonb("daily_loop_steps_json").$type<number[]>().notNull().default([]),
  tomorrowFirstTask: text("tomorrow_first_task").notNull().default(""),
  seededMisconceptions: boolean("seeded_misconceptions").notNull().default(false),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export const refresherMisconceptions = pgTable(
  "refresher_misconceptions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    moduleId: text("module_id").notNull(),
    topicId: text("topic_id"),
    thought: text("thought").notNull(),
    reality: text("reality").notNull(),
    fix: text("fix").notNull(),
    source: text("source").$type<"seed" | "manual" | "ai">().notNull().default("manual"),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [index("refresher_misconceptions_user_idx").on(t.userId, t.createdAt)],
);

export const refresherAiThreads = pgTable(
  "refresher_ai_threads",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mode: text("mode").notNull(),
    targetId: text("target_id").notNull(),
    promptSummary: text("prompt_summary").notNull(),
    responseJson: jsonb("response_json").$type<Record<string, unknown>>().notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [index("refresher_ai_threads_user_idx").on(t.userId, t.createdAt)],
);
