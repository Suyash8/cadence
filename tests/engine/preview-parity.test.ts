import { describe, expect, it } from "vitest";
import { createEmptyCard, reviewCard } from "@/domain/engine/fsrs";
import { computeFsrsPreviews, formatInterval } from "@/lib/ux/fsrsPreview";

describe("rating preview", () => {
  it("shows the interval the card is actually given", () => {
    const now = Date.UTC(2026, 0, 1);
    let card = createEmptyCard("x", [], now);
    let at = now;
    for (let i = 0; i < 6; i += 1) {
      const previews = computeFsrsPreviews(card, { nowMs: at });
      for (const grade of [1, 2, 3, 4] as const) {
        const next = reviewCard(card, grade, at);
        expect(previews[grade - 1]!.intervalText).toBe(formatInterval((next.due_ms - at) / 60_000));
      }
      card = reviewCard(card, 3, at);
      at = Math.max(card.due_ms, at + 60_000);
    }
  });
});
