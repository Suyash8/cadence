import { describe, expect, it } from "vitest";
import { buildDailyPlan } from "../../src/domain/engine/scheduler";
import { loadTrackWeights, makeBaseState, makeClock, makeItemsForDag } from "./helpers";

/**
 * Re-planning a day that already has a plan must not destroy the work already done on it.
 * The diagnostic retest path re-runs buildDailyPlan for the current local date, so a rebuild
 * is reachable at any time of day.
 */
describe("buildDailyPlan over an existing plan", () => {
  const setup = () => {
    const { dag, state } = makeBaseState();
    const weights = loadTrackWeights("systems-backend");
    const items = makeItemsForDag(dag);
    return { dag, state, weights, items };
  };

  it("keeps the completed flags of items that survive the rebuild", () => {
    const { dag, state, weights, items } = setup();
    const t0 = state.created_at;
    const first = buildDailyPlan(state, dag, items, weights, "2026-01-01", makeClock(t0));

    const completedIds = first.plan.items.slice(0, 3).map((i) => i.item_id);
    const inProgress = {
      ...first.state,
      plan_days: {
        "2026-01-01": {
          ...first.plan,
          items: first.plan.items.map((i) => ({
            ...i,
            completed: completedIds.includes(i.item_id),
          })),
          completed_minutes: first.plan.items
            .filter((i) => completedIds.includes(i.item_id))
            .reduce((acc, i) => acc + i.expected_minutes, 0),
        },
      },
    };

    const rebuilt = buildDailyPlan(
      inProgress,
      dag,
      items,
      weights,
      "2026-01-01",
      makeClock(t0 + 60_000),
    );

    const stillCompleted = rebuilt.plan.items.filter((i) => i.completed).map((i) => i.item_id);
    for (const id of completedIds) {
      if (rebuilt.plan.items.some((i) => i.item_id === id)) {
        expect(stillCompleted).toContain(id);
      }
    }
    expect(rebuilt.plan.completed_minutes).toBe(
      rebuilt.plan.items.filter((i) => i.completed).reduce((acc, i) => acc + i.expected_minutes, 0),
    );
    expect(rebuilt.plan.completed_minutes).toBeGreaterThan(0);
  });

  it("leaves a closed day closed and still slipped", () => {
    const { dag, state, weights, items } = setup();
    const t0 = state.created_at;
    const first = buildDailyPlan(state, dag, items, weights, "2026-01-01", makeClock(t0));
    const closed = {
      ...first.state,
      plan_days: {
        "2026-01-01": { ...first.plan, closed: true, slipped: true, completed_minutes: 0 },
      },
    };

    const rebuilt = buildDailyPlan(
      closed,
      dag,
      items,
      weights,
      "2026-01-01",
      makeClock(t0 + 120_000),
    );

    expect(rebuilt.plan.closed).toBe(true);
    expect(rebuilt.plan.slipped).toBe(true);
  });

  it("keeps pull_forward_count equal to the number of FAST-TRACK items it carries", () => {
    const { dag, state, weights, items } = setup();
    const t0 = state.created_at;
    const first = buildDailyPlan(state, dag, items, weights, "2026-01-01", makeClock(t0));
    const withPulled = {
      ...first.state,
      plan_days: {
        "2026-01-01": { ...first.plan, pull_forward_count: 2 },
      },
    };

    const rebuilt = buildDailyPlan(
      withPulled,
      dag,
      items,
      weights,
      "2026-01-01",
      makeClock(t0 + 180_000),
    );

    expect(rebuilt.plan.pull_forward_count).toBe(
      rebuilt.plan.items.filter((i) => i.badge === "FAST-TRACK").length,
    );
  });
});
