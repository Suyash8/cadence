// tests/unit/ux-modules.test.ts — Engine-to-UX Modules & Keyboard Chord State Machine
import { describe, expect, it } from "vitest";
import { ChordStateMachine, isEditableTarget } from "@/lib/keyboard/chordManager";
import { computeFsrsPreviews, formatInterval } from "@/lib/ux/fsrsPreview";
import { LOOP_TEMPLATES, simulateHiringOdds } from "@/lib/ux/monteCarloReadiness";
import { translateSkillTelemetry } from "@/lib/ux/telemetryTranslator";

describe("Cadence 2.0 Engine-to-UX Modules", () => {
  it("translates raw telemetry into human-readable statuses with zero NaN or negative hours", () => {
    expect(
      translateSkillTelemetry({
        pKnown: 0,
        stabilityDays: 0,
        hoursUntilBelow80: -5,
        isTopBottleneck: false,
        marginalOddsGainPct: 0,
        attempts: 0,
      }).kind,
    ).toBe("uncalibrated");

    const bottle = translateSkillTelemetry({
      pKnown: 0.42,
      stabilityDays: 2,
      hoursUntilBelow80: 12,
      isTopBottleneck: true,
      marginalOddsGainPct: 6.4,
      attempts: 3,
    });
    expect(bottle.kind).toBe("bottleneck");
    expect(bottle.detail).toContain("+6.4% Loop Pass Odds");

    const mastered = translateSkillTelemetry({
      pKnown: 0.88,
      stabilityDays: 10,
      hoursUntilBelow80: 96,
      isTopBottleneck: false,
      marginalOddsGainPct: 0.5,
      attempts: 5,
    });
    expect(mastered.kind).toBe("mastered");
  });

  it("computes strictly monotonic FSRS-4.5 interval previews", () => {
    const opts = computeFsrsPreviews({ stability: 2.0, difficulty: 5.0, reps: 2, lapses: 0 });
    expect(opts).toHaveLength(4);
    expect(opts[0]!.nextStabilityDays).toBeLessThan(opts[1]!.nextStabilityDays);
    expect(opts[1]!.nextStabilityDays).toBeLessThan(opts[2]!.nextStabilityDays);
    expect(opts[2]!.nextStabilityDays).toBeLessThan(opts[3]!.nextStabilityDays);
    expect(formatInterval(10)).toBe("10m");
    expect(formatInterval(180)).toBe("3h");
    expect(formatInterval(4320)).toBe("3d");
  });

  it("runs deterministic 1,000-loop Monte Carlo hiring odds simulation", () => {
    const skills = [
      { skillId: "dsa_1", domain: "DSA" as const, weight: 3, pKnown: 0.8 },
      { skillId: "sql_1", domain: "SQL" as const, weight: 3, pKnown: 0.75 },
      { skillId: "cs_1", domain: "CS" as const, weight: 3, pKnown: 0.85 },
    ];
    const runA = simulateHiringOdds(skills, LOOP_TEMPLATES[0]!, 1000, 42);
    const runB = simulateHiringOdds(skills, LOOP_TEMPLATES[0]!, 1000, 42);
    expect(runA).toEqual(runB);
    expect(runA.passOddsPct).toBeGreaterThan(50);
    expect(runA.histogram.reduce((a, b) => a + b, 0)).toBe(1000);
  });

  it("dispatches G+T chord within 800ms, expires after 850ms, and suppresses inside CodeMirror", () => {
    const sm = new ChordStateMachine();
    expect(sm.handleKey("g", 1000)).toEqual({ kind: "armed" });
    expect(sm.handleKey("t", 1400)).toEqual({ kind: "navigate", path: "/today" });

    expect(sm.handleKey("g", 2000)).toEqual({ kind: "armed" });
    expect(sm.handleKey("t", 2850)).toEqual({ kind: "none" });

    expect(
      isEditableTarget({ tagName: "DIV", closest: (s) => (s === ".cm-editor" ? {} : null) }),
    ).toBe(true);
    expect(isEditableTarget({ tagName: "INPUT" })).toBe(true);
    expect(isEditableTarget({ tagName: "MAIN", closest: () => null })).toBe(false);
  });
});
