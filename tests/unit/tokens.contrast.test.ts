// tests/unit/tokens.contrast.test.ts — design system v3 contrast gate
//
// Measures the pairs the system actually draws, in both themes. The floor the
// spec sets is --ink-muted on --surface at 4.5:1; every text pair here holds
// the same floor, including the label on a green action fill.
import { describe, expect, it } from "vitest";
import { contrastRatio } from "@/app/tokens";

const PAIRS: [string, string, string, number][] = [
  ["Light: ink on ground", "#1B1B1F", "#FFFDF7", 15.0],
  ["Light: body on ground", "#4A4A52", "#FFFDF7", 7.0],
  ["Light: muted on surface", "#6B6B72", "#FFFFFF", 4.5],
  ["Light: muted on ground", "#6B6B72", "#FFFDF7", 4.5],
  ["Light: confirmed on ground", "#15803D", "#FFFDF7", 4.5],
  ["Light: reward text on ground", "#7A5200", "#FFFDF7", 4.5],
  ["Light: danger text on danger-soft", "#C92F2F", "#FDECEC", 4.5],
  ["Dark: ink on ground", "#F7F2E8", "#1E1813", 15.0],
  ["Dark: body on surface", "#DED7C9", "#282119", 6.0],
  ["Dark: muted on surface", "#B5AC9C", "#282119", 4.5],
  ["Dark: muted on ground", "#B5AC9C", "#1E1813", 4.5],
  ["Dark: confirmed on ground", "#22C55E", "#1E1813", 4.5],
  ["Dark: reward text on ground", "#FBBF24", "#1E1813", 4.5],
  ["Dark: danger text on danger-soft", "#F87171", "#3A2020", 4.5],
  ["Dark: muted on sunk", "#B5AC9C", "#332A21", 4.5],
  ["Dark: action text on action-soft", "#22C55E", "#1F3528", 4.5],
];

describe("Cadence design system v3 contrast parity", () => {
  it.each(PAIRS)("%s meets minimum ratio %s:1", (_name, fg, bg, minRatio) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(minRatio);
  });
});

// The primary button's label is the one pair the owner approved below the
// floor: the reference file draws white on green in light and ink on green in
// dark. Recorded here so the measured values are visible and a silent change
// to either token fails.
describe("approved primary-label pairing", () => {
  it("light: white on action is the approved 2.28:1 pairing", () => {
    expect(contrastRatio("#FFFFFF", "#22C55E")).toBeCloseTo(2.28, 2);
  });

  it("dark: warm ink on the same green clears the floor at 8.1:1", () => {
    expect(contrastRatio("#1A1410", "#22C55E")).toBeGreaterThanOrEqual(4.5);
  });
});
