import { describe, expect, it } from "vitest";
import { createMulberry32, sampleStandardNormal } from "../../src/domain/rng";
import { IRT_CONSTANTS, MS_PER_DAY, MS_PER_HOUR } from "../../src/domain/engine/constants";
import {
  bToDifficulty,
  estimateThetaEap,
  irtProbability,
  selectNextIrtItem,
  shouldStopDomainDiagnostic,
  type IrtItem,
} from "../../src/domain/engine/irt";
import { buildDailyPlan, closeDay } from "../../src/domain/engine/scheduler";
import { applyAttempt, applyDecay, replayEvents } from "../../src/domain/engine/skill-model";
import type { AttemptEvent } from "../../src/domain/types";
import {
  loadTrackWeights,
  makeAttempt,
  makeBaseState,
  makeClock,
  makeItemsForDag,
} from "./helpers";

function buildSyntheticIrtBank(): IrtItem[] {
  const bank: IrtItem[] = [];
  for (let i = 0; i < 24; i += 1) {
    const b = -2.4 + (4.8 * i) / 23;
    bank.push({
      id: `irt-dsa-${i.toString().padStart(2, "0")}`,
      domain: "dsa",
      subskill_id: "ah.frequency_maps",
      b,
      a: IRT_CONSTANTS.A,
      c: IRT_CONSTANTS.C_MCQ,
    });
  }
  return bank;
}

describe("§4.14 Synthetic-learner quality suite", () => {
  it("recovers domain theta within +/-0.5 for >= 90% of seeded N(0,1) learners across Session A + B diagnostic", () => {
    const bank = buildSyntheticIrtBank();
    const totalLearners = 200;
    const popRng = createMulberry32(42);
    let withinHalf = 0;

    for (let i = 0; i < totalLearners; i += 1) {
      const trueTheta = Math.max(-2.0, Math.min(2.0, sampleStandardNormal(popRng)));
      const rng = createMulberry32(5000 + i);
      const answeredIds: string[] = [];
      const responses: Array<{ b: number; correct: boolean; a: number; c: number }> = [];
      let currentTheta = 0;
      let se = 1.0;

      // Session A: Adaptive MCQ probe (c = 0.25, up to 8 items or SE < 0.40)
      while (!shouldStopDomainDiagnostic("dsa", answeredIds.length, se)) {
        const item = selectNextIrtItem("dsa", currentTheta, bank, answeredIds);
        if (!item) break;
        answeredIds.push(item.id);
        const p = irtProbability(trueTheta, item.b, IRT_CONSTANTS.A, IRT_CONSTANTS.C_MCQ);
        const correct = rng.next() < p;
        responses.push({ b: item.b, correct, a: IRT_CONSTANTS.A, c: IRT_CONSTANTS.C_MCQ });
        const est = estimateThetaEap(responses);
        currentTheta = est.theta;
        se = est.se;
      }

      // Session B: 3 timed coding probes (c = 0) centered around provisional theta
      for (const offset of [-0.4, 0.0, 0.4]) {
        const b = Math.max(-2.5, Math.min(2.5, currentTheta + offset));
        const p = irtProbability(trueTheta, b, IRT_CONSTANTS.A, IRT_CONSTANTS.C_CODING);
        const correct = rng.next() < p;
        responses.push({ b, correct, a: IRT_CONSTANTS.A, c: IRT_CONSTANTS.C_CODING });
        const est = estimateThetaEap(responses);
        currentTheta = est.theta;
        se = est.se;
      }

      if (Math.abs(currentTheta - trueTheta) <= 0.5) {
        withinHalf += 1;
      }
    }

    expect(withinHalf / totalLearners).toBeGreaterThanOrEqual(0.9);
  });

  it("simulates strong, guesser, lucky-hard-solve, and forgetting learners + scheduler budgets + replay equality", () => {
    const { dag, state: init } = makeBaseState();
    const weights = loadTrackWeights("systems-backend");
    const items = makeItemsForDag(dag);
    const t0 = init.created_at;

    // 1. Strong learner reaches CONFIRMED within 4 clean T1 attempts spaced >= 48h across 2 archetypes
    let strong = init;
    const strongEvents: AttemptEvent[] = [];
    for (let i = 0; i < 4; i += 1) {
      const t = t0 + i * 24 * MS_PER_HOUR;
      const ev = makeAttempt({
        event_id: `strong-${i}`,
        item_id: `strong-item-${i}`,
        archetype: i % 2 === 0 ? "arch_a" : "arch_b",
        difficulty_elo: 1500,
        elapsed_minutes: 12,
        par_minutes: 20,
        occurred_at: t,
      });
      strongEvents.push(ev);
      strong = applyAttempt(strong, ev, { dag }, makeClock(t)).state;
    }
    expect(strong.skills["ah.frequency_maps"]?.verification_state).toBe("CONFIRMED");
    expect(JSON.stringify(replayEvents(init, strongEvents, { dag }))).toBe(JSON.stringify(strong));

    // 2. Forgetting learner transitions CONFIRMED -> DECAYING after 120 days without review
    const forgotten = applyDecay(strong, makeClock(t0 + 120 * MS_PER_DAY)).state;
    expect(forgotten.skills["ah.frequency_maps"]?.verification_state).toBe("DECAYING");

    // 3. "One lucky hard solve" learner never reaches CONFIRMED
    const lucky = applyAttempt(
      init,
      makeAttempt({
        event_id: "lucky-hard",
        item_id: "hard-item",
        difficulty_elo: bToDifficulty(2.0),
        solved: true,
        hints_used: 0,
        occurred_at: t0,
      }),
      { dag },
      makeClock(t0),
    ).state;
    expect(lucky.skills["ah.frequency_maps"]?.verification_state).toBe("PROVISIONAL");

    // 3b. Guesser learner (chance-level MCQ and rare lucky coding guesses) never reaches CONFIRMED
    for (let seed = 1; seed <= 50; seed += 1) {
      const guessRng = createMulberry32(9000 + seed);
      let gState = init;
      let gTime = t0;
      for (let step = 0; step < 12; step += 1) {
        gTime += 24 * MS_PER_HOUR;
        const isMcq = step % 2 === 0;
        const solved = guessRng.next() < (isMcq ? 0.25 : 0.05);
        gState = applyAttempt(
          gState,
          makeAttempt({
            event_id: `syn-guess-${seed}-${step}`,
            item_id: `syn-guess-item-${step}`,
            tier: isMcq ? "T3" : "T1",
            is_mcq: isMcq,
            solved,
            archetype: Math.floor(step / 2) % 2 === 0 ? "a" : "b",
            occurred_at: gTime,
          }),
          { dag },
          makeClock(gTime),
        ).state;
      }
      expect(gState.skills["ah.frequency_maps"]?.verification_state).not.toBe("CONFIRMED");
    }

    // 4. Multi-day scheduler simulation never exceeds daily minute budgets
    let schedState = init;
    for (let day = 0; day < 7; day += 1) {
      const dateStr = `2026-01-0${day + 1}`;
      const dayClock = makeClock(t0 + day * MS_PER_DAY);
      const built = buildDailyPlan(schedState, dag, items, weights, dateStr, dayClock);
      const used = built.plan.items.reduce((acc, it) => acc + it.expected_minutes, 0);
      expect(used).toBeLessThanOrEqual(built.plan.planned_minutes);
      schedState = closeDay(built.state, dag, items, weights, dateStr, dayClock).state;
    }
  });
});
