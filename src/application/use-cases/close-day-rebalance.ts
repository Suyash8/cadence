import {
  ENGINE_VERSION,
  buildDailyPlan,
  closeDay,
  getLocalDateKey,
  type Clock,
  type EngineDecision,
  type PlanDay,
} from "@/domain/engine";

function incrementLocalDate(localDate: string): string {
  const parts = localDate.split("-").map(Number);
  let y = parts[0] ?? 1970;
  let m = parts[1] ?? 1;
  let d = parts[2] ?? 1;
  const isLeap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const dim = [0, 31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m] ?? 30;
  if (d < dim) {
    d += 1;
  } else {
    d = 1;
    if (m < 12) {
      m += 1;
    } else {
      m = 1;
      y += 1;
    }
  }
  const mm = m < 10 ? `0${m}` : `${m}`;
  const dd = d < 10 ? `0${d}` : `${d}`;
  return `${y}-${mm}-${dd}`;
}
import type { ContentCatalogPort, IdGenerator } from "../ports/adapters";
import type { UnitOfWork } from "../ports/repositories";
import { loadUserEngineStateTx, persistEngineStateToRepos } from "../state-helpers";

export interface CloseDayInput {
  userId: string;
  localDate?: string;
  buildNextDayPlan?: boolean;
  clientEventId?: string;
}

export interface CloseDayOutput {
  alreadyClosed: boolean;
  localDate: string;
  closedPlan: PlanDay | null;
  recoveryNeeded: boolean;
  nextDayPlan: PlanDay | null;
  decisions: EngineDecision[];
}

export class CloseDayRebalanceUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly catalog: ContentCatalogPort,
    private readonly clock: Clock,
    private readonly idGen: IdGenerator,
  ) {}

  async execute(input: CloseDayInput): Promise<CloseDayOutput> {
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
        if (existingPlan?.closed) {
          const nextDate = incrementLocalDate(localDate);
          return {
            alreadyClosed: true,
            localDate,
            closedPlan: existingPlan,
            recoveryNeeded: existingPlan.is_recovery_day,
            nextDayPlan: state.plan_days[nextDate] ?? null,
            decisions: [],
          };
        }

        const closeClientId = input.clientEventId ?? `day_close:${localDate}`;
        const existingByClient = await repos.telemetry.getEventByClientId(
          input.userId,
          closeClientId,
        );
        if (existingByClient) {
          const nextDate = incrementLocalDate(localDate);
          return {
            alreadyClosed: true,
            localDate,
            closedPlan: existingPlan ?? null,
            recoveryNeeded: existingPlan?.is_recovery_day ?? false,
            nextDayPlan: state.plan_days[nextDate] ?? null,
            decisions: [],
          };
        }

        const clockObj = { nowMs: () => nowMs };
        const closeRes = closeDay(state, dag, effectiveItems, trackWeights, localDate, clockObj);
        let nextState = closeRes.state;
        const allDecisions: EngineDecision[] = [...closeRes.decisions];

        const closeAppend = await repos.telemetry.appendEvent(input.userId, {
          id: this.idGen.nextId(),
          clientEventId: closeClientId,
          eventType: "day_close",
          payloadJson: {
            items: effectiveItems,
            track_weights: trackWeights,
            local_date: localDate,
          },
          engineVersion: ENGINE_VERSION,
          occurredAt: nowMs,
          recordedAt: nowMs,
        });

        if (closeAppend.duplicate) {
          const nextDate = incrementLocalDate(localDate);
          return {
            alreadyClosed: true,
            localDate,
            closedPlan: existingPlan ?? null,
            recoveryNeeded: existingPlan?.is_recovery_day ?? false,
            nextDayPlan: state.plan_days[nextDate] ?? null,
            decisions: [],
          };
        }

        let nextDayPlan: PlanDay | null = null;
        if (input.buildNextDayPlan !== false) {
          const nextDate = incrementLocalDate(localDate);
          if (!nextState.plan_days[nextDate]) {
            const nextPlanRes = buildDailyPlan(
              nextState,
              dag,
              effectiveItems,
              trackWeights,
              nextDate,
              clockObj,
              { is_recovery_day: closeRes.recoveryNeeded },
            );
            nextState = nextPlanRes.state;
            nextDayPlan = nextPlanRes.plan;
            allDecisions.push(...nextPlanRes.decisions);

            await repos.telemetry.appendEvent(input.userId, {
              id: this.idGen.nextId(),
              clientEventId: `${closeClientId}:next_plan:${nextDate}`,
              eventType: "plan_build",
              payloadJson: {
                items: effectiveItems,
                track_weights: trackWeights,
                local_date: nextDate,
                is_recovery_day: closeRes.recoveryNeeded,
              },
              engineVersion: ENGINE_VERSION,
              occurredAt: nowMs,
              recordedAt: nowMs,
            });
          } else {
            nextDayPlan = nextState.plan_days[nextDate] ?? null;
          }
        }

        await persistEngineStateToRepos(input.userId, repos, state, nextState, allDecisions, nowMs);

        return {
          alreadyClosed: false,
          localDate,
          closedPlan: closeRes.plan,
          recoveryNeeded: closeRes.recoveryNeeded,
          nextDayPlan,
          decisions: allDecisions,
        };
      },
      { lockUserId: input.userId },
    );
  }
}
