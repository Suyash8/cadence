import { describe, expect, it } from "vitest";
import { MS_PER_DAY } from "../../src/domain/engine/constants";
import { detectInventoryGaps } from "../../src/domain/engine/inventory";
import { injectProbes, propagateFailure } from "../../src/domain/engine/propagation";
import { applyAttempt } from "../../src/domain/engine/skill-model";
import { makeAttempt, makeBaseState, makeClock, makeItemsForDag } from "./helpers";

describe("asymmetric propagation, probe loop control & 7-day inventory detector", () => {
  it("propagates +25 sigma to direct prereqs and +12.5 to second-level prereqs only on fair failures", () => {
    const { dag, state: init } = makeBaseState();
    const t0 = init.created_at;

    // dp.knapsack <- dp.one_d <- [ah.prefix_sums, tr.path_recursion]
    // Unfair fail (difficulty 1600 > 1200 + 150) does NOT propagate
    const unfair = propagateFailure(
      init,
      dag,
      "dp.knapsack",
      1600,
      false,
      "fail-unfair",
      makeClock(t0),
    );
    expect(unfair.decisions).toHaveLength(0);
    expect(unfair.state.skills["dp.one_d"]?.sigma).toBe(300);

    // Lower dp.one_d and ah.prefix_sums sigma first so we can observe +25 and +12.5 bumps
    let st = applyAttempt(
      init,
      makeAttempt({ event_id: "p1", item_id: "i1", subskills: ["dp.one_d"], occurred_at: t0 }),
      { dag },
      makeClock(t0),
    ).state;
    st = applyAttempt(
      st,
      makeAttempt({
        event_id: "p2",
        item_id: "i2",
        subskills: ["ah.prefix_sums"],
        occurred_at: t0,
      }),
      { dag },
      makeClock(t0),
    ).state;
    const directBefore = st.skills["dp.one_d"]?.sigma ?? 0;
    const secondBefore = st.skills["ah.prefix_sums"]?.sigma ?? 0;
    const masteryBefore = st.skills["dp.one_d"]?.p_mastery ?? 0;

    // Fair fail (1300 <= 1200 + 150)
    const fair = propagateFailure(
      st,
      dag,
      "dp.knapsack",
      1300,
      false,
      "fail-fair",
      makeClock(t0 + 1000),
    );
    expect(fair.state.skills["dp.one_d"]?.sigma).toBe(directBefore + 25);
    expect(fair.state.skills["ah.prefix_sums"]?.sigma).toBe(secondBefore + 12.5);
    // p_mastery of prerequisites is NEVER lowered directly
    expect(fair.state.skills["dp.one_d"]?.p_mastery).toBe(masteryBefore);
    expect(fair.state.probe_queue.some((p) => p.target_subskill_id === "dp.one_d")).toBe(true);
  });

  it("enforces depth-1 cap on probe failures, max 2 probes/day, 3-day cooldown, and 7-day pair cooldown", () => {
    const { dag, state: init } = makeBaseState();
    const t0 = init.created_at;

    // Probe failure flags remedial and never queues further probes
    const probeFail = propagateFailure(
      init,
      dag,
      "dp.one_d",
      1200,
      true,
      "probe-fail",
      makeClock(t0),
    );
    expect(probeFail.state.skills["dp.one_d"]?.remedial_flagged).toBe(true);
    expect(probeFail.state.probe_queue).toHaveLength(0);

    // Pass on gr.shortest_path (prereqs: hp.top_k, gr.traversal_grid) enqueues probes for both (max 2/day)
    const passRes = injectProbes(init, dag, "gr.shortest_path", "pass-1", makeClock(t0));
    expect(passRes.state.probe_queue).toHaveLength(2);
    expect(passRes.state.daily_probe_counts["2026-01-01"]).toBe(2);

    // 3rd probe on same day is blocked by daily cap
    const passRes2 = injectProbes(passRes.state, dag, "dp.knapsack", "pass-2", makeClock(t0));
    expect(passRes2.state.probe_queue).toHaveLength(2);

    // Next day: 3-day subskill cooldown & 7-day pair cooldown block repeating same prereqs
    const nextDay = injectProbes(
      passRes.state,
      dag,
      "gr.shortest_path",
      "pass-3",
      makeClock(t0 + 2 * MS_PER_DAY),
    );
    expect(nextDay.state.probe_queue).toHaveLength(2);

    // Lucky-solve guard: PROVISIONAL with elo >= 1700 and counted_solves < 3
    const stLucky = init;
    stLucky.skills["ah.frequency_maps"] = {
      ...stLucky.skills["ah.frequency_maps"]!,
      elo: 1750,
      verification_state: "PROVISIONAL",
      counted_solves: 1,
    };
    const luckyRes = injectProbes(stLucky, dag, "ah.frequency_maps", "lucky-1", makeClock(t0));
    expect(
      luckyRes.state.probe_queue.some(
        (p) => p.reason === "lucky_solve_guard" && p.target_subskill_id === "ah.frequency_maps",
      ),
    ).toBe(true);

    // Unknown subskills are safe no-ops
    expect(
      propagateFailure(init, dag, "unknown.skill", 1200, false, "unk-1", makeClock(t0)).decisions,
    ).toHaveLength(0);
    expect(injectProbes(init, dag, "unknown.skill", "unk-2", makeClock(t0)).decisions).toHaveLength(
      0,
    );

    // CONFIRMED fresh prerequisite receives +25 sigma on fair failure without queuing a probe
    const stConfirmedPrereq = {
      ...init,
      skills: {
        ...init.skills,
        "dp.one_d": {
          ...init.skills["dp.one_d"]!,
          sigma: 150,
          verification_state: "CONFIRMED" as const,
          last_evidence_at: t0,
        },
      },
    };
    const fairConf = propagateFailure(
      stConfirmedPrereq,
      dag,
      "dp.knapsack",
      1200,
      false,
      "fair-conf",
      makeClock(t0 + 1000),
    );
    expect(fairConf.state.skills["dp.one_d"]?.sigma).toBe(175);
    expect(fairConf.state.probe_queue).toHaveLength(0);

    // Fair failure on tier-0 node (no prerequisites) produces 0 decisions
    const tier0Fail = propagateFailure(
      init,
      dag,
      "ah.frequency_maps",
      1200,
      false,
      "tier0-fail",
      makeClock(t0),
    );
    expect(tier0Fail.decisions).toHaveLength(0);

    // injectProbes skips confirmed low-sigma prereqs and enforces 7-day pair cooldown after 3-day subskill cooldown clears
    const stConfPrereqPass = injectProbes(
      stConfirmedPrereq,
      dag,
      "dp.knapsack",
      "pass-conf-prereq",
      makeClock(t0),
    );
    expect(stConfPrereqPass.decisions).toHaveLength(0);

    const passPair1 = injectProbes(init, dag, "dp.knapsack", "pair-1", makeClock(t0));
    expect(passPair1.state.probe_queue).toHaveLength(1);
    const clearedQueueState = {
      ...passPair1.state,
      probe_queue: passPair1.state.probe_queue.map((p) => ({ ...p, completed: true })),
    };
    const passPairDay4 = injectProbes(
      clearedQueueState,
      dag,
      "dp.knapsack",
      "pair-2",
      makeClock(t0 + 4 * MS_PER_DAY),
    );
    expect(passPairDay4.decisions).toHaveLength(0);
  });

  it("detects LOW_INVENTORY (< 2 unseen) and MATERIAL_EXHAUSTED (0 unseen) only for subskills scheduled within 7 days", () => {
    const dag = loadDagForInv();
    const items = makeItemsForDag(dag);
    // Mark one item of ah.frequency_maps seen -> 1 unseen (LOW_INVENTORY)
    // Mark both items of dp.one_d seen -> 0 unseen (MATERIAL_EXHAUSTED)
    // Mark both items of tb.bit_ops seen -> NOT scheduled, so must NOT trigger
    const seen = [
      "ah.frequency_maps-easy-1",
      "dp.one_d-easy-1",
      "dp.one_d-med-1",
      "tb.bit_ops-easy-1",
      "tb.bit_ops-med-1",
    ];
    const gaps = detectInventoryGaps(
      ["ah.frequency_maps", "dp.one_d", "ah.prefix_sums"],
      items,
      seen,
      makeClock(1_767_254_400_000),
    );
    expect(gaps).toHaveLength(2);
    expect(gaps.find((g) => g.subskill_id === "ah.frequency_maps")?.status).toBe("LOW_INVENTORY");
    expect(gaps.find((g) => g.subskill_id === "dp.one_d")?.status).toBe("MATERIAL_EXHAUSTED");
    expect(gaps.find((g) => g.subskill_id === "tb.bit_ops")).toBeUndefined();
  });
});

function loadDagForInv() {
  return makeBaseState().dag;
}
