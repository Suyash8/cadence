import { describe, expect, it } from "vitest";
import { MS_PER_HOUR } from "../../src/domain/engine/constants";
import {
  computeCognitiveProfile,
  shrinkAxis,
  wilsonInterval,
} from "../../src/domain/engine/profiler";
import type { AttemptEvent } from "../../src/domain/types";
import { makeAttempt } from "./helpers";

describe("cognitive profiler", () => {
  it("reports insufficient_data below minimum thresholds and applies shrinkage toward 25 above them", () => {
    expect(shrinkAxis(100, 5)).toBeCloseTo((5 * 100 + 5 * 25) / 10, 6);
    expect(wilsonInterval(0, 0, 1.96)).toEqual({ lower: 0, upper: 1, rate: 0 });

    const sparse = computeCognitiveProfile([makeAttempt()], "UTC");
    expect(sparse.axes.pattern_blindness.status).toBe("insufficient_data");
    expect(sparse.axes.implementation_friction.status).toBe("insufficient_data");
    expect(sparse.axes.constraint_blindness.status).toBe("insufficient_data");
    expect(sparse.axes.pressure_collapse.status).toBe("insufficient_data");
    expect(sparse.axes.calibration_drift.status).toBe("insufficient_data");
    expect(sparse.fatigue_inflection.status).toBe("insufficient_data");
    expect(sparse.what_works).toHaveLength(0);
  });

  it("computes all 5 axes, circadian bins, fatigue inflection, trap matrix, and What Works", () => {
    const baseMs = 1_767_254_400_000; // 2026-01-01T08:00:00Z (bin 2: 08:00-12:00 UTC)
    const attempts: AttemptEvent[] = [];

    // 8 untimed clean solves + 8 timed fails/assisted solves -> high Pressure Collapse
    for (let i = 0; i < 10; i += 1) {
      attempts.push(
        makeAttempt({
          event_id: `unt-${i}`,
          item_id: `u-${i}`,
          timed: false,
          solved: true,
          hints_used: 0,
          confidence: 5,
          tactic_arm: "think_first",
          session_id: "sess-1",
          session_elapsed_minutes: i * 4,
          occurred_at: baseMs + i * 60_000,
        }),
      );
    }

    for (let i = 0; i < 10; i += 1) {
      attempts.push(
        makeAttempt({
          event_id: `tim-${i}`,
          item_id: `t-${i}`,
          subskills: ["dp.one_d"],
          timed: true,
          solved: false,
          hints_used: 0,
          confidence: 5,
          pattern_correct: i % 2 === 0,
          failure_tags:
            i % 2 === 0
              ? ["off_by_one", "edge_case_overflow"]
              : ["wrong_pattern", "tle_complexity"],
          tactic_arm: "code_immediately",
          session_id: "sess-2",
          session_elapsed_minutes: 45 + i * 5,
          occurred_at: baseMs + 24 * MS_PER_HOUR + i * 60_000,
        }),
      );
    }

    // Add 12 more attempts in session 3 so fatigue inflection (>=30 attempts, >=3 sessions) fires
    for (let i = 0; i < 12; i += 1) {
      const minute = i * 8;
      attempts.push(
        makeAttempt({
          event_id: `fat-${i}`,
          item_id: `f-${i}`,
          timed: true,
          solved: minute < 40,
          hints_used: 0,
          confidence: 2,
          failure_tags: minute < 40 ? [] : ["implementation_bug"],
          pattern_correct: true,
          tactic_arm: minute < 40 ? "think_first" : "code_immediately",
          session_id: "sess-3",
          session_elapsed_minutes: minute,
          occurred_at: baseMs + 48 * MS_PER_HOUR + i * 60_000,
        }),
      );
    }

    const profile = computeCognitiveProfile(attempts, "UTC");
    expect(profile.axes.pattern_blindness.status).toBe("ok");
    expect(profile.axes.implementation_friction.status).toBe("ok");
    expect(profile.axes.constraint_blindness.status).toBe("ok");
    expect(profile.axes.pressure_collapse.status).toBe("ok");
    expect(profile.axes.pressure_collapse.value ?? 0).toBeGreaterThan(40);
    expect(profile.axes.calibration_drift.status).toBe("ok");

    // Bin 2 (08:00-12:00) has 32 attempts >= 8
    expect(profile.circadian_bins[2]?.shown).toBe(true);
    expect(profile.circadian_bins[0]?.shown).toBe(false);

    // Fatigue inflection
    expect(profile.fatigue_inflection.status).toBe("ok");
    expect(profile.fatigue_inflection.pre_clean_rate ?? 0).toBeGreaterThan(
      profile.fatigue_inflection.post_clean_rate ?? 1,
    );

    // Trap matrix & top tags
    expect(profile.trap_matrix["dp.one_d"]?.["off_by_one"]).toBe(5);
    expect(profile.top_trap_tags.length).toBeGreaterThan(0);

    // What Works: think_first vs code_immediately with non-overlapping Wilson 80% intervals
    expect(profile.what_works.length).toBe(1);
    expect(profile.what_works[0]?.better_arm).toBe("think_first");
    expect(profile.what_works[0]?.baseline_arm).toBe("code_immediately");
    expect(profile.what_works[0]?.disclaimer).toBe("observational, not causal");

    // Reversed alphabetical order (alpha_bad < zeta_good) and forward order (aaa_good < zzz_bad)
    const revAttempts: AttemptEvent[] = [
      ...Array.from({ length: 10 }, (_, i) =>
        makeAttempt({ event_id: `ab-${i}`, solved: false, tactic_arm: "alpha_bad" }),
      ),
      ...Array.from({ length: 10 }, (_, i) =>
        makeAttempt({ event_id: `zg-${i}`, solved: true, hints_used: 0, tactic_arm: "zeta_good" }),
      ),
    ];
    const revProfile = computeCognitiveProfile(revAttempts, "UTC");
    expect(revProfile.what_works[0]?.better_arm).toBe("zeta_good");

    const fwdAttempts: AttemptEvent[] = [
      ...Array.from({ length: 10 }, (_, i) =>
        makeAttempt({ event_id: `ag-${i}`, solved: true, hints_used: 0, tactic_arm: "aaa_good" }),
      ),
      ...Array.from({ length: 10 }, (_, i) =>
        makeAttempt({ event_id: `zb-${i}`, solved: false, tactic_arm: "zzz_bad" }),
      ),
    ];
    const fwdProfile = computeCognitiveProfile(fwdAttempts, "UTC");
    expect(fwdProfile.what_works[0]?.better_arm).toBe("aaa_good");
  });
});
