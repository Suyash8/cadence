import { forReplay } from "../replay-payload";
import {
  ENGINE_VERSION,
  getLocalDateKey,
  pullForwardFastTrack,
  type Clock,
  type EngineDecision,
  type PlanItem,
} from "@/domain/engine";
import type { ContentCatalogPort, IdGenerator } from "../ports/adapters";
import type { UnitOfWork } from "../ports/repositories";
import { allowedSubskillsForTier, type PlanTier } from "@/domain/engine/entitlements";
import { buildPlanForDate } from "./ensure-today-plan";
import { loadUserEngineStateTx, persistEngineStateToRepos } from "../state-helpers";

export interface PullForwardInput {
  userId: string;
  localDate?: string;
  sessionId?: string;
  clientEventId?: string;
}

export interface PullForwardOutput {
  alreadyPulled: boolean;
  localDate: string;
  pulledItems: PlanItem[];
  decisions: EngineDecision[];
}

export interface PullForwardOptions {
  /** Same tier scope the day's plan was built with, used when this path has to build one. */
  resolvePlanTier?: (userId: string) => Promise<PlanTier>;
}

export class PullForwardUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly catalog: ContentCatalogPort,
    private readonly clock: Clock,
    private readonly idGen: IdGenerator,
    private readonly options: PullForwardOptions = {},
  ) {}

  async execute(input: PullForwardInput): Promise<PullForwardOutput> {
    const nowMs = this.clock.nowMs();
    // Resolved before the transaction: the entitlement read uses the plain db handle, and a query on
    // it while a transaction is open waits for that transaction on a single-connection driver.
    const planTier = this.options.resolvePlanTier
      ? await this.options.resolvePlanTier(input.userId)
      : null;

    return this.uow.withTransaction(
      async (repos) => {
        const [userNodes, userEdges, userItems, flaggedRows] = await Promise.all([
          repos.userContent.listNodes(input.userId),
          repos.userContent.listEdges(input.userId),
          repos.userContent.listItems(input.userId),
          repos.userContent.listFlaggedItems(input.userId),
        ]);
        const dag = this.catalog.buildEffectiveDag(userNodes, userEdges);
        const effectiveItems = this.catalog.buildEffectiveItems(
          userItems,
          flaggedRows.map((f) => f.itemId),
        );

        const { profile, state } = await loadUserEngineStateTx(input.userId, repos, dag);
        const localDate =
          input.localDate ?? getLocalDateKey(nowMs, profile.timezone, profile.rollover_hour);
        const trackWeights = this.catalog.getTrackWeights(profile.track_id);

        let workingState = state;
        let existingPlan = state.plan_days[localDate];
        let planBuildDecisions: EngineDecision[] = [];
        let planWasBuilt = false;
        if (!existingPlan) {
          // Nothing to pull into yet. Build today's plan first (closing the last open day on the way
          // in), otherwise the pulled drills land nowhere and the caller gets items it cannot use.
          // Tier scope, the same one EnsureTodayPlan builds the day with. This path resolved the
          // tier and then never used it, so a Starter learner whose day had no plan yet could be
          // handed Pro-tier items by a pull-forward.
          const built = buildPlanForDate(
            state,
            dag,
            effectiveItems,
            trackWeights,
            localDate,
            { nowMs: () => nowMs },
            planTier ? allowedSubskillsForTier(dag, planTier) : undefined,
          );
          workingState = built.state;
          existingPlan = built.plan;
          planBuildDecisions = built.decisions;
          planWasBuilt = true;
          await repos.telemetry.appendEvent(input.userId, {
            id: this.idGen.nextId(),
            clientEventId: `ensure_plan:${localDate}`,
            eventType: "plan_build",
            payloadJson: {
              items: forReplay(effectiveItems),
              track_weights: trackWeights,
              local_date: localDate,
              reason: "ensure_today",
            },
            engineVersion: ENGINE_VERSION,
            occurredAt: nowMs,
            recordedAt: nowMs,
          });
        }
        if (existingPlan && existingPlan.pull_forward_count > 0) {
          return {
            alreadyPulled: true,
            localDate,
            pulledItems: existingPlan.items.filter((i) => i.badge === "FAST-TRACK"),
            decisions: [],
          };
        }

        const pullClientId = input.clientEventId ?? `pull_forward:${localDate}`;
        const existingByClient = await repos.telemetry.getEventByClientId(
          input.userId,
          pullClientId,
        );
        if (existingByClient) {
          return {
            alreadyPulled: true,
            localDate,
            pulledItems: existingPlan
              ? existingPlan.items.filter((i) => i.badge === "FAST-TRACK")
              : [],
            decisions: [],
          };
        }

        // The streak is a same-day signal: a session left open across the rollover must not
        // escalate today's plan on the strength of yesterday's fast solves.
        const isOnLocalDate = (a: { occurred_at: number }): boolean =>
          getLocalDateKey(a.occurred_at, profile.timezone, profile.rollover_hour) === localDate;
        const sessionAttempts = workingState.attempts.filter(
          (a) =>
            (input.sessionId === undefined || a.session_id === input.sessionId) && isOnLocalDate(a),
        );

        const pullRes = pullForwardFastTrack(
          workingState,
          dag,
          sessionAttempts,
          effectiveItems,
          trackWeights,
          localDate,
          { nowMs: () => nowMs },
        );

        if (pullRes.pulledItems.length === 0) {
          if (planWasBuilt) {
            // The day's plan is worth keeping even when no drill was pulled.
            await persistEngineStateToRepos(
              input.userId,
              repos,
              state,
              workingState,
              planBuildDecisions,
              nowMs,
            );
          }
          return {
            alreadyPulled: false,
            localDate,
            pulledItems: [],
            decisions: [],
          };
        }

        const pullAppend = await repos.telemetry.appendEvent(input.userId, {
          id: this.idGen.nextId(),
          clientEventId: pullClientId,
          eventType: "pull_forward",
          payloadJson: {
            session_attempts: sessionAttempts,
            reserve_items: effectiveItems,
            track_weights: trackWeights,
            local_date: localDate,
          },
          engineVersion: ENGINE_VERSION,
          occurredAt: nowMs,
          recordedAt: nowMs,
        });

        if (pullAppend.duplicate) {
          return {
            alreadyPulled: true,
            localDate,
            pulledItems: existingPlan
              ? existingPlan.items.filter((i) => i.badge === "FAST-TRACK")
              : [],
            decisions: [],
          };
        }

        await persistEngineStateToRepos(
          input.userId,
          repos,
          state,
          pullRes.state,
          [...planBuildDecisions, ...pullRes.decisions],
          nowMs,
        );

        return {
          alreadyPulled: false,
          localDate,
          pulledItems: pullRes.pulledItems,
          decisions: pullRes.decisions,
        };
      },
      { lockUserId: input.userId },
    );
  }
}
