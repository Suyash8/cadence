import {
  ENGINE_VERSION,
  applyAttempt,
  getLocalDateKey,
  injectProbes,
  type AttemptEvent,
  type Clock,
  type EngineDecision,
  type EvidenceTier,
} from "@/domain/engine";
import type {
  ContentCatalogPort,
  DsaProblemRecord,
  IdGenerator,
  PlatformSyncAdapter,
} from "../ports/adapters";
import type { UnitOfWork } from "../ports/repositories";
import {
  loadUserEngineStateTx,
  markPlanItemCompleted,
  persistEngineStateToRepos,
} from "../state-helpers";
import { getTotalActiveTimerMs } from "./start-timer-phase";

export interface SyncPlatformInput {
  userId: string;
  username?: string;
  limit?: number;
}

export interface SyncedSubmissionItem {
  submissionId: string;
  slug: string;
  itemId: string;
  title: string;
  subskills: string[];
  tier: EvidenceTier;
}

export interface SyncPlatformOutput {
  synced: boolean;
  unavailable: boolean;
  reason?: string;
  username: string | null;
  newlySynced: SyncedSubmissionItem[];
  skippedDuplicates: number;
  unmatchedSlugs: string[];
  decisions: EngineDecision[];
}

export class SyncPlatformUseCase {
  private readonly slugMap: Map<string, DsaProblemRecord>;

  constructor(
    private readonly uow: UnitOfWork,
    private readonly catalog: ContentCatalogPort,
    private readonly platformAdapter: PlatformSyncAdapter,
    private readonly clock: Clock,
    private readonly idGen: IdGenerator,
  ) {
    this.slugMap = new Map(catalog.dsaProblems.map((p) => [p.slug, p]));
  }

  async execute(input: SyncPlatformInput): Promise<SyncPlatformOutput> {
    const profile = await this.uow.withTransaction(async (repos) =>
      repos.userData.getProfile(input.userId),
    );
    if (!profile) {
      throw new Error(`User "${input.userId}" not found.`);
    }

    const username = (input.username ?? profile.leetcode_username ?? "").trim();
    if (!username) {
      return {
        synced: false,
        unavailable: false,
        reason: "No LeetCode username configured.",
        username: null,
        newlySynced: [],
        skippedDuplicates: 0,
        unmatchedSlugs: [],
        decisions: [],
      };
    }

    // Network call strictly outside DB transaction (§5)
    const fetchResult = await this.platformAdapter.fetchRecentAccepted(username, input.limit ?? 20);
    if (!fetchResult.ok) {
      return {
        synced: false,
        unavailable: true,
        reason: fetchResult.reason,
        username,
        newlySynced: [],
        skippedDuplicates: 0,
        unmatchedSlugs: [],
        decisions: [],
      };
    }

    const nowMs = this.clock.nowMs();
    const chronological = [...fetchResult.submissions].sort(
      (a, b) => a.timestampSec - b.timestampSec || a.id.localeCompare(b.id),
    );

    return this.uow.withTransaction(
      async (repos) => {
        const [userNodes, userEdges] = await Promise.all([
          repos.userContent.listNodes(input.userId),
          repos.userContent.listEdges(input.userId),
        ]);
        const dag = this.catalog.buildEffectiveDag(userNodes, userEdges);
        const { state: initialState } = await loadUserEngineStateTx(input.userId, repos, dag);
        const todayLocalDate = getLocalDateKey(nowMs, profile.timezone, profile.rollover_hour);

        let currentState = initialState;
        const allDecisions: EngineDecision[] = [];
        const newlySynced: SyncedSubmissionItem[] = [];
        const unmatchedSlugs: string[] = [];
        const usedTimerIds = new Set<string>();
        let skippedDuplicates = 0;

        for (const sub of chronological) {
          const clientEventId = `lc_sync:${sub.titleSlug}:${sub.id}`;
          const dup = await repos.telemetry.getEventByClientId(input.userId, clientEventId);
          if (dup) {
            skippedDuplicates += 1;
            continue;
          }

          const matchedItem = this.slugMap.get(sub.titleSlug);
          if (!matchedItem) {
            unmatchedSlugs.push(sub.titleSlug);
            continue;
          }

          const occurredAt = sub.timestampSec > 0 ? sub.timestampSec * 1000 : nowMs;
          const TIMER_MATCH_WINDOW_MS = 24 * 60 * 60 * 1000;
          const itemTimers = await repos.timer.listSessionsByItem(input.userId, matchedItem.id);
          const activeOrCompletedTimer = itemTimers.find((t) => {
            if (usedTimerIds.has(t.id)) return false;
            const refMs = t.lastActivityAt || t.phaseStartedAt;
            return Math.abs(occurredAt - refMs) <= TIMER_MATCH_WINDOW_MS;
          });
          if (activeOrCompletedTimer) {
            usedTimerIds.add(activeOrCompletedTimer.id);
          }
          const hasTimer = activeOrCompletedTimer !== undefined;
          // External LeetCode handles are not ownership-verified (no OAuth/bio token),
          // so synced solves are recorded as self-reported T4 evidence and cannot confirm skills.
          const tier: EvidenceTier = "T4";
          const timerMinutes = activeOrCompletedTimer
            ? Math.max(1, getTotalActiveTimerMs(activeOrCompletedTimer) / 60_000)
            : matchedItem.par_minutes;

          const eventClock = { nowMs: () => occurredAt };
          const subLocalDate = getLocalDateKey(occurredAt, profile.timezone, profile.rollover_hour);

          const attemptEvent: AttemptEvent = {
            event_id: clientEventId,
            item_id: matchedItem.id,
            subskills: [...matchedItem.subskills],
            archetype: matchedItem.archetype,
            difficulty_elo: matchedItem.difficulty_elo,
            par_minutes: matchedItem.par_minutes,
            tier,
            solved: true,
            hints_used: 0,
            elapsed_minutes: hasTimer ? timerMinutes : matchedItem.par_minutes,
            timed: false,
            is_mcq: false,
            response_time_ms: null,
            median_response_time_ms: null,
            confidence: null,
            failure_tags: [],
            pattern_correct: true,
            tactic_arm: "leetcode_sync_self_reported",
            session_id: activeOrCompletedTimer?.id ?? null,
            session_elapsed_minutes: hasTimer ? timerMinutes : null,
            is_probe_attempt: false,
            occurred_at: occurredAt,
          };

          const attRes = applyAttempt(currentState, attemptEvent, { dag }, eventClock);
          currentState = attRes.state;
          allDecisions.push(...attRes.decisions);

          for (const s of attemptEvent.subskills) {
            const probeRes = injectProbes(currentState, dag, s, attemptEvent.event_id, eventClock);
            currentState = probeRes.state;
            allDecisions.push(...probeRes.decisions);
          }

          if (subLocalDate === todayLocalDate) {
            currentState = markPlanItemCompleted(
              currentState,
              matchedItem.id,
              todayLocalDate,
              false,
              attemptEvent.subskills,
            );
          }

          await repos.telemetry.appendEvent(input.userId, {
            id: this.idGen.nextId(),
            clientEventId,
            eventType: "leetcode_sync_ac",
            payloadJson: {
              slug: sub.titleSlug,
              submission_id: sub.id,
              attempt: attemptEvent,
              inject_probes_on_pass: true,
              local_date: subLocalDate === todayLocalDate ? todayLocalDate : null,
            },
            engineVersion: ENGINE_VERSION,
            occurredAt,
            recordedAt: nowMs,
          });

          newlySynced.push({
            submissionId: sub.id,
            slug: sub.titleSlug,
            itemId: matchedItem.id,
            title: matchedItem.title,
            subskills: [...matchedItem.subskills],
            tier,
          });
        }

        if (newlySynced.length > 0) {
          await persistEngineStateToRepos(
            input.userId,
            repos,
            initialState,
            currentState,
            allDecisions,
            nowMs,
          );
        }

        return {
          synced: true,
          unavailable: false,
          username: fetchResult.username,
          newlySynced,
          skippedDuplicates,
          unmatchedSlugs,
          decisions: allDecisions,
        };
      },
      { lockUserId: input.userId },
    );
  }
}
