// src/lib/ux/studio-signals.ts
//
// The two engine readings the studio shows — the wheel-spinning band and the pedagogy arm —
// used to be recomputed every second because they were keyed on the session clock. Neither
// reading changes because a second passed; they change when something happens to the learner
// (a hint opened, a run finished, a miss recorded). This module is the one place that turns
// those events plus the current clock reading into both signals, so the page can recompute on
// events and a test can prove the band and the arm still move when they should.
import {
  classifyStruggleMicroMl,
  type StruggleIntervention,
  type StruggleState,
} from "@/domain/engine/wheel-spinning-ml";
import { selectPedagogyArm, type LinUcbArm } from "@/domain/engine/pedagogy-bandit";

export interface StudioSignalsInput {
  /** Current session time, read from the clock's ref at event time. */
  elapsedSec: number;
  parCompetentSec: number;
  idlePauseSecMax: number;
  consecutiveMisses: number;
  /** True when the last local run passed its public cases. */
  lastRunPassed: boolean;
  hintsUnlocked: number;
  /** Overall mastery 0..1 from the plan summary. */
  masteryNorm: number;
  /** Item difficulty 0..1 against the 900..2000 elo band. */
  difficultyNorm: number;
  arms: readonly LinUcbArm[];
}

export interface StudioSignals {
  struggle: {
    state: StruggleState;
    probWheelSpin: number;
    intervention: StruggleIntervention;
  };
  pedagogy: { armIndex: number; ucbScores: number[] };
}

/** The engine's fatigue term: 45 minutes to full fatigue. */
export function fatigueFromElapsed(elapsedSec: number): number {
  return Math.min(1, Math.max(0, elapsedSec / 2700));
}

export function computeStudioSignals(input: StudioSignalsInput): StudioSignals {
  const struggle = classifyStruggleMicroMl({
    elapsedSec: input.elapsedSec,
    parCompetentSec: input.parCompetentSec,
    idlePauseSecMax: input.idlePauseSecMax,
    consecutiveSameErrorRuns: input.consecutiveMisses,
    astEditOscillationScore: input.consecutiveMisses >= 2 ? 0.65 : 0.1,
    testPassRatioSlope: input.lastRunPassed ? 0.5 : 0,
    hintHoverCount: input.hintsUnlocked,
  });

  const pedagogy = selectPedagogyArm(
    input.arms,
    [1, input.masteryNorm, input.difficultyNorm, fatigueFromElapsed(input.elapsedSec)],
    0.65,
  );

  return { struggle, pedagogy };
}
