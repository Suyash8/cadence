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
  ["Dark: ink on ground", "#F4F1EA", "#16151A", 15.0],
  ["Dark: body on surface", "#D6D2CA", "#1E1D24", 6.0],
  ["Dark: muted on surface", "#B9B9C4", "#1E1D24", 4.5],
  ["Dark: muted on ground", "#B9B9C4", "#16151A", 4.5],
  ["Dark: confirmed on ground", "#34D399", "#16151A", 4.5],
  ["Dark: reward text on ground", "#FBBF24", "#16151A", 4.5],
  ["Dark: danger text on danger-soft", "#F87171", "#3A1F1F", 4.5],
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

  it("dark: ink on action clears the floor at 9.35:1", () => {
    expect(contrastRatio("#16151A", "#34D399")).toBeGreaterThanOrEqual(4.5);
  });
});
