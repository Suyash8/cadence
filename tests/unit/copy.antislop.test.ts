// tests/unit/copy.antislop.test.ts — Cadence 2.0 Editorial Voice & Anti-Slop Gate
import { describe, expect, it } from "vitest";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";

const BANNED_PATTERNS = [
  /supercharge/i,
  /you've got this/i,
  /unlock your full potential/i,
  /oops!/i,
  /awesome job/i,
  /great job/i,
  /crushed it/i,
  /\bPROVISIONAL\b/,
  /\bexecution_verified\b/,
  /\bbkt_p_known\b/,
];

describe("Cadence 2.0 Editorial Voice & Anti-Slop Gate", () => {
  it("contains zero banned AI-slop phrases, zero raw internal enums, and zero exclamation marks", () => {
    for (const [key, value] of Object.entries(WORKSPACE_COPY)) {
      for (const rx of BANNED_PATTERNS) {
        expect(value, `Violation in copy key "${key}"`).not.toMatch(rx);
      }
      expect(value, `Exclamation mark banned in workspace key "${key}"`).not.toContain("!");
    }
  });
});
