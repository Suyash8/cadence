import { describe, expect, it } from "vitest";
import {
  createPedagogyBanditArms,
  updateLinUcbArm,
} from "../../src/domain/engine/pedagogy-bandit";
import {
  computeStudioSignals,
  fatigueFromElapsed,
  type StudioSignalsInput,
} from "../../src/lib/ux/studio-signals";

function base(overrides: Partial<StudioSignalsInput> = {}): StudioSignalsInput {
  return {
    elapsedSec: 120,
    parCompetentSec: 900,
    idlePauseSecMax: 0,
    consecutiveMisses: 0,
    lastRunPassed: false,
    hintsUnlocked: 0,
    masteryNorm: 0.4,
    difficultyNorm: 0.35,
    arms: createPedagogyBanditArms(),
    ...overrides,
  };
}

describe("studio signals", () => {
  it("is deterministic for the same inputs, so an unchanged tick cannot move the band", () => {
    const a = computeStudioSignals(base());
    const b = computeStudioSignals(base());
    expect(a).toEqual(b);
  });

  it("moves the band when a miss is recorded", () => {
    const calm = computeStudioSignals(base({ consecutiveMisses: 0 }));
    const missing = computeStudioSignals(base({ consecutiveMisses: 4 }));
    expect(calm.struggle).not.toEqual(missing.struggle);
    expect(missing.struggle.probWheelSpin).toBeGreaterThanOrEqual(calm.struggle.probWheelSpin);
  });

  it("moves the band when hints are opened", () => {
    const none = computeStudioSignals(base({ hintsUnlocked: 0 }));
    const hinted = computeStudioSignals(base({ hintsUnlocked: 3 }));
    expect(none.struggle.probWheelSpin).not.toBe(hinted.struggle.probWheelSpin);
  });

  it("reads FLOW once a run passes, which is what a run event should do", () => {
    const failing = computeStudioSignals(base({ consecutiveMisses: 3 }));
    const passing = computeStudioSignals(base({ consecutiveMisses: 3, lastRunPassed: true }));
    expect(passing.struggle.state).toBe("FLOW");
    expect(failing.struggle.state).not.toBe("FLOW");
  });

  it("keeps the arm stable when only the clock advances past the fatigue band", () => {
    // Fatigue is a smooth term, not a cliff: the arm must not flap because a second passed.
    const early = computeStudioSignals(base({ elapsedSec: 60 }));
    const later = computeStudioSignals(base({ elapsedSec: 66 }));
    expect(later.pedagogy.armIndex).toBe(early.pedagogy.armIndex);
  });

  it("can move the arm when the learner's evidence changes", () => {
    // Fresh arms are identical, so context cannot separate them: train two of them first, the
    // way a real session does, then check the reading follows the context.
    const arms = createPedagogyBanditArms();
    for (let i = 0; i < 20; i += 1) {
      updateLinUcbArm(arms[0]!, [1, 0.95, 0.05, 0.2], 1);
      updateLinUcbArm(arms[2]!, [1, 0.05, 0.95, 0.8], 1);
    }
    const easy = computeStudioSignals(
      base({ arms, masteryNorm: 0.95, difficultyNorm: 0.05 }),
    );
    const hard = computeStudioSignals(
      base({ arms, masteryNorm: 0.05, difficultyNorm: 0.95 }),
    );
    expect(hard.pedagogy.ucbScores).not.toEqual(easy.pedagogy.ucbScores);
    expect(easy.pedagogy.armIndex).not.toBe(hard.pedagogy.armIndex);
  });

  it("reaches full fatigue at 45 minutes and never exceeds it", () => {
    expect(fatigueFromElapsed(0)).toBe(0);
    expect(fatigueFromElapsed(2700)).toBe(1);
    expect(fatigueFromElapsed(9999)).toBe(1);
    expect(fatigueFromElapsed(-5)).toBe(0);
  });
});
