import { forReplay } from "../replay-payload";
import {
  ENGINE_VERSION,
  buildDailyPlan,
  closeDay,
  getLocalDateKey,
  type Clock,
  type ContentItemMeta,
  type EngineDecision,
  type EngineState,
  type PlanDay,
  type SkillDag,
} from "@/domain/engine";
import { allowedSubskillsForTier, type PlanTier } from "@/domain/engine/entitlements";
import type { ContentCatalogPort, IdGenerator } from "../ports/adapters";
import type { UnitOfWork, UserProfileRecord } from "../ports/repositories";
import { loadUserEngineStateTx, persistEngineStateToRepos } from "../state-helpers";

export interface BuildPlanForDateResult {
  state: EngineState;
  plan: PlanDay;
  closedPriorDates: string[];
  decisions: EngineDecision[];
}

/**
 * Builds the plan for `localDate`, first closing every earlier plan that is still open so slip
 * accounting, throttle restore and idle-gap recovery still happen on the way in. Pure: no I/O, so
 * both the ensure-today path and the pull-forward path share it.
 *
 * Every unclosed planned day is closed, not just the last one: each of those days asked for work
 * and got none, and the slip count is what drives the throttle that keeps the first day back
 * survivable. A day with no plan is not closed - it was never asked for. A day that is already
 * closed is skipped, so a day the learner closed themselves never slips twice.
 */
export function buildPlanForDate(
  state: EngineState,
  dag: SkillDag,
  items: readonly ContentItemMeta[],
  trackWeights: Record<string, number>,
  localDate: string,
  clock: Clock,
  allowedSubskills?: ReadonlySet<string>,
): BuildPlanForDateResult {
  const decisions: EngineDecision[] = [];
  let next = state;
  const closedPriorDates: string[] = [];

  const openPriorDates = Object.keys(next.plan_days)
    .filter((date) => date < localDate && !next.plan_days[date]!.closed)
    .sort();
  for (const priorDate of openPriorDates) {
    const closeRes = closeDay(next, dag, items, trackWeights, priorDate, clock);
    next = closeRes.state;
    decisions.push(...closeRes.decisions);
    if (closeRes.plan) {
      closedPriorDates.push(priorDate);
    }
  }

  // Recovery is detected by buildDailyPlan from last_active_local_date, which closeDay has just
  // advanced to the closed date, so the gap is measured the same way an explicit close-day would.
  const planRes = buildDailyPlan(
    next,
    dag,
    items,
    trackWeights,
    localDate,
    clock,
    allowedSubskills ? { allowed_subskills: allowedSubskills } : {},
  );
  decisions.push(...planRes.decisions);

  return { state: planRes.state, plan: planRes.plan, closedPriorDates, decisions };
}

export interface EnsureTodayPlanInput {
  userId: string;
  localDate?: string;
}

export interface EnsureTodayPlanOutput {
  built: boolean;
  localDate: string;
  plan: PlanDay | null;
  closedPriorDates: string[];
}

export interface EnsureTodayPlanOptions {
  /**
   * The user's plan tier, so a plan is never built from nodes the learner cannot open. Required:
   * the diagnostic's first plan has always been tier-scoped, and every later day has to match it.
   */
  resolvePlanTier: (userId: string) => Promise<PlanTier>;
  /**
   * Called after a plan is built and persisted, so the caller can refresh its compact projection
   * without the application layer depending on the projection's storage.
   */
  onPlanBuilt?: (args: {
    userId: string;
    profile: UserProfileRecord;
    state: EngineState;
    nowMs: number;
  }) => Promise<void>;
}

/**
 * Makes sure the current local date has a plan. Until this existed a plan was only ever built at
 * onboarding and inside close-day, and nothing in the client closes a day, so the workspace ran out
 * of plan one day after signup.
 */
export class EnsureTodayPlanUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly catalog: ContentCatalogPort,
    private readonly clock: Clock,
    private readonly idGen: IdGenerator,
    private readonly options: EnsureTodayPlanOptions,
  ) {}

  /**
   * Rebuilds the current local date's plan from the current config, keeping whatever the learner
   * has already completed. Used when a setting that shapes the plan changes, so the screen and the
   * setting do not disagree until tomorrow. A closed day is never rebuilt.
   */
  async rebuildToday(input: {
    userId: string;
  }): Promise<{ rebuilt: boolean; plan: PlanDay | null }> {
    const nowMs = this.clock.nowMs();
    const planTier = await this.options.resolvePlanTier(input.userId);
    const result = await this.uow.withTransaction(
      async (repos) => {
        const profile = await repos.userData.getProfile(input.userId);
        if (!profile) {
          throw new Error(`User "${input.userId}" not found.`);
        }
        const localDate = getLocalDateKey(nowMs, profile.timezone, profile.rollover_hour);
        const existing = await repos.plans.getPlanDay(input.userId, localDate);
        if (existing?.closed) {
          return { rebuilt: false, plan: existing, profile, state: null };
        }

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
        const { profile: loaded, state } = await loadUserEngineStateTx(input.userId, repos, dag);
        const trackWeights = this.catalog.getTrackWeights(loaded.track_id);
        const built = buildDailyPlan(
          state,
          dag,
          effectiveItems,
          trackWeights,
          localDate,
          { nowMs: () => nowMs },
          { allowed_subskills: allowedSubskillsForTier(dag, planTier) },
        );

        await repos.telemetry.appendEvent(input.userId, {
          id: this.idGen.nextId(),
          clientEventId: `rebuild_plan:${localDate}:${this.idGen.nextId()}`,
          eventType: "plan_build",
          payloadJson: {
            items: forReplay(effectiveItems),
            track_weights: trackWeights,
            local_date: localDate,
            reason: "settings_changed",
          },
          engineVersion: ENGINE_VERSION,
          occurredAt: nowMs,
          recordedAt: nowMs,
        });
        await persistEngineStateToRepos(
          input.userId,
          repos,
          state,
          built.state,
          built.decisions,
          nowMs,
        );

        return { rebuilt: true, plan: built.plan, profile: loaded, state: built.state };
      },
      { lockUserId: input.userId },
    );

    if (result.rebuilt && this.options.onPlanBuilt && result.state) {
      await this.options.onPlanBuilt({
        userId: input.userId,
        profile: result.profile,
        state: result.state,
        nowMs,
      });
    }
    return { rebuilt: result.rebuilt, plan: result.plan };
  }

  async execute(input: EnsureTodayPlanInput): Promise<EnsureTodayPlanOutput> {
    const nowMs = this.clock.nowMs();

    // Cheap path: one profile read and one indexed plan read when the day is already planned.
    const preflight = await this.uow.withTransaction(async (repos) => {
      const profile = await repos.userData.getProfile(input.userId);
      if (!profile) {
        throw new Error(`User "${input.userId}" not found.`);
      }
      const localDate =
        input.localDate ?? getLocalDateKey(nowMs, profile.timezone, profile.rollover_hour);
      const plan = await repos.plans.getPlanDay(input.userId, localDate);
      return { profile, localDate, plan };
    });
    if (preflight.plan) {
      return {
        built: false,
        localDate: preflight.localDate,
        plan: preflight.plan,
        closedPriorDates: [],
      };
    }
    if (!preflight.profile.onboarding_completed) {
      return { built: false, localDate: preflight.localDate, plan: null, closedPriorDates: [] };
    }

    const localDate = preflight.localDate;
    // Resolved outside the transaction: the entitlement read uses the plain db handle, and a query
    // on it while a transaction is open waits for that transaction on a single-connection driver.
    const planTier = await this.options.resolvePlanTier(input.userId);
    const result = await this.uow.withTransaction(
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

        const alreadyPlanned = state.plan_days[localDate];
        if (alreadyPlanned) {
          return { built: false, plan: alreadyPlanned, closedPriorDates: [], profile, state };
        }

        const built = buildPlanForDate(
          state,
          dag,
          effectiveItems,
          this.catalog.getTrackWeights(profile.track_id),
          localDate,
          { nowMs: () => nowMs },
          allowedSubskillsForTier(dag, planTier),
        );

        // Same idempotency shape as close-day: one client event id per date, duplicate append
        // detection, and the user row locked for the whole transaction.
        const append = await repos.telemetry.appendEvent(input.userId, {
          id: this.idGen.nextId(),
          clientEventId: `ensure_plan:${localDate}`,
          eventType: "plan_build",
          payloadJson: {
            items: forReplay(effectiveItems),
            track_weights: this.catalog.getTrackWeights(profile.track_id),
            local_date: localDate,
            reason: "ensure_today",
          },
          engineVersion: ENGINE_VERSION,
          occurredAt: nowMs,
          recordedAt: nowMs,
        });
        if (append.duplicate) {
          const stored = await repos.plans.getPlanDay(input.userId, localDate);
          return { built: false, plan: stored, closedPriorDates: [], profile, state };
        }

        await persistEngineStateToRepos(
          input.userId,
          repos,
          state,
          built.state,
          built.decisions,
          nowMs,
        );

        return {
          built: true,
          plan: built.plan,
          closedPriorDates: built.closedPriorDates,
          profile,
          state: built.state,
        };
      },
      { lockUserId: input.userId },
    );

    if (result.built && this.options.onPlanBuilt) {
      await this.options.onPlanBuilt({
        userId: input.userId,
        profile: result.profile,
        state: result.state,
        nowMs,
      });
    }

    return {
      built: result.built,
      localDate,
      plan: result.plan,
      closedPriorDates: result.closedPriorDates,
    };
  }
}
