import { describe, expect, it } from "vitest";
import {
  buildDailyPlan,
  createInitialEngineState,
  orderPlanItems,
  type PlanItem,
} from "@/domain/engine";
import { loadAllContentPacks } from "@/infrastructure/content/loader";

describe("Item 6: Deterministic queue ordering and stored positions", () => {
  const loaded = loadAllContentPacks();
  const dag = loaded.dag;
  const items = [
    ...loaded.dsaProblems.map((d) => ({
      id: d.id,
      title: d.title,
      domain: "dsa" as const,
      subskills: [...d.subskills],
      archetype: d.archetype,
      difficulty_elo: d.difficulty_elo,
      par_minutes: d.par_minutes,
      tags: [...d.tags],
      tier_availability: ["T1", "T3"] as ("T1" | "T3")[],
    })),
    ...loaded.sqlDrills.map((s) => ({
      id: s.id,
      title: s.title,
      domain: "sql" as const,
      subskills: [...s.subskills],
      archetype: s.archetype,
      difficulty_elo: s.difficulty_elo,
      par_minutes: s.par_minutes,
      tags: [...s.tags],
      tier_availability: ["T1", "T3"] as ("T1" | "T3")[],
    })),
    ...loaded.coreCsCards.map((c) => ({
      id: c.id,
      title: c.prompt,
      domain: "core_cs" as const,
      subskills: [c.subskill_id],
      archetype: c.language === "any" ? "concept" : `lang_${c.language}`,
      difficulty_elo: c.difficulty_elo,
      par_minutes: 5,
      tags: [...c.tags],
      tier_availability: ["T3"] as ("T1" | "T3")[],
    })),
  ];

  const makeFreshState = () =>
    createInitialEngineState(
      dag,
      {
        target_language: "python",
        track_id: "swe-generalist",
        sprint_days: 15,
        sprint_daily_minutes: 90,
        maintenance_daily_minutes: 30,
        timezone: "UTC",
        rollover_hour: 4,
      },
      { nowMs: () => 1_700_000_000_000 },
    );

  it("assigns contiguous 0-based positions [0..n-1] on a fresh 120-node plan", () => {
    const res = buildDailyPlan(
      makeFreshState(),
      dag,
      items,
      loaded.tracks["swe-generalist"]?.interview_weights ?? {},
      "2026-12-22",
      { nowMs: () => 1_700_000_000_000 },
    );
    expect(res.plan.items.length).toBeGreaterThan(0);
    expect(res.plan.items.map((i) => i.position)).toEqual(res.plan.items.map((_, idx) => idx));
  });

  it("produces the exact same item_id sequence on repeated calls with the same state and clock", () => {
    const clock = { nowMs: () => 1_700_000_000_000 };
    const weights = loaded.tracks["swe-generalist"]?.interview_weights ?? {};
    const first = buildDailyPlan(makeFreshState(), dag, items, weights, "2026-12-22", clock);
    const second = buildDailyPlan(makeFreshState(), dag, items, weights, "2026-12-22", clock);
    expect(first.plan.items.map((i) => i.item_id)).toEqual(second.plan.items.map((i) => i.item_id));
  });

  it("yields more than one distinct priority_value across mixed-difficulty/par items", () => {
    const res = buildDailyPlan(
      makeFreshState(),
      dag,
      items,
      loaded.tracks["swe-generalist"]?.interview_weights ?? {},
      "2026-12-22",
      { nowMs: () => 1_700_000_000_000 },
    );
    const distinct = new Set(res.plan.items.map((i) => i.priority_value));
    expect(distinct.size).toBeGreaterThan(1);
  });

  it("orderPlanItems produces identical order across 20 deterministic shuffles", () => {
    const sample: PlanItem[] = [
      {
        item_id: "c1",
        subskills: ["s1"],
        block: "core",
        badge: "CORE",
        expected_minutes: 20,
        difficulty_elo: 1400,
        priority_value: 0.05,
        mandatory: true,
        completed: false,
        is_hard_prereq: false,
        position: 0,
      },
      {
        item_id: "c2",
        subskills: ["s2"],
        block: "core",
        badge: "CORE",
        expected_minutes: 15,
        difficulty_elo: 1500,
        priority_value: 0.05,
        mandatory: true,
        completed: false,
        is_hard_prereq: false,
        position: 1,
      },
      {
        item_id: "r1",
        subskills: ["s3"],
        block: "recall",
        badge: "FSRS-DUE",
        expected_minutes: 5,
        difficulty_elo: 1200,
        priority_value: 0.8,
        mandatory: true,
        completed: false,
        is_hard_prereq: false,
        position: 2,
      },
      {
        item_id: "v1",
        subskills: ["s4"],
        block: "verify_remedial",
        badge: "REMEDIAL",
        expected_minutes: 10,
        difficulty_elo: 1300,
        priority_value: 0.1,
        mandatory: true,
        completed: false,
        is_hard_prereq: false,
        position: 3,
      },
      {
        item_id: "t1",
        subskills: ["s5"],
        block: "timed_stretch",
        badge: "CORE",
        expected_minutes: 30,
        difficulty_elo: 1900,
        priority_value: 0.03,
        mandatory: false,
        completed: false,
        is_hard_prereq: false,
        position: 4,
      },
      {
        item_id: "r_done",
        subskills: ["s6"],
        block: "recall",
        badge: "FSRS-DUE",
        expected_minutes: 5,
        difficulty_elo: 1100,
        priority_value: 0.9,
        mandatory: true,
        completed: true,
        is_hard_prereq: false,
        position: 5,
      },
      {
        item_id: "c0",
        subskills: ["s7"],
        block: "core",
        badge: "CORE",
        expected_minutes: 20,
        difficulty_elo: 1400,
        priority_value: 0.05,
        mandatory: true,
        completed: false,
        is_hard_prereq: false,
        position: 6,
      },
    ];

    const baselineIds = orderPlanItems(sample).map((i) => i.item_id);
    expect(baselineIds).toEqual(["r1", "v1", "c2", "c0", "c1", "t1", "r_done"]);

    let seed = 42;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x1_0000_0000;
    };

    for (let s = 0; s < 20; s += 1) {
      const shuffled = [...sample];
      for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = Math.floor(nextRand() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
      }
      expect(orderPlanItems(shuffled).map((i) => i.item_id)).toEqual(baselineIds);
    }
  });
});
