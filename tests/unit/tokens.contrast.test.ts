// tests/unit/tokens.contrast.test.ts — Cadence 2.0 Dual-Theme WCAG 2.1 AA Contrast Gate
import { describe, expect, it } from "vitest";
import { contrastRatio } from "@/app/tokens";

const PAIRS: [string, string, string, number][] = [
  ["Light: ink on canvas", "#09090B", "#FFFFFF", 15.0],
  ["Light: secondary on canvas", "#3F3F46", "#FFFFFF", 7.0],
  ["Light: muted on surface", "#52525B", "#FAFAFA", 4.5],
  ["Light: white on brand-fill", "#FFFFFF", "#C2410C", 4.5],
  ["Light: confirmed on canvas", "#15803D", "#FFFFFF", 4.5],
  ["Light: weak on weak-soft", "#B91C1C", "#FEF2F2", 4.5],
  ["Dark: ink on canvas", "#FAFAFA", "#09090B", 15.0],
  ["Dark: secondary on elevated", "#A1A1AA", "#18181B", 6.0],
  ["Dark: muted on canvas", "#8E8E98", "#09090B", 4.5],
  ["Dark: confirmed on canvas", "#22C55E", "#09090B", 4.5],
  ["Dark: weak on weak-soft", "#EF4444", "#281113", 4.5],
];

describe("Cadence 2.0 Dual-Theme WCAG Contrast Parity", () => {
  it.each(PAIRS)("%s meets minimum ratio %s:1", (_name, fg, bg, minRatio) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(minRatio);
  });
});
