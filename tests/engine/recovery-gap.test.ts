import { describe, expect, it } from "vitest";
import { MS_PER_DAY } from "../../src/domain/engine/constants";
import { buildDailyPlan, closeDay } from "../../src/domain/engine/scheduler";
import { loadTrackWeights, makeBaseState, makeClock, makeItemsForDag } from "./helpers";

/**
 * The gap-recovery check counts idle days from `last_active_local_date`. Building the next day's
 * plan happens at close time (the default close-day flow), so it must not stamp tomorrow as
 * "last active" — that silently swallows the first idle day and skips the recovery day.
 */
describe("idle gap recovery after a close-day build", () => {
  it("still recognises two idle days when the previous close built the next day's plan", () => {
    const { dag, state } = makeBaseState();
    const weights = loadTrackWeights("systems-backend");
    const items = makeItemsForDag(dag);
    const t0 = state.created_at;

    const day1 = buildDailyPlan(state, dag, items, weights, "2026-01-01", makeClock(t0));
    const closed = closeDay(
      day1.state,
      dag,
      items,
      weights,
      "2026-01-01",
      makeClock(t0 + 3600_000),
    );

    // close-day builds tomorrow's plan at 01:00 on 2026-01-01
    const nextDay = buildDailyPlan(
      closed.state,
      dag,
      items,
      weights,
      "2026-01-02",
      makeClock(t0 + 3600_000),
    );
    expect(nextDay.state.last_active_local_date).toBe("2026-01-01");

    // the user is away on 01-02 and 01-03 and comes back on 01-04
    const back = closeDay(
      nextDay.state,
      dag,
      items,
      weights,
      "2026-01-04",
      makeClock(t0 + 3 * MS_PER_DAY),
    );
    expect(back.recoveryNeeded).toBe(true);
  });

  it("does not fire recovery for a single idle day", () => {
    const { dag, state } = makeBaseState();
    const weights = loadTrackWeights("systems-backend");
    const items = makeItemsForDag(dag);
    const t0 = state.created_at;

    const day1 = buildDailyPlan(state, dag, items, weights, "2026-01-01", makeClock(t0));
    const closed = closeDay(
      day1.state,
      dag,
      items,
      weights,
      "2026-01-01",
      makeClock(t0 + 3600_000),
    );
    const back = closeDay(
      closed.state,
      dag,
      items,
      weights,
      "2026-01-03",
      makeClock(t0 + 2 * MS_PER_DAY),
    );
    expect(back.recoveryNeeded).toBe(false);
  });
});
