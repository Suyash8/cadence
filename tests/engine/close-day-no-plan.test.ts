import { describe, expect, it } from "vitest";
import { closeDay } from "../../src/domain/engine/scheduler";
import { loadTrackWeights, makeBaseState, makeClock, makeItemsForDag } from "./helpers";

/**
 * closeDay for a date with no plan is a no-op for activity: nothing was planned, so nothing was
 * done. Stamping last_active_local_date there told the idle-gap check the user had been present,
 * which suppressed the next recovery day.
 */
describe("closeDay with no plan for the date", () => {
  it("leaves last_active_local_date alone", () => {
    const { dag, state } = makeBaseState();
    const weights = loadTrackWeights("systems-backend");
    const items = makeItemsForDag(dag);
    const st = { ...state, last_active_local_date: "2026-01-01" };

    const closed = closeDay(st, dag, items, weights, "2026-01-05", makeClock(state.created_at));

    expect(closed.plan).toBeNull();
    expect(closed.state.last_active_local_date).toBe("2026-01-01");
  });
});
