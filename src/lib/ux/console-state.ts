// src/lib/ux/console-state.ts
// Pure derivation of the /today test console state so unexecuted code is never judged as wrong.

export type ConsoleStatus = "idle" | "passed" | "needs_review" | "unavailable";

export interface ConsoleInput {
  sandboxConfigured: boolean;
  hasJudgeSpec: boolean;
  submitAttempted: boolean;
  httpStatus: number | null;
  serverCode: string | null;
  verdict: "PASS" | "WA" | "TLE" | "RE" | "CE" | null;
  message?: string | null;
}

export interface ConsoleState {
  status: ConsoleStatus;
  judged: boolean;
  badgeLabel: string | null;
  message: string;
  showFixPrompt: boolean;
}

export const SANDBOX_LANGUAGE_MESSAGE =
  "Your code was not run. The judge on this deployment does not run this language, so nothing was graded and nothing you wrote was judged. Switch the editor to Python, or record the attempt as a miss.";

export const NO_SANDBOX_MESSAGE =
  "Your code was not run. This deployment has no code sandbox, so nothing was graded and nothing you wrote was judged. Use Run for a browser self-check, or record the attempt as a miss.";

export function deriveConsoleState(input: ConsoleInput): ConsoleState {
  if (input.serverCode === "SANDBOX_LANGUAGE_UNSUPPORTED") {
    return {
      status: "unavailable",
      judged: false,
      badgeLabel: "Not run",
      showFixPrompt: false,
      message: input.message ?? SANDBOX_LANGUAGE_MESSAGE,
    };
  }

  if (
    (input.sandboxConfigured === false &&
      input.hasJudgeSpec === true &&
      input.submitAttempted === true) ||
    (input.httpStatus === 503 && input.serverCode === "SANDBOX_NOT_CONFIGURED")
  ) {
    return {
      status: "unavailable",
      judged: false,
      badgeLabel: "Not run",
      showFixPrompt: false,
      message: NO_SANDBOX_MESSAGE,
    };
  }

  if (input.verdict === "PASS") {
    return {
      status: "passed",
      judged: true,
      badgeLabel: "Passed",
      showFixPrompt: false,
      message: input.message ?? "All test cases passed.",
    };
  }

  if (
    input.verdict === "WA" ||
    input.verdict === "TLE" ||
    input.verdict === "RE" ||
    input.verdict === "CE"
  ) {
    return {
      status: "needs_review",
      judged: true,
      badgeLabel: "Needs fix",
      showFixPrompt: true,
      message: input.message ?? `Server verdict ${input.verdict}.`,
    };
  }

  if (input.httpStatus !== null && (input.httpStatus < 200 || input.httpStatus >= 300)) {
    return {
      status: "unavailable",
      judged: false,
      badgeLabel: "Not graded",
      showFixPrompt: false,
      message: input.message ?? `Request failed (HTTP ${input.httpStatus}).`,
    };
  }

  if (input.submitAttempted && input.verdict === null) {
    if (input.message) {
      return {
        status: "unavailable",
        judged: false,
        badgeLabel: "Not graded",
        showFixPrompt: false,
        message: input.message,
      };
    }
    return {
      status: "idle",
      judged: false,
      badgeLabel: null,
      showFixPrompt: false,
      message: "",
    };
  }

  return {
    status: "idle",
    judged: false,
    badgeLabel: null,
    showFixPrompt: false,
    message: input.message ?? "",
  };
}
