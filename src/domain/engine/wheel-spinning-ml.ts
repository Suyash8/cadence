// src/domain/engine/wheel-spinning-ml.ts — Beck-Gong Real-Time Behavioral Micro-ML (< 0.1ms)

export interface EditorTelemetryWindow {
  readonly elapsedSec: number;
  readonly parCompetentSec: number;
  readonly idlePauseSecMax: number; // longest unbroken thinking pause
  readonly consecutiveSameErrorRuns: number; // identical compile/test failure streak
  readonly astEditOscillationScore: number; // [0..1] adding then deleting same lines repeatedly
  readonly testPassRatioSlope: number; // delta(tests_passed / total) over last 3 runs
  readonly hintHoverCount: number; // hovered hint drawer without opening
}

export type StruggleState = "FLOW" | "PRODUCTIVE_STRUGGLE" | "WHEEL_SPINNING" | "FRUSTRATION_RISK";

export type StruggleIntervention =
  | "NONE"
  | "OFFER_TIER1_NUDGE"
  | "SURFACE_WORKED_TRACE"
  | "INJECT_PREREQ_BRIDGE";

export function classifyStruggleMicroMl(t: EditorTelemetryWindow): {
  state: StruggleState;
  probWheelSpin: number;
  intervention: StruggleIntervention;
} {
  // Never interrupt active productive momentum (INV-11)
  if (t.testPassRatioSlope > 0.25) {
    return { state: "FLOW", probWheelSpin: 0.08, intervention: "NONE" };
  }

  const timeRatio = t.elapsedSec / Math.max(60, t.parCompetentSec);
  const z =
    -2.45 +
    1.35 * Math.max(0, timeRatio - 0.75) +
    0.92 * Math.min(4, Math.max(0, t.consecutiveSameErrorRuns)) +
    1.8 * Math.min(1, Math.max(0, t.astEditOscillationScore)) -
    2.1 * Math.max(0, t.testPassRatioSlope) +
    0.38 * Math.min(3, Math.max(0, t.idlePauseSecMax) / 90) +
    0.25 * Math.min(4, Math.max(0, t.hintHoverCount));

  const prob = 1 / (1 + Math.exp(-z));

  if (prob >= 0.82 && t.consecutiveSameErrorRuns >= 3) {
    return { state: "FRUSTRATION_RISK", probWheelSpin: prob, intervention: "INJECT_PREREQ_BRIDGE" };
  }
  if (prob >= 0.65) {
    return { state: "WHEEL_SPINNING", probWheelSpin: prob, intervention: "SURFACE_WORKED_TRACE" };
  }
  if (prob >= 0.35 || t.testPassRatioSlope > 0) {
    return { state: "PRODUCTIVE_STRUGGLE", probWheelSpin: prob, intervention: "NONE" };
  }
  return { state: "FLOW", probWheelSpin: prob, intervention: "NONE" };
}
