import { describe, expect, it } from "vitest";
import { closeDay } from "../../src/domain/engine/scheduler";
import type { PlanDay } from "../../src/domain/types";
import { loadTrackWeights, makeBaseState, makeClock, makeItemsForDag } from "./helpers";

const EMPTY_PLAN = (localDate: string): PlanDay => ({
  local_date: localDate,
  day_number: 2,
  phase: "maintenance",
  planned_minutes: 0,
  completed_minutes: 0,
  throttle_percent: 20,
  is_recovery_day: true,
  blocks: { recall: 0, core: 0, verify_remedial: 0, timed_stretch: 0 },
  items: [],
  closed: false,
  slipped: false,
  pull_forward_count: 0,
});

/**
 * A day with nothing on it is not evidence of anything. Closing it used to read as a clean day
 * (0 completed is not < 0.6 * 0 planned) and restore load capacity the learner never earned —
 * which is reachable: a recovery day in maintenance mode budgets 15 minutes, less than the
 * shortest item, so the plan comes back empty.
 */
describe("closeDay on an empty plan", () => {
  it("neither slips nor restores capacity", () => {
    const { dag, state } = makeBaseState();
    const weights = loadTrackWeights("systems-backend");
    const items = makeItemsForDag(dag);
    const withEmptyPlan = {
      ...state,
      consecutive_slips: 1,
      throttle_percent: 20,
      last_active_local_date: "2026-01-01",
      plan_days: { "2026-01-02": EMPTY_PLAN("2026-01-02") },
    };

    const closed = closeDay(
      withEmptyPlan,
      dag,
      items,
      weights,
      "2026-01-02",
      makeClock(state.created_at),
    );

    expect(closed.plan?.closed).toBe(true);
    expect(closed.plan?.slipped).toBe(false);
    expect(closed.state.consecutive_slips).toBe(1);
    expect(closed.state.throttle_percent).toBe(20);
  });

  it("still restores capacity on a one-item day that was completed", () => {
    const { dag, state } = makeBaseState();
    const weights = loadTrackWeights("systems-backend");
    const items = makeItemsForDag(dag);
    const single = {
      ...EMPTY_PLAN("2026-01-02"),
      planned_minutes: 15,
      blocks: { recall: 15, core: 0, verify_remedial: 0, timed_stretch: 0 },
      items: [
        {
          item_id: "ah.frequency_maps-easy-1",
          position: 0,
          subskills: ["ah.frequency_maps"],
          block: "recall" as const,
          badge: "FSRS-DUE" as const,
          expected_minutes: 15,
          difficulty_elo: 1200,
          priority_value: 1,
          mandatory: true,
          completed: true,
          is_hard_prereq: false,
        },
      ],
    };
    const withPlan = {
      ...state,
      consecutive_slips: 1,
      throttle_percent: 20,
      last_active_local_date: "2026-01-01",
      plan_days: { "2026-01-02": single },
    };

    const closed = closeDay(
      withPlan,
      dag,
      items,
      weights,
      "2026-01-02",
      makeClock(state.created_at),
    );

    expect(closed.plan?.slipped).toBe(false);
    expect(closed.state.consecutive_slips).toBe(0);
    expect(closed.state.throttle_percent).toBe(10);
  });
});
