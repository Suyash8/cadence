import { describe, expect, it } from "vitest";
import {
  computeTrialWindow,
  isSignupTrialEnabled,
  MS_PER_DAY_BILLING,
  resolveEffectiveTier,
  resolveTrialState,
  TRIAL_DURATION_DAYS,
  TRIAL_TIER,
  trialDaysRemaining,
} from "../../src/domain/engine/entitlements";

describe("Signup trial window and state", () => {
  const nowMs = Date.UTC(2026, 11, 1, 9, 0, 0);

  it("runs 14 days of Pro", () => {
    expect(TRIAL_DURATION_DAYS).toBe(14);
    expect(TRIAL_TIER).toBe("pro");
    const window = computeTrialWindow(nowMs);
    expect(window.startsAt).toBe(nowMs);
    expect(window.endsAt).toBe(nowMs + 14 * MS_PER_DAY_BILLING);
  });

  it("is pure: the same instant always gives the same window", () => {
    expect(computeTrialWindow(nowMs)).toEqual(computeTrialWindow(nowMs));
    expect(computeTrialWindow(nowMs + 0.6).startsAt).toBe(nowMs);
  });

  it("reports none for an account that never had a trial", () => {
    expect(resolveTrialState(null, null, nowMs)).toBe("none");
    expect(resolveTrialState(null, nowMs + 1000, nowMs)).toBe("none");
    expect(resolveTrialState(nowMs, null, nowMs)).toBe("none");
  });

  it("is active through the end instant and expired after it", () => {
    const { endsAt } = computeTrialWindow(nowMs);
    expect(resolveTrialState(nowMs, endsAt, nowMs)).toBe("active");
    expect(resolveTrialState(nowMs, endsAt, endsAt - 1)).toBe("active");
    expect(resolveTrialState(nowMs, endsAt, endsAt)).toBe("active");
    expect(resolveTrialState(nowMs, endsAt, endsAt + 1)).toBe("expired");
  });

  it("agrees with the tier resolver at the boundary", () => {
    const { endsAt } = computeTrialWindow(nowMs);
    expect(resolveEffectiveTier("pro", "active", endsAt, null, endsAt)).toBe("pro");
    expect(resolveEffectiveTier("pro", "active", endsAt, null, endsAt + 1)).toBe("starter");
  });

  it("counts whole days remaining, never negative", () => {
    const { endsAt } = computeTrialWindow(nowMs);
    expect(trialDaysRemaining(endsAt, nowMs)).toBe(TRIAL_DURATION_DAYS);
    expect(trialDaysRemaining(endsAt, endsAt - MS_PER_DAY_BILLING + 1)).toBe(1);
    expect(trialDaysRemaining(endsAt, endsAt - 2 * MS_PER_DAY_BILLING + 1)).toBe(2);
    expect(trialDaysRemaining(endsAt, endsAt)).toBe(0);
    expect(trialDaysRemaining(endsAt, endsAt + MS_PER_DAY_BILLING)).toBe(0);
    expect(trialDaysRemaining(null, nowMs)).toBe(0);
  });

  it("treats the flag as off unless it is exactly true", () => {
    expect(isSignupTrialEnabled("true")).toBe(true);
    expect(isSignupTrialEnabled(" TRUE ")).toBe(true);
    expect(isSignupTrialEnabled("false")).toBe(false);
    expect(isSignupTrialEnabled("1")).toBe(false);
    expect(isSignupTrialEnabled("")).toBe(false);
    expect(isSignupTrialEnabled(undefined)).toBe(false);
  });
});
