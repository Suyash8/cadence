import { describe, expect, it } from "vitest";
import { computeSensitivity, simulateLoop } from "../../src/domain/engine/simulator";
import { loadLoopProfile, makeAttempt, makeBaseState } from "./helpers";

describe("Monte Carlo hiring-loop simulator", () => {
  it("runs deterministically from state_version + profile.id and returns Wilson 95% CIs + assumptions", () => {
    const { dag, state: init } = makeBaseState();
    const profile = loadLoopProfile("standard-swe-loop");

    const r1 = simulateLoop(init, profile, dag);
    const r2 = simulateLoop(init, profile, dag);

    expect(r1).toEqual(r2);
    expect(r1.assumptions.runs).toBe(1000);
    expect(r1.assumptions.correlated_subskill_draws).toBe(true);
    expect(r1.overall_pass_probability).toBeGreaterThanOrEqual(0);
    expect(r1.overall_pass_probability).toBeLessThanOrEqual(1);
    expect(r1.overall_ci95.lower).toBeLessThanOrEqual(r1.overall_pass_probability);
    expect(r1.overall_ci95.upper).toBeGreaterThanOrEqual(r1.overall_pass_probability);
    expect(r1.rounds).toHaveLength(profile.rounds.length);
  });

  it("raises pass probability when skill Elos increase, applies pressure collapse penalty, and ranks top 3 CRN sensitivity levers", () => {
    const { dag, state: lowState } = makeBaseState();
    const pressureAttempts = [
      ...Array.from({ length: 8 }, (_, i) =>
        makeAttempt({ event_id: `u-${i}`, timed: false, solved: true, hints_used: 0 }),
      ),
      ...Array.from({ length: 8 }, (_, i) =>
        makeAttempt({ event_id: `t-${i}`, timed: true, solved: false, hints_used: 0 }),
      ),
    ];
    const pressuredState = {
      ...lowState,
      attempts: pressureAttempts,
    };
    const highState = {
      ...lowState,
      state_version: lowState.state_version + 1,
      skills: Object.fromEntries(
        Object.entries(lowState.skills).map(([k, v]) => [k, { ...v, elo: 2400, sigma: 80 }]),
      ),
    };
    const profile = loadLoopProfile("systems-backend-loop");

    const simLow = simulateLoop(lowState, profile, dag, { runs: 200 });
    const simPressured = simulateLoop(pressuredState, profile, dag, { runs: 200 });
    const simHigh = simulateLoop(highState, profile, dag, { runs: 200 });
    expect(simHigh.overall_pass_probability).toBeGreaterThan(simLow.overall_pass_probability);
    expect(simPressured.assumptions.pressure_collapse_used).toBeGreaterThan(0);

    const top3 = computeSensitivity(lowState, profile, dag, { runs: 150 });
    expect(top3).toHaveLength(3);
    expect((top3[0]?.delta_per_hour ?? 0) >= (top3[1]?.delta_per_hour ?? 0)).toBe(true);
    // Maxed out 2400 Elo yields empty sensitivity list since no subskill can rise +100
    expect(computeSensitivity(highState, profile, dag, { runs: 50 })).toHaveLength(0);

    // Also run sensitivity on standard-swe-loop (contains domain-wide sections without subskill_ids)
    const sweProfile = loadLoopProfile("standard-swe-loop");
    const sweTop3 = computeSensitivity(lowState, sweProfile, dag, { runs: 50 });
    expect(sweTop3).toHaveLength(3);

    // Fallback defaults when a skill entry is absent
    const partialState = { ...lowState, skills: {} };
    const partialSim = simulateLoop(partialState, sweProfile, dag, { runs: 20 });
    expect(partialSim.rounds.length).toBeGreaterThan(0);
  });
});
