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

export class PullForwardUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly catalog: ContentCatalogPort,
    private readonly clock: Clock,
    private readonly idGen: IdGenerator,
  ) {}

  async execute(input: PullForwardInput): Promise<PullForwardOutput> {
    const nowMs = this.clock.nowMs();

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

        const existingPlan = state.plan_days[localDate];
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

        const sessionAttempts = input.sessionId
          ? state.attempts.filter((a) => a.session_id === input.sessionId)
          : state.attempts.filter(
              (a) =>
                getLocalDateKey(a.occurred_at, profile.timezone, profile.rollover_hour) ===
                localDate,
            );

        const pullRes = pullForwardFastTrack(
          state,
          dag,
          sessionAttempts,
          effectiveItems,
          trackWeights,
          localDate,
          { nowMs: () => nowMs },
        );

        if (pullRes.pulledItems.length === 0) {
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
          pullRes.decisions,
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
