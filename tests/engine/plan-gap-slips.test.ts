import { describe, expect, it } from "vitest";
import { buildPlanForDate } from "../../src/application/use-cases/ensure-today-plan";
import { MS_PER_DAY } from "../../src/domain/engine/constants";
import { buildDailyPlan } from "../../src/domain/engine/scheduler";
import type { EngineState } from "../../src/domain/types";
import { loadTrackWeights, makeBaseState, makeClock, makeItemsForDag } from "./helpers";

/**
 * Every planned day the learner did not do is a slip: that count is what drives the throttle, and
 * the throttle is what makes the first day back survivable. Closing only the last planned day
 * reports a five-day absence as one slip and brings the learner back to a full-load plan.
 */
describe("coming back after a gap", () => {
  const setup = () => {
    const { dag, state } = makeBaseState();
    const weights = loadTrackWeights("systems-backend");
    const items = makeItemsForDag(dag);
    const t0 = state.created_at;
    // Plan days 1..5, none of them worked.
    let planned = state;
    for (let day = 1; day <= 5; day += 1) {
      const date = `2026-01-0${day}`;
      planned = buildDailyPlan(
        planned,
        dag,
        items,
        weights,
        date,
        makeClock(t0 + (day - 1) * MS_PER_DAY),
      ).state;
    }
    return { dag, weights, items, planned, t0 };
  };

  it("counts every missed planned day as a slip, and steps the throttle instead of resetting it", () => {
    const { dag, weights, items, planned, t0 } = setup();
    expect(Object.keys(planned.plan_days)).toHaveLength(5);

    const returned = buildPlanForDate(
      planned,
      dag,
      items,
      weights,
      "2026-01-08",
      makeClock(t0 + 7 * MS_PER_DAY),
    );

    expect(returned.closedPriorDates).toEqual([
      "2026-01-01",
      "2026-01-02",
      "2026-01-03",
      "2026-01-04",
      "2026-01-05",
    ]);
    expect(returned.state.consecutive_slips).toBe(5);
    // 0 -> 20 -> 40 -> capped at MAX_THROTTLE 40
    expect(returned.state.throttle_percent).toBe(40);
    for (const date of returned.closedPriorDates) {
      expect(returned.state.plan_days[date]!.closed).toBe(true);
      expect(returned.state.plan_days[date]!.slipped).toBe(true);
    }
    // The day back is a recovery day, and the budget reflects the throttle as well.
    expect(returned.plan.is_recovery_day).toBe(true);
    expect(returned.plan.planned_minutes).toBeLessThanOrEqual(36);
  });

  it("does not slip a day the learner already closed", () => {
    const { dag, weights, items, planned, t0 } = setup();
    const closedByUser: EngineState = {
      ...planned,
      plan_days: {
        ...planned.plan_days,
        "2026-01-03": { ...planned.plan_days["2026-01-03"]!, closed: true, slipped: false },
      },
    };

    const returned = buildPlanForDate(
      closedByUser,
      dag,
      items,
      weights,
      "2026-01-08",
      makeClock(t0 + 7 * MS_PER_DAY),
    );

    expect(returned.closedPriorDates).toEqual([
      "2026-01-01",
      "2026-01-02",
      "2026-01-04",
      "2026-01-05",
    ]);
    expect(returned.state.consecutive_slips).toBe(4);
    expect(returned.state.plan_days["2026-01-03"]!.slipped).toBe(false);
  });

  it("does not count a day that never had a plan", () => {
    const { dag, weights, items, planned, t0 } = setup();
    const onlyDayOne: EngineState = {
      ...planned,
      plan_days: { "2026-01-01": planned.plan_days["2026-01-01"]! },
    };

    const returned = buildPlanForDate(
      onlyDayOne,
      dag,
      items,
      weights,
      "2026-01-07",
      makeClock(t0 + 6 * MS_PER_DAY),
    );

    expect(returned.closedPriorDates).toEqual(["2026-01-01"]);
    expect(returned.state.consecutive_slips).toBe(1);
    expect(returned.state.throttle_percent).toBe(0);
  });
});
