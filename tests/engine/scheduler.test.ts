import { describe, expect, it } from "vitest";
import { MS_PER_DAY } from "../../src/domain/engine/constants";
import {
  buildDailyPlan,
  closeDay,
  computePriorityValue,
  getParMinutes,
  pullForwardFastTrack,
} from "../../src/domain/engine/scheduler";
import { daysBetweenLocalDates, getLocalDateKey } from "../../src/domain/engine/time";
import { applyAttempt } from "../../src/domain/engine/skill-model";
import {
  loadTrackWeights,
  makeAttempt,
  makeBaseState,
  makeClock,
  makeItemsForDag,
} from "./helpers";

describe("scheduler, timezone boundary, slip throttling, fast-track & gap recovery", () => {
  it("computes logical local date across rollover_hour and day gaps without Date", () => {
    // 2026-01-02T03:30:00Z -> before 04:00 rollover -> 2026-01-01
    const beforeRollover = 1_767_324_600_000;
    const afterRollover = 1_767_326_400_000; // 04:00:00Z
    expect(getLocalDateKey(beforeRollover, "UTC", 4)).toBe("2026-01-01");
    expect(getLocalDateKey(afterRollover, "UTC", 4)).toBe("2026-01-02");

    // Month/year rollover check: 2026-01-01T02:00:00Z -> 2025-12-31
    expect(getLocalDateKey(1_767_232_800_000, "UTC", 4)).toBe("2025-12-31");
    expect(daysBetweenLocalDates("2026-01-01", "2026-01-04")).toBe(3);
  });

  it("computes par minutes, PrereqReadiness, TrapMatch, and builds plans respecting block budgets", () => {
    const { dag, state: init } = makeBaseState();
    const weights = loadTrackWeights("systems-backend");
    const items = makeItemsForDag(dag);

    expect(getParMinutes({ difficulty_elo: 1200 })).toBe(15);
    expect(getParMinutes({ difficulty_elo: 1550 })).toBe(30);
    expect(getParMinutes({ difficulty_elo: 1950 })).toBe(45);
    expect(getParMinutes({ difficulty_elo: 1950, difficulty_label: "easy" })).toBe(15);

    const pZero = computePriorityValue(
      "dp.knapsack",
      dag,
      init,
      { tags: ["wrong_pattern"] },
      weights,
      ["wrong_pattern"],
      init.created_at,
    );
    expect(pZero).toBeGreaterThan(0);

    const { state: plannedState, plan } = buildDailyPlan(
      init,
      dag,
      items,
      weights,
      "2026-01-01",
      makeClock(init.created_at),
    );
    expect(plan.phase).toBe("sprint");
    expect(plan.planned_minutes).toBeGreaterThan(0);
    expect(plan.planned_minutes).toBeLessThanOrEqual(120);

    const usedTotal = plan.items.reduce((acc, i) => acc + i.expected_minutes, 0);
    expect(usedTotal).toBeLessThanOrEqual(plan.planned_minutes);
    for (const block of ["recall", "core", "verify_remedial", "timed_stretch"] as const) {
      const blockUsed = plan.items
        .filter((i) => i.block === block)
        .reduce((acc, i) => acc + i.expected_minutes, 0);
      expect(blockUsed).toBeLessThanOrEqual(plan.blocks[block]);
    }
    expect(plannedState.decisions.length).toBeGreaterThan(0);
  });

  it("handles 2 consecutive slips (-20% throttle), restore (+10%), idempotent CloseDay, and gap recovery", () => {
    const { dag, state: init } = makeBaseState();
    const weights = loadTrackWeights("systems-backend");
    const items = makeItemsForDag(dag);
    const t0 = init.created_at;

    // Day 1: build & close with 0 completed -> slip #1 (no throttle yet)
    let st = buildDailyPlan(init, dag, items, weights, "2026-01-01", makeClock(t0)).state;
    const close1 = closeDay(st, dag, items, weights, "2026-01-01", makeClock(t0 + 3600_000));
    expect(close1.plan?.slipped).toBe(true);
    expect(close1.state.consecutive_slips).toBe(1);
    expect(close1.state.throttle_percent).toBe(0);

    // Idempotent second call for 2026-01-01 returns exact same state
    const close1Again = closeDay(
      close1.state,
      dag,
      items,
      weights,
      "2026-01-01",
      makeClock(t0 + 7200_000),
    );
    expect(close1Again.decisions).toHaveLength(0);
    expect(close1Again.state).toBe(close1.state);

    // Day 2: build & close with 0 completed -> slip #2 -> throttle 20%
    st = buildDailyPlan(
      close1.state,
      dag,
      items,
      weights,
      "2026-01-02",
      makeClock(t0 + MS_PER_DAY),
    ).state;
    const close2 = closeDay(
      st,
      dag,
      items,
      weights,
      "2026-01-02",
      makeClock(t0 + MS_PER_DAY + 3600_000),
    );
    expect(close2.plan?.slipped).toBe(true);
    expect(close2.state.throttle_percent).toBe(20);

    // Day 3: budget is throttled by 20% (120 * 0.8 = 96 min); mark all items completed -> restore +10%
    const day3Build = buildDailyPlan(
      close2.state,
      dag,
      items,
      weights,
      "2026-01-03",
      makeClock(t0 + 2 * MS_PER_DAY),
    );
    expect(day3Build.plan.planned_minutes).toBeGreaterThan(0);
    expect(day3Build.plan.planned_minutes).toBeLessThanOrEqual(96);
    const stDay3Done = day3Build.state;
    stDay3Done.plan_days["2026-01-03"] = {
      ...day3Build.plan,
      items: day3Build.plan.items.map((i) => ({ ...i, completed: true })),
    };
    const close3 = closeDay(
      stDay3Done,
      dag,
      items,
      weights,
      "2026-01-03",
      makeClock(t0 + 2 * MS_PER_DAY + 3600_000),
    );
    expect(close3.plan?.slipped).toBe(false);
    expect(close3.state.throttle_percent).toBe(10);

    // Gap >= 2 full idle days (2026-01-03 -> 2026-01-06) triggers Recovery Day (50% load)
    const gapClose = closeDay(
      close3.state,
      dag,
      items,
      weights,
      "2026-01-06",
      makeClock(t0 + 5 * MS_PER_DAY),
    );
    expect(gapClose.recoveryNeeded).toBe(true);
    const recoveryBuild = buildDailyPlan(
      gapClose.state,
      dag,
      items,
      weights,
      "2026-01-06",
      makeClock(t0 + 5 * MS_PER_DAY),
      { is_recovery_day: true },
    );
    expect(recoveryBuild.plan.is_recovery_day).toBe(true);
    expect(recoveryBuild.plan.planned_minutes).toBeLessThanOrEqual(60);
  });

  it("triggers idempotent fast-track pull-forward on 3 consecutive <= 0.70x par clean solves and switches to maintenance after sprint_days", () => {
    const { dag, state: init } = makeBaseState();
    const weights = loadTrackWeights("systems-backend");
    const items = makeItemsForDag(dag);
    const t0 = init.created_at;

    const planned = buildDailyPlan(init, dag, items, weights, "2026-01-01", makeClock(t0)).state;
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
    const reserve = [
      {
        id: "reserve-hard-1",
        domain: "dsa" as const,
        subskills: ["gr.shortest_path"],
        archetype: "dijkstra",
        difficulty_elo: 1900,
        par_minutes: 30,
        tags: [],
        title: "Reserve Hard 1",
      },
      {
        id: "reserve-hard-2",
        domain: "dsa" as const,
        subskills: ["dp.knapsack"],
        archetype: "knapsack_01",
        difficulty_elo: 1800,
        par_minutes: 30,
        tags: [],
        title: "Reserve Hard 2",
      },
    ];

    const pulled = pullForwardFastTrack(
      planned,
      dag,
      fastAttempts,
      reserve,
      weights,
      "2026-01-01",
      makeClock(t0 + 180_000),
    );
    expect(pulled.pulledItems).toHaveLength(2);
    expect(pulled.pulledItems.every((i) => i.badge === "FAST-TRACK")).toBe(true);

    // Idempotent second call on same localDate
    const pulledAgain = pullForwardFastTrack(
      pulled.state,
      dag,
      fastAttempts,
      reserve,
      weights,
      "2026-01-01",
      makeClock(t0 + 240_000),
    );
    expect(pulledAgain.decisions).toHaveLength(0);
    expect(pulledAgain.state).toBe(pulled.state);

    // Maintenance phase after sprint_days
    const maintInit = applyAttempt(
      { ...init, sprint_day_counter: init.config.sprint_days },
      makeAttempt(),
      { dag },
      makeClock(t0),
    ).state;
    const maintPlan = buildDailyPlan(
      maintInit,
      dag,
      items,
      weights,
      "2026-01-20",
      makeClock(t0 + 19 * MS_PER_DAY),
    ).plan;
    expect(maintPlan.phase).toBe("maintenance");
    expect(maintPlan.planned_minutes).toBeGreaterThan(0);
    expect(maintPlan.planned_minutes).toBeLessThanOrEqual(init.config.maintenance_daily_minutes);
  });

  it("covers calendar edge cases, carry-over overflow, FSRS recall, probes, remedial items, and plan hints", () => {
    // Leap year Feb 29, non-leap Feb 28, 30-day month (Apr 30), day > 1 decrement, and invalid date key
    expect(getLocalDateKey(Date.UTC(2024, 2, 1, 2, 0), "UTC", 4)).toBe("2024-02-29");
    expect(getLocalDateKey(Date.UTC(2025, 2, 1, 2, 0), "UTC", 4)).toBe("2025-02-28");
    expect(getLocalDateKey(Date.UTC(2026, 4, 1, 2, 0), "UTC", 4)).toBe("2026-04-30");
    expect(getLocalDateKey(Date.UTC(2026, 7, 1, 2, 0), "UTC", 4)).toBe("2026-07-31");
    expect(getLocalDateKey(Date.UTC(2026, 0, 15, 2, 0), "UTC", 4)).toBe("2026-01-14");
    expect(() => daysBetweenLocalDates("bad-date", "2026-01-01")).toThrow();

    expect(getParMinutes({ difficulty_elo: 1500, difficulty_label: "medium" })).toBe(30);
    expect(getParMinutes({ difficulty_elo: 1500, difficulty_label: "hard" })).toBe(45);

    const { dag, state: init } = makeBaseState();
    expect(computePriorityValue("unknown.skill", dag, init, { tags: [] }, {}, [], 0)).toBe(0);
    const weights = loadTrackWeights("systems-backend");
    const items = makeItemsForDag(dag);
    const t0 = init.created_at;

    // Close day with no existing plan
    const noPlanClose = closeDay(init, dag, items, weights, "2026-01-01", makeClock(t0));
    expect(noPlanClose.plan).toBeNull();

    // Seed confirmed easy skill + decayed FSRS card + queued probe + remedial skill + active plan hint + overflow carry-over
    let st = applyAttempt(
      init,
      makeAttempt({
        event_id: "conf-1",
        item_id: "ah.frequency_maps-easy-1",
        subskills: ["ah.frequency_maps"],
        archetype: "a1",
        occurred_at: t0,
      }),
      { dag },
      makeClock(t0),
    ).state;
    st = applyAttempt(
      st,
      makeAttempt({
        event_id: "conf-2",
        item_id: "ah.frequency_maps-med-1",
        subskills: ["ah.frequency_maps"],
        archetype: "a2",
        occurred_at: t0 + 10 * 3600_000,
      }),
      { dag },
      makeClock(t0 + 10 * 3600_000),
    ).state;
    st = applyAttempt(
      st,
      makeAttempt({
        event_id: "conf-3",
        item_id: "ah.frequency_maps-easy-1",
        subskills: ["ah.frequency_maps"],
        archetype: "a1",
        occurred_at: t0 + 50 * 3600_000,
      }),
      { dag },
      makeClock(t0 + 50 * 3600_000),
    ).state;

    st.skills["dp.one_d"] = { ...st.skills["dp.one_d"]!, remedial_flagged: true };
    st.probe_queue.push({
      id: "probe-1",
      target_subskill_id: "gr.traversal_grid",
      triggered_by_subskill_id: "gr.shortest_path",
      reason: "pass_prerequisite_gap",
      enqueued_at: t0,
      local_date: "2026-01-01",
      item_ids: [],
      completed: false,
    });
    st.plan_hints.push({
      id: "h1",
      subskill_id: "dp.knapsack",
      priority_multiplier: 1.8,
      expires_at: t0 + 200 * MS_PER_DAY,
      reason: "Focus DP",
    });
    st.carry_over_items.push(
      {
        item_id: "carry-1",
        position: 0,
        subskills: ["dp.knapsack"],
        block: "core",
        badge: "CARRIED-OVER",
        expected_minutes: 15,
        difficulty_elo: 1600,
        priority_value: 1.2,
        mandatory: true,
        completed: false,
        is_hard_prereq: true,
      },
      {
        item_id: "carry-overflow",
        position: 1,
        subskills: ["dp.grid_2d"],
        block: "core",
        badge: "CARRIED-OVER",
        expected_minutes: 90,
        difficulty_elo: 1700,
        priority_value: 0.9,
        mandatory: true,
        completed: false,
        is_hard_prereq: false,
      },
    );

    const laterMs = t0 + 120 * MS_PER_DAY;
    const hardReserve = [
      ...items,
      {
        id: "hard-extra-1",
        domain: "dsa" as const,
        subskills: ["dp.knapsack"],
        archetype: "arch_h",
        difficulty_elo: 2050,
        par_minutes: 15,
        tags: [],
        title: "Hard Extra 1",
      },
      {
        id: "hard-extra-2",
        domain: "dsa" as const,
        subskills: ["dp.knapsack"],
        archetype: "arch_h2",
        difficulty_elo: 2100,
        par_minutes: 15,
        tags: [],
        title: "Hard Extra 2",
      },
      {
        id: "hard-extra-3",
        domain: "dsa" as const,
        subskills: ["dp.knapsack"],
        archetype: "arch_h3",
        difficulty_elo: 2150,
        par_minutes: 15,
        tags: [],
        title: "Hard Extra 3",
      },
    ];

    const built = buildDailyPlan(st, dag, hardReserve, weights, "2026-05-01", makeClock(laterMs), {
      is_recovery_day: true,
    });
    expect(built.plan.items.some((i) => i.badge === "CARRIED-OVER")).toBe(true);
    expect(built.state.carry_over_items.some((i) => i.item_id === "carry-overflow")).toBe(true);

    // Non-streak pullForwardFastTrack & empty reserve return empty
    const noPull = pullForwardFastTrack(
      built.state,
      dag,
      [makeAttempt({ solved: false })],
      hardReserve,
      weights,
      "2026-05-01",
      makeClock(laterMs),
    );
    expect(noPull.pulledItems).toHaveLength(0);

    const fastAttempts3 = [0, 1, 2].map((i) =>
      makeAttempt({
        event_id: `fs-${i}`,
        item_id: `fs-item-${i}`,
        solved: true,
        hints_used: 0,
        elapsed_minutes: 5,
        par_minutes: 20,
      }),
    );
    const emptyReserve = pullForwardFastTrack(
      built.state,
      dag,
      fastAttempts3,
      [],
      weights,
      "2026-05-01",
      makeClock(laterMs),
    );
    expect(emptyReserve.pulledItems).toHaveLength(0);

    // Non-recovery day with >2 hard items exercises MAX_HARD_ITEMS_PER_DAY cap
    const freshInit = makeBaseState().state;
    const hardCapDay = buildDailyPlan(
      freshInit,
      dag,
      hardReserve.filter((i) => i.difficulty_elo > 1850),
      weights,
      "2026-01-02",
      makeClock(t0),
    );
    expect(hardCapDay.plan.items.length).toBeLessThanOrEqual(2);

    // Recovery day with no CONFIRMED easy items + expired plan hint + empty trackWeights fallback
    const recNoWarmup = buildDailyPlan(
      {
        ...freshInit,
        plan_hints: [
          {
            id: "expired",
            subskill_id: "dp.knapsack",
            priority_multiplier: 1.9,
            expires_at: t0 - 1000,
            reason: "old",
          },
        ],
      },
      dag,
      items,
      {},
      "2026-01-03",
      makeClock(t0),
      { is_recovery_day: true },
    );
    expect(recNoWarmup.plan.is_recovery_day).toBe(true);
  });
});
