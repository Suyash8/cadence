import { describe, expect, it } from "vitest";
import { buildDailyPlan, pullForwardFastTrack } from "../../src/domain/engine/scheduler";
import {
  loadTrackWeights,
  makeAttempt,
  makeBaseState,
  makeClock,
  makeItemsForDag,
} from "./helpers";

/**
 * Pulling a bonus drill into today's plan adds work to the day. The plan's own accounting has to
 * follow, otherwise the day's completion ratio at close is measured against a budget that never
 * included the pulled items, and the block budgets no longer bound the block's items.
 */
describe("pullForwardFastTrack plan accounting", () => {
  const setup = () => {
    const { dag, state } = makeBaseState();
    const weights = loadTrackWeights("systems-backend");
    const items = makeItemsForDag(dag);
    const t0 = state.created_at;
    const planned = buildDailyPlan(state, dag, items, weights, "2026-01-01", makeClock(t0)).state;
    const fastAttempts = [0, 1, 2].map((i) =>
      makeAttempt({
        event_id: `ft-${i}`,
        item_id: `ft-item-${i}`,
        solved: true,
        hints_used: 0,
        elapsed_minutes: 10,
        par_minutes: 20,
        occurred_at: t0 + i * 60_000,
      }),
    );
    return { dag, weights, items, planned, fastAttempts, t0 };
  };

  it("grows planned_minutes by the minutes it appends", () => {
    const { dag, weights, items, planned, fastAttempts, t0 } = setup();
    const before = planned.plan_days["2026-01-01"]!;
    const pulled = pullForwardFastTrack(
      planned,
      dag,
      fastAttempts,
      items,
      weights,
      "2026-01-01",
      makeClock(t0 + 180_000),
    );
    const after = pulled.state.plan_days["2026-01-01"]!;
    const pulledMinutes = pulled.pulledItems.reduce((acc, i) => acc + i.expected_minutes, 0);

    expect(pulled.pulledItems.length).toBeGreaterThan(0);
    expect(after.planned_minutes).toBe(before.planned_minutes + pulledMinutes);
  });

  it("keeps the timed_stretch block budget above the minutes it now holds", () => {
    const { dag, weights, items, planned, fastAttempts, t0 } = setup();
    const pulled = pullForwardFastTrack(
      planned,
      dag,
      fastAttempts,
      items,
      weights,
      "2026-01-01",
      makeClock(t0 + 180_000),
    );
    const after = pulled.state.plan_days["2026-01-01"]!;
    const usedInBlock = after.items
      .filter((i) => i.block === "timed_stretch")
      .reduce((acc, i) => acc + i.expected_minutes, 0);

    expect(usedInBlock).toBeLessThanOrEqual(after.blocks.timed_stretch);
  });

  it("appends items with unique, contiguous positions", () => {
    const { dag, weights, items, planned, fastAttempts, t0 } = setup();
    const pulled = pullForwardFastTrack(
      planned,
      dag,
      fastAttempts,
      items,
      weights,
      "2026-01-01",
      makeClock(t0 + 180_000),
    );
    const after = pulled.state.plan_days["2026-01-01"]!;
    const positions = after.items.map((i) => i.position);
    expect(new Set(positions).size).toBe(positions.length);
    expect(Math.max(...positions)).toBe(positions.length - 1);
    expect(after.pull_forward_count).toBe(pulled.pulledItems.length);
  });
});
