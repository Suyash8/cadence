import { describe, expect, it } from "vitest";
import { deriveConsoleState, NO_SANDBOX_MESSAGE } from "@/lib/ux/console-state";

describe("deriveConsoleState", () => {
  it("returns idle state with no badge or fix prompt when nothing was attempted", () => {
    const state = deriveConsoleState({
      sandboxConfigured: true,
      hasJudgeSpec: true,
      submitAttempted: false,
      httpStatus: null,
      serverCode: null,
      verdict: null,
    });
    expect(state).toEqual({
      status: "idle",
      judged: false,
      badgeLabel: null,
      showFixPrompt: false,
      message: "",
    });
  });

  it("reports Not run (never Needs fix) when sandboxConfigured is false on a judged item", () => {
    const state = deriveConsoleState({
      sandboxConfigured: false,
      hasJudgeSpec: true,
      submitAttempted: true,
      httpStatus: null,
      serverCode: null,
      verdict: null,
    });
    expect(state.status).toBe("unavailable");
    expect(state.judged).toBe(false);
    expect(state.badgeLabel).toBe("Not run");
    expect(state.showFixPrompt).toBe(false);
    expect(state.message).toBe(NO_SANDBOX_MESSAGE);
    expect(state.badgeLabel).not.toBe("Needs fix");
  });

  it("reports Not run when server responds 503 SANDBOX_NOT_CONFIGURED", () => {
    const state = deriveConsoleState({
      sandboxConfigured: true,
      hasJudgeSpec: true,
      submitAttempted: true,
      httpStatus: 503,
      serverCode: "SANDBOX_NOT_CONFIGURED",
      verdict: null,
    });
    expect(state.status).toBe("unavailable");
    expect(state.judged).toBe(false);
    expect(state.badgeLabel).toBe("Not run");
    expect(state.showFixPrompt).toBe(false);
    expect(state.message).toBe(NO_SANDBOX_MESSAGE);
  });

  it("marks PASS verdict as passed and judged", () => {
    const state = deriveConsoleState({
      sandboxConfigured: true,
      hasJudgeSpec: true,
      submitAttempted: true,
      httpStatus: 200,
      serverCode: null,
      verdict: "PASS",
      message: "All 8/8 test cases passed.",
    });
    expect(state).toEqual({
      status: "passed",
      judged: true,
      badgeLabel: "Passed",
      showFixPrompt: false,
      message: "All 8/8 test cases passed.",
    });
  });

  it("marks WA, TLE, RE, CE verdicts as needs_review, judged, with fix prompt", () => {
    for (const verdict of ["WA", "TLE", "RE", "CE"] as const) {
      const state = deriveConsoleState({
        sandboxConfigured: true,
        hasJudgeSpec: true,
        submitAttempted: true,
        httpStatus: 200,
        serverCode: null,
        verdict,
        message: `Server verdict ${verdict}`,
      });
      expect(state.status).toBe("needs_review");
      expect(state.judged).toBe(true);
      expect(state.badgeLabel).toBe("Needs fix");
      expect(state.showFixPrompt).toBe(true);
    }
  });

  it("returns Not graded and preserves server message on non-ok HTTP errors like 429", () => {
    for (const httpStatus of [401, 402, 429, 500]) {
      const state = deriveConsoleState({
        sandboxConfigured: true,
        hasJudgeSpec: true,
        submitAttempted: true,
        httpStatus,
        serverCode: null,
        verdict: null,
        message: `Error message for ${httpStatus}`,
      });
      expect(state.status).toBe("unavailable");
      expect(state.judged).toBe(false);
      expect(state.badgeLabel).toBe("Not graded");
      expect(state.showFixPrompt).toBe(false);
      expect(state.message).toBe(`Error message for ${httpStatus}`);
    }
  });
});
