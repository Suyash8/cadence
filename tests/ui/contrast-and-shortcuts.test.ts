import { describe, expect, it } from "vitest";
import {
  mapGlobalShortcut,
  shouldIgnoreShortcutTarget,
} from "../../src/app/_components/keyboard-shortcuts";
import {
  explainPlanItemReason,
  formatFailureTag,
  formatNextReview,
  formatVerificationState,
} from "../../src/app/_components/ui-labels";
import { DARK_TOKENS, LIGHT_TOKENS, contrastRatio } from "../../src/app/tokens";

describe("WCAG 2.1 AA contrast ratios & keyboard shortcuts", () => {
  it("enforces contrast >= 4.5:1 for every light and dark text/background token pair", () => {
    const fgKeys = ["ink", "muted", "accentText", "confirmed", "provisional", "weak"] as const;

    for (const theme of [
      { name: "light", tokens: LIGHT_TOKENS },
      { name: "dark", tokens: DARK_TOKENS },
    ]) {
      for (const fgKey of fgKeys) {
        for (const bgKey of ["canvas", "surface"] as const) {
          const ratio = contrastRatio(theme.tokens[fgKey], theme.tokens[bgKey]);
          expect(
            ratio,
            `${theme.name} ${fgKey} (${theme.tokens[fgKey]}) on ${bgKey} (${theme.tokens[bgKey]}) = ${ratio.toFixed(2)}`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
      // The primary button's label is --on-action. Light is the owner-approved
      // white on green (below the text floor by decision); dark must still clear it.
      const brandBtnRatio = contrastRatio(theme.tokens.onAction, theme.tokens.brandFill);
      if (theme.name === "dark") {
        expect(brandBtnRatio, `${theme.name} onAction on brandFill`).toBeGreaterThanOrEqual(4.5);
      } else {
        expect(brandBtnRatio, `${theme.name} onAction on brandFill`).toBeCloseTo(2.28, 1);
      }
    }
  });

  it("keeps the focus ring above 3:1 on both grounds in both themes", () => {
    // WCAG 2.2 SC 1.4.11 asks a focus indicator to reach 3:1 against what it sits on.
    // The light ring used to be the sky-400 tint at 2.1:1 on cream.
    for (const theme of [
      { name: "light", tokens: LIGHT_TOKENS },
      { name: "dark", tokens: DARK_TOKENS },
    ]) {
      for (const bgKey of ["canvas", "surface"] as const) {
        const ratio = contrastRatio(theme.tokens.focus, theme.tokens[bgKey]);
        expect(
          ratio,
          `${theme.name} focus (${theme.tokens.focus}) on ${bgKey} (${theme.tokens[bgKey]}) = ${ratio.toFixed(2)}`,
        ).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("maps global shortcuts 1-6, /, Space, T and suppresses them inside inputs and CodeMirror 6", () => {
    expect(mapGlobalShortcut("1")).toEqual({ type: "navigate", path: "/today" });
    expect(mapGlobalShortcut("2")).toEqual({ type: "navigate", path: "/roadmap" });
    expect(mapGlobalShortcut("3")).toEqual({ type: "navigate", path: "/profile" });
    expect(mapGlobalShortcut("4")).toEqual({ type: "navigate", path: "/practice" });
    expect(mapGlobalShortcut("5")).toEqual({ type: "navigate", path: "/bridge" });
    expect(mapGlobalShortcut("6")).toEqual({ type: "navigate", path: "/settings" });
    expect(mapGlobalShortcut("/")).toEqual({ type: "focus_search" });
    expect(mapGlobalShortcut(" ")).toEqual({ type: "timer_toggle" });
    expect(mapGlobalShortcut("t")).toEqual({ type: "timer_phase" });
    expect(mapGlobalShortcut("T")).toEqual({ type: "timer_phase" });
    expect(mapGlobalShortcut("k", { metaKey: true })).toEqual({ type: "open_command_palette" });
    expect(mapGlobalShortcut("K", { ctrlKey: true })).toEqual({ type: "open_command_palette" });
    expect(mapGlobalShortcut("?")).toEqual({ type: "open_shortcuts" });
    expect(mapGlobalShortcut("1", { ctrlKey: true })).toBeNull();
    expect(mapGlobalShortcut("t", { metaKey: true })).toBeNull();

    expect(shouldIgnoreShortcutTarget({ tagName: "INPUT" })).toBe(true);
    expect(shouldIgnoreShortcutTarget({ tagName: "textarea" })).toBe(true);
    expect(shouldIgnoreShortcutTarget({ tagName: "SELECT" })).toBe(true);
    expect(shouldIgnoreShortcutTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(
      shouldIgnoreShortcutTarget({
        tagName: "DIV",
        closest: (sel) => (sel === ".cm-editor" ? {} : null),
      }),
    ).toBe(true);
    expect(
      shouldIgnoreShortcutTarget({
        tagName: "BUTTON",
        isContentEditable: false,
        closest: () => null,
      }),
    ).toBe(true);
    expect(
      shouldIgnoreShortcutTarget({
        tagName: "A",
        isContentEditable: false,
        closest: () => null,
      }),
    ).toBe(true);
    expect(
      shouldIgnoreShortcutTarget({
        tagName: "DIV",
        isContentEditable: false,
        closest: (sel) => (sel.includes("[role='tab']") ? {} : null),
      }),
    ).toBe(true);
    expect(
      shouldIgnoreShortcutTarget({
        tagName: "DIV",
        isContentEditable: false,
        closest: (sel) => (sel.includes("dialog[open]") ? {} : null),
      }),
    ).toBe(true);
    expect(
      shouldIgnoreShortcutTarget({
        tagName: "MAIN",
        isContentEditable: false,
        closest: () => null,
      }),
    ).toBe(false);
  });

  it("humanizes internal failure tags, verification states, review intervals, and coaching reasons", () => {
    expect(formatFailureTag("edge_case_overflow")).toBe("Missed an edge case");
    expect(formatFailureTag("wrong_pattern", true)).toBe("Wrong pattern");
    expect(formatVerificationState("CONFIRMED")).toBe("Mastered");
    expect(formatVerificationState("PROVISIONAL")).toBe("In progress");
    expect(formatVerificationState("DECAYING")).toBe("Needs review");
    expect(formatVerificationState("UNVERIFIED")).toBe("Not tested");
    expect(formatNextReview(1)).toBe("Next review tomorrow");
    expect(formatNextReview(4)).toBe("Next review in 4 days");
    expect(
      explainPlanItemReason({
        badge: "REMEDIAL",
        skillName: "Sliding Window",
        recentFailureTag: "edge_case_overflow",
        recentFailureDays: 3,
      }),
    ).toContain("Sliding Window");
  });
});
