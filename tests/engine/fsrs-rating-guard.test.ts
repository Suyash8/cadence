import { describe, expect, it } from "vitest";
import { createEmptyCard, reviewCard } from "../../src/domain/engine/fsrs";
import type { FsrsRating } from "../../src/domain/types";

/**
 * A grade outside 1..4 is a caller bug, and the FSRS weights array turns it into silent
 * corruption instead of an error: index -1 yields a 0.1-day stability and index 4 hands back a
 * difficulty weight (5.1443) as an initial stability. The card then looks healthy.
 */
describe("reviewCard grade validation", () => {
  it("rejects a grade below the scale", () => {
    const card = createEmptyCard("item-1", ["ah.frequency_maps"], 0);
    expect(() => reviewCard(card, 0 as FsrsRating, 0)).toThrow(RangeError);
  });

  it("rejects a grade above the scale", () => {
    const card = createEmptyCard("item-1", ["ah.frequency_maps"], 0);
    expect(() => reviewCard(card, 5 as FsrsRating, 0)).toThrow(RangeError);
  });

  it("rejects a non-integer grade", () => {
    const card = createEmptyCard("item-1", ["ah.frequency_maps"], 0);
    expect(() => reviewCard(card, 2.5 as FsrsRating, 0)).toThrow(RangeError);
  });

  it("still schedules the four real grades", () => {
    const card = createEmptyCard("item-1", ["ah.frequency_maps"], 0);
    for (const rating of [1, 2, 3, 4] as const) {
      const reviewed = reviewCard(card, rating, 0);
      expect(reviewed.reps).toBe(1);
      expect(Number.isFinite(reviewed.stability)).toBe(true);
      expect(reviewed.stability).toBeGreaterThan(0);
      expect(reviewed.due_ms).toBeGreaterThan(0);
    }
  });
});
