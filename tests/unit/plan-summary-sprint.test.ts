import { describe, expect, it } from "vitest";
import { MS_PER_DAY } from "../../src/domain/engine/constants";
import { buildDailyPlan } from "../../src/domain/engine/scheduler";
import type { EngineState } from "../../src/domain/types";
import { formatTodayPlanPayloadFromState } from "../../src/infrastructure/db/today-plan-compact";
import type { UserProfileRecord } from "../../src/application";
import { loadTrackWeights, makeBaseState, makeClock, makeItemsForDag } from "../engine/helpers";

const T0 = 1_767_254_400_000; // 2026-01-01T08:00:00Z

function makeProfile(overrides: Partial<UserProfileRecord> = {}): UserProfileRecord {
  return {
    id: "user-1",
    email: "sprint@example.com",
    track_id: "systems-backend",
    sprint_days: 15,
    sprint_daily_minutes: 120,
    maintenance_daily_minutes: 60,
    timezone: "UTC",
    rollover_hour: 4,
    target_language: "python",
    loop_profile_id: "default",
    leetcode_username: null,
    onboarding_completed: true,
    created_at: T0,
    updated_at: T0,
    ...overrides,
  };
}

function planDays(
  count: number,
  state: EngineState,
  dag: Parameters<typeof buildDailyPlan>[1],
  weights: Record<string, number>,
  items: Parameters<typeof buildDailyPlan>[2],
): EngineState {
  let planned = state;
  for (let day = 1; day <= count; day += 1) {
    const date = `2026-01-${String(day).padStart(2, "0")}`;
    planned = buildDailyPlan(
      planned,
      dag,
      items,
      weights,
      date,
      makeClock(T0 + (day - 1) * MS_PER_DAY),
    ).state;
  }
  return planned;
}

/**
 * The engine knows when the sprint ended and what the plan costs afterwards; the UI had to guess
 * both from the plan's shape. Ship the facts: the last local date that still planned a sprint day,
 * and the maintenance daily minutes.
 */
describe("today payload summary: sprint end", () => {
  const setup = () => {
    const { dag, state } = makeBaseState();
    const weights = loadTrackWeights("systems-backend");
    const items = makeItemsForDag(dag);
    return { dag, weights, items, state };
  };

  it("reports no end date while the sprint is still running", () => {
    const { dag, weights, items, state } = setup();
    const planned = planDays(10, state, dag, weights, items);

    const payload = formatTodayPlanPayloadFromState({
      profile: makeProfile(),
      state: planned,
      nowMs: T0 + 9 * MS_PER_DAY,
    });

    expect(payload.plan?.phase).toBe("sprint");
    expect(payload.summary.sprintEndDate).toBeNull();
    expect(payload.summary.maintenanceDailyMinutes).toBe(60);
  });

  it("names the last sprint day once the sprint is over", () => {
    const { dag, weights, items, state } = setup();
    const planned = planDays(16, state, dag, weights, items);

    const payload = formatTodayPlanPayloadFromState({
      profile: makeProfile(),
      state: planned,
      nowMs: T0 + 15 * MS_PER_DAY,
    });

    expect(payload.plan?.phase).toBe("maintenance");
    expect(payload.summary.sprintEndDate).toBe("2026-01-15");
    expect(payload.summary.maintenanceDailyMinutes).toBe(60);
    // The plan really did shrink: maintenance budget is the smaller number.
    expect(payload.plan?.planned_minutes).toBeLessThanOrEqual(60);
  });

  it("keeps the end date stable on a day read after the sprint", () => {
    const { dag, weights, items, state } = setup();
    const planned = planDays(18, state, dag, weights, items);

    const payload = formatTodayPlanPayloadFromState({
      profile: makeProfile(),
      state: planned,
      nowMs: T0 + 17 * MS_PER_DAY,
      requestedDate: "2026-01-18",
    });

    expect(payload.summary.sprintEndDate).toBe("2026-01-15");
  });

  it("ships the configured maintenance minutes, not the default", () => {
    const { dag, weights, items, state } = setup();
    const planned = planDays(16, state, dag, weights, items);

    const payload = formatTodayPlanPayloadFromState({
      profile: makeProfile({ maintenance_daily_minutes: 45, sprint_days: 15 }),
      state: planned,
      nowMs: T0 + 15 * MS_PER_DAY,
    });

    expect(payload.summary.maintenanceDailyMinutes).toBe(45);
    expect(payload.summary.sprintEndDate).toBe("2026-01-15");
  });
});
