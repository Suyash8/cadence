import { describe, expect, it } from "vitest";
import { MS_PER_DAY, MS_PER_HOUR } from "../../src/domain/engine/constants";
import { computeOutcomeScore, getEffectiveEvidenceWeight } from "../../src/domain/engine/evidence";
import { computeIdleSigma, updateElo, updateSigma } from "../../src/domain/engine/elo";
import { updateBkt } from "../../src/domain/engine/bkt";
import {
  applyAttempt,
  applyDecay,
  applyIdleGrowth,
  cloneEngineState,
  evaluateVerificationState,
  replayEvents,
} from "../../src/domain/engine/skill-model";
import { makeAttempt, makeBaseState, makeClock } from "./helpers";

describe("skill-model, evidence tiers, Elo, sigma, BKT & verification state machine", () => {
  it("applies evidence tier weights and 0.5x fast-MCQ guess penalty", () => {
    expect(getEffectiveEvidenceWeight("T1", false, null, null)).toEqual({
      weight: 1.0,
      fastGuessPenalty: false,
    });
    expect(getEffectiveEvidenceWeight("T2", false, null, null)).toEqual({
      weight: 0.8,
      fastGuessPenalty: false,
    });
    expect(getEffectiveEvidenceWeight("T3", true, 3000, 20000)).toEqual({
      weight: 0.25,
      fastGuessPenalty: true,
    });
    expect(getEffectiveEvidenceWeight("T4", false, null, null)).toEqual({
      weight: 0.25,
      fastGuessPenalty: false,
    });
  });

  it("computes outcome score S across par ratios, hints, and failure", () => {
    expect(computeOutcomeScore(true, 0, 14, 20)).toBe(1.0);
    expect(computeOutcomeScore(true, 0, 25, 20)).toBe(0.85);
    expect(computeOutcomeScore(true, 0, 30, 20)).toBe(0.7);
    expect(computeOutcomeScore(true, 1, 10, 20)).toBe(0.55);
    expect(computeOutcomeScore(true, 2, 10, 20)).toBe(0.35);
    expect(computeOutcomeScore(true, 4, 10, 20)).toBe(0.2);
    expect(computeOutcomeScore(false, 0, 10, 20)).toBe(0);
  });

  it("matches §4.5 arithmetic sanity on sigma: 1 archetype cannot confirm, 2 archetypes + 1 repeat can", () => {
    // 3 clean T1 solves in 1 archetype: 300 * 0.80 * 0.95 * 0.95 = 216.6 > 190
    let s1 = 300;
    s1 = updateSigma(s1, true, 1.0);
    s1 = updateSigma(s1, false, 1.0);
    s1 = updateSigma(s1, false, 1.0);
    expect(s1).toBeCloseTo(216.6, 4);
    expect(s1).toBeGreaterThan(190);

    // 2 archetypes + 1 repeat: 300 * 0.80 * 0.80 * 0.95 = 182.4 <= 190
    let s2 = 300;
    s2 = updateSigma(s2, true, 1.0);
    s2 = updateSigma(s2, true, 1.0);
    s2 = updateSigma(s2, false, 1.0);
    expect(s2).toBeCloseTo(182.4, 4);
    expect(s2).toBeLessThanOrEqual(190);
  });

  it("requires 3 counted T1/T2 solves, >= 2 archetypes, >= 48h spacing, sigma <= 190, and p_mastery >= 0.80 for CONFIRMED", () => {
    const { dag, state: init } = makeBaseState(1_767_254_400_000);
    const t0 = 1_767_254_400_000;

    // 3 solves in 1 archetype even spaced > 48h cannot confirm (sigma = 216.6 > 190, distinct_archetypes = 1)
    let st = init;
    for (let i = 0; i < 3; i += 1) {
      const t = t0 + i * 30 * MS_PER_HOUR;
      st = applyAttempt(
        st,
        makeAttempt({
          event_id: `single-arch-${i}`,
          item_id: `item-${i}`,
          archetype: "same_arch",
          occurred_at: t,
        }),
        { dag },
        makeClock(t),
      ).state;
    }
    expect(st.skills["ah.frequency_maps"]?.verification_state).toBe("PROVISIONAL");

    // 2 archetypes + 1 repeat within < 48h cannot confirm yet
    let st2 = init;
    const tShort = [t0, t0 + 2 * MS_PER_HOUR, t0 + 4 * MS_PER_HOUR];
    const archs = ["arch_1", "arch_2", "arch_1"];
    for (let i = 0; i < 3; i += 1) {
      const t = tShort[i] ?? t0;
      st2 = applyAttempt(
        st2,
        makeAttempt({
          event_id: `short-${i}`,
          item_id: `sitem-${i}`,
          archetype: archs[i] ?? "arch_1",
          occurred_at: t,
        }),
        { dag },
        makeClock(t),
      ).state;
    }
    expect(st2.skills["ah.frequency_maps"]?.verification_state).toBe("PROVISIONAL");

    // 4th solve >= 48h after earliest counted solve pushes state to CONFIRMED
    const tLater = t0 + 49 * MS_PER_HOUR;
    const confirmedState = applyAttempt(
      st2,
      makeAttempt({
        event_id: "confirm-4",
        item_id: "sitem-4",
        archetype: "arch_2",
        occurred_at: tLater,
      }),
      { dag },
      makeClock(tLater),
    ).state;
    const confirmedSkill = confirmedState.skills["ah.frequency_maps"];
    expect(confirmedSkill?.verification_state).toBe("CONFIRMED");
    expect(confirmedSkill?.sigma).toBeLessThanOrEqual(190);
    expect(confirmedSkill?.p_mastery).toBeGreaterThanOrEqual(0.8);
  });

  it("transitions CONFIRMED -> DECAYING on 2 consecutive easy fails or low retrievability, and recovers at R >= 0.90", () => {
    const { dag, state: init } = makeBaseState(1_767_254_400_000);
    const t0 = 1_767_254_400_000;
    let st = init;
    const times = [t0, t0 + 10 * MS_PER_HOUR, t0 + 50 * MS_PER_HOUR];
    const archs = ["a1", "a2", "a1"];
    for (let i = 0; i < 3; i += 1) {
      const t = times[i] ?? t0;
      st = applyAttempt(
        st,
        makeAttempt({
          event_id: `c-${i}`,
          item_id: `citem-${i}`,
          archetype: archs[i] ?? "a1",
          difficulty_elo: 1600,
          occurred_at: t,
        }),
        { dag },
        makeClock(t),
      ).state;
    }
    expect(st.skills["ah.frequency_maps"]?.verification_state).toBe("CONFIRMED");

    // 2 consecutive easy fails (D <= elo - 100) trigger DECAYING
    const curElo = st.skills["ah.frequency_maps"]?.elo ?? 1200;
    st = applyAttempt(
      st,
      makeAttempt({
        event_id: "ef-1",
        item_id: "ef-item-1",
        solved: false,
        difficulty_elo: curElo - 150,
        occurred_at: t0 + 55 * MS_PER_HOUR,
      }),
      { dag },
      makeClock(t0 + 55 * MS_PER_HOUR),
    ).state;
    st = applyAttempt(
      st,
      makeAttempt({
        event_id: "ef-2",
        item_id: "ef-item-2",
        solved: false,
        difficulty_elo: curElo - 150,
        occurred_at: t0 + 56 * MS_PER_HOUR,
      }),
      { dag },
      makeClock(t0 + 56 * MS_PER_HOUR),
    ).state;
    expect(st.skills["ah.frequency_maps"]?.verification_state).toBe("DECAYING");

    // Clean timed review recovers back to CONFIRMED when R >= 0.90 & p_mastery >= 0.80
    for (let k = 0; k < 2; k += 1) {
      const t = t0 + (60 + k) * MS_PER_HOUR;
      st = applyAttempt(
        st,
        makeAttempt({
          event_id: `rec-${k}`,
          item_id: `citem-0`,
          archetype: "a1",
          difficulty_elo: 1500,
          occurred_at: t,
        }),
        { dag },
        makeClock(t),
      ).state;
    }
    expect(st.skills["ah.frequency_maps"]?.verification_state).toBe("CONFIRMED");

    // Long idle gap triggers applyDecay CONFIRMED -> DECAYING and applyIdleGrowth
    const farFuture = t0 + 200 * MS_PER_DAY;
    const decayed = applyDecay(st, makeClock(farFuture)).state;
    expect(decayed.skills["ah.frequency_maps"]?.verification_state).toBe("DECAYING");

    const idleGrown = applyIdleGrowth(decayed, makeClock(farFuture)).state;
    expect(idleGrown.skills["ah.frequency_maps"]?.sigma).toBe(300);
    expect(computeIdleSigma(180, 7)).toBe(180);
    expect(computeIdleSigma(180, 12)).toBe(190);
  });

  it("handles BKT tempered hint exponents, Elo clamping, and byte-identical event replay", () => {
    const b1 = updateBkt(0.5, true, 1.0, 1, false);
    const b2 = updateBkt(0.5, true, 1.0, 2, true);
    expect(b1.exponent).toBeCloseTo(0.4, 6);
    expect(b2.exponent).toBeCloseTo(0.2, 6);

    const eloLow = updateElo(800, 300, 1600, 0, 1.0);
    expect(eloLow.nextElo).toBe(800);
    const eloHigh = updateElo(2400, 300, 1200, 1, 1.0);
    expect(eloHigh.nextElo).toBe(2400);

    const { dag, state: init } = makeBaseState(1_767_254_400_000);
    const events = [
      makeAttempt({ event_id: "e1", item_id: "i1", occurred_at: 1_767_254_400_000 }),
      makeAttempt({
        event_id: "e2",
        item_id: "i2",
        solved: false,
        hints_used: 0,
        occurred_at: 1_767_260_000_000,
      }),
      makeAttempt({
        event_id: "e3",
        item_id: "i3",
        tier: "T2",
        hints_used: 1,
        occurred_at: 1_767_300_000_000,
      }),
    ];

    let live = init;
    for (const ev of events) {
      live = applyAttempt(live, ev, { dag }, makeClock(ev.occurred_at)).state;
    }
    const replayed = replayEvents(init, events, { dag });
    expect(JSON.stringify(replayed)).toBe(JSON.stringify(live));

    // Exercise no-op idle growth, no-op decay, unknown subskill event, and unverified evaluateVerificationState
    const noIdle = applyIdleGrowth(init, makeClock(init.created_at));
    expect(noIdle.decisions).toHaveLength(0);
    const noDecay = applyDecay(init, makeClock(init.created_at));
    expect(noDecay.decisions).toHaveLength(0);
    const unknownSub = applyAttempt(
      init,
      makeAttempt({ subskills: ["does.not.exist"] }),
      { dag },
      makeClock(init.created_at),
    );
    expect(unknownSub.decisions).toHaveLength(0);
    expect(evaluateVerificationState(init.skills["ah.frequency_maps"]!, "UNVERIFIED", false)).toBe(
      "UNVERIFIED",
    );
    expect(
      evaluateVerificationState(
        {
          ...init.skills["ah.frequency_maps"]!,
          last_evidence_at: init.created_at,
          skill_retrievability: 0.7,
        },
        "DECAYING",
        true,
      ),
    ).toBe("DECAYING");

    const cloned = cloneEngineState({
      ...init,
      carry_over_items: [
        {
          item_id: "c1",
          position: 0,
          subskills: ["ah.frequency_maps"],
          block: "core",
          badge: "CORE",
          expected_minutes: 15,
          difficulty_elo: 1200,
          priority_value: 1,
          mandatory: true,
          completed: false,
          is_hard_prereq: false,
        },
      ],
      plan_hints: [
        {
          id: "h1",
          subskill_id: "ah.frequency_maps",
          priority_multiplier: 1.5,
          expires_at: init.created_at + MS_PER_DAY,
          reason: "test",
        },
      ],
      bridge_requests: [
        {
          prompt_id: "p1",
          trigger: "LOW_INVENTORY",
          scope: "ah.frequency_maps",
          status: "open",
          created_at: init.created_at,
          expires_at: init.created_at + MS_PER_DAY,
          dismissed_at: null,
        },
      ],
    });
    expect(cloned.carry_over_items).toHaveLength(1);
    expect(cloned.plan_hints).toHaveLength(1);
    expect(cloned.bridge_requests).toHaveLength(1);
  });
});
