import { describe, expect, it } from "vitest";
import {
  applyDiagnosticDomainSeeds,
  bToDifficulty,
  checkLevelBelowFloor,
  estimateThetaEap,
  fisherInformation,
  irtProbability,
  selectNextIrtItem,
  shouldStopDomainDiagnostic,
  thetaToElo,
  type IrtItem,
} from "../../src/domain/engine/irt";
import { makeAttempt, makeBaseState, makeClock } from "./helpers";
import { applyAttempt } from "../../src/domain/engine/skill-model";

describe("3PL IRT adaptive diagnostic", () => {
  it("computes 3PL probability, Fisher information, and EAP estimates on 61-point grid", () => {
    expect(irtProbability(0, 0, 3.0, 0.25)).toBeCloseTo(0.625, 6);
    expect(fisherInformation(0, 0, 3.0, 0.25)).toBeGreaterThan(0);
    expect(fisherInformation(0, 0, 1.0, 1.0)).toBe(0);

    const highAbility = estimateThetaEap([
      { b: -1.0, correct: true },
      { b: 0.0, correct: true },
      { b: 1.0, correct: true },
      { b: 1.5, correct: true },
    ]);
    expect(highAbility.theta).toBeGreaterThan(0.8);
    expect(highAbility.se).toBeLessThan(0.9);
    expect(highAbility.posterior).toHaveLength(61);

    const lowAbility = estimateThetaEap([
      { b: -1.5, correct: false },
      { b: -0.5, correct: false },
      { b: 0.0, correct: false },
      { b: 0.5, correct: false },
    ]);
    expect(lowAbility.theta).toBeLessThan(-0.8);
  });

  it("selects maximum Fisher information item and breaks ties by lexicographical id", () => {
    const bank: IrtItem[] = [
      { id: "dsa-b", domain: "dsa", subskill_id: "ah.frequency_maps", b: 0.2 },
      { id: "dsa-a", domain: "dsa", subskill_id: "ah.prefix_sums", b: 0.2 },
      { id: "dsa-far", domain: "dsa", subskill_id: "dp.one_d", b: 2.5 },
      { id: "sql-1", domain: "sql", subskill_id: "sql.joins", b: 0.2 },
    ];
    const picked = selectNextIrtItem("dsa", 0.0, bank, []);
    expect(picked?.id).toBe("dsa-a");

    const picked2 = selectNextIrtItem("dsa", 0.0, bank, ["dsa-a"]);
    expect(picked2?.id).toBe("dsa-b");

    expect(selectNextIrtItem("dsa", 0.0, bank, ["dsa-a", "dsa-b", "dsa-far"])).toBeNull();
  });

  it("enforces domain stopping rules, Elo mapping, LEVEL_BELOW_FLOOR, and domain seeding", () => {
    expect(shouldStopDomainDiagnostic("dsa", 3, 0.39)).toBe(true);
    expect(shouldStopDomainDiagnostic("dsa", 8, 0.65)).toBe(true);
    expect(shouldStopDomainDiagnostic("sql", 3, 0.55)).toBe(true);
    expect(shouldStopDomainDiagnostic("core_cs", 4, 0.55)).toBe(false);

    expect(thetaToElo(0)).toBe(1500);
    expect(thetaToElo(-1.5)).toBe(1200);
    expect(bToDifficulty(1.0)).toBe(1700);

    expect(checkLevelBelowFloor(-1.2, 0.45, [])).toBe(true);
    expect(
      checkLevelBelowFloor(0.2, 0.35, [
        { subskill_id: "ah.frequency_maps", difficulty_elo: 1200, solved: false },
        { subskill_id: "sw.fixed", difficulty_elo: 1250, solved: false },
        { subskill_id: "gr.traversal_grid", difficulty_elo: 1300, solved: true },
      ]),
    ).toBe(true);
    expect(checkLevelBelowFloor(0.0, 0.4, [])).toBe(false);

    const { dag, state: init } = makeBaseState();
    const withOneTested = applyAttempt(
      init,
      makeAttempt({ event_id: "tested", subskills: ["ah.frequency_maps"], elo: 1200 } as never),
      { dag },
      makeClock(init.created_at),
    ).state;
    const preTestedElo = withOneTested.skills["ah.frequency_maps"]?.elo;
    const seeded = applyDiagnosticDomainSeeds(
      withOneTested,
      dag,
      { dsa: 1.0, sql: -0.5 },
      makeClock(init.created_at),
    ).state;

    // Untested DSA subskills seeded to 1700 with sigma=300 and UNVERIFIED
    expect(seeded.skills["dp.one_d"]?.elo).toBe(1700);
    expect(seeded.skills["dp.one_d"]?.sigma).toBe(300);
    expect(seeded.skills["dp.one_d"]?.verification_state).toBe("UNVERIFIED");
    // Untested SQL seeded to 1400
    expect(seeded.skills["sql.joins"]?.elo).toBe(1400);
    // Already-tested subskill is not overwritten
    expect(seeded.skills["ah.frequency_maps"]?.elo).toBe(preTestedElo);

    // Empty domainEstimates is a no-op
    const emptySeed = applyDiagnosticDomainSeeds(init, dag, {}, makeClock(init.created_at));
    expect(emptySeed.decisions).toHaveLength(0);
  });
});
