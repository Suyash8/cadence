import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  attemptToFsrsRating,
  computeCardRetrievability,
  computeSkillRetrievability,
  createEmptyCard,
  nextInterval,
  rankRecallDueItems,
  retrievability,
  reviewCard,
} from "../../src/domain/engine/fsrs";
import { MS_PER_DAY } from "../../src/domain/engine/constants";

interface GoldenStepOutput {
  rating: 1 | 2 | 3 | 4;
  review_ms: number;
  state: "New" | "Learning" | "Review" | "Relearning";
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  reps: number;
  lapses: number;
  due_ms: number;
}

interface GoldenFixture {
  fsrs_version: string;
  vectors: Array<{
    name: string;
    initial_ms: number;
    results: GoldenStepOutput[];
  }>;
}

describe("FSRS-4.5 offline golden vectors & scheduling helpers", () => {
  it("matches ts-fsrs@3.5.7 golden vectors exactly offline", () => {
    const fixture = JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), "tests", "fixtures", "fsrs-golden-vectors.json"),
        "utf8",
      ),
    ) as GoldenFixture;

    expect(fixture.vectors.length).toBe(4);

    for (const vec of fixture.vectors) {
      let card = createEmptyCard("golden-item", ["ah.frequency_maps"], vec.initial_ms);
      for (const expected of vec.results) {
        card = reviewCard(card, expected.rating, expected.review_ms);
        expect(card.state, `${vec.name} state`).toBe(expected.state);
        expect(card.stability, `${vec.name} stability`).toBeCloseTo(expected.stability, 8);
        expect(card.difficulty, `${vec.name} difficulty`).toBeCloseTo(expected.difficulty, 8);
        expect(card.elapsed_days, `${vec.name} elapsed_days`).toBe(expected.elapsed_days);
        const cappedScheduled = Math.min(expected.scheduled_days, 180);
        const expectedDue =
          expected.scheduled_days > 180
            ? expected.review_ms + cappedScheduled * 24 * 3600 * 1000
            : expected.due_ms;
        expect(card.scheduled_days, `${vec.name} scheduled_days`).toBe(cappedScheduled);
        expect(card.reps, `${vec.name} reps`).toBe(expected.reps);
        expect(card.lapses, `${vec.name} lapses`).toBe(expected.lapses);
        expect(card.due_ms, `${vec.name} due_ms`).toBe(expectedDue);
      }
    }
  });

  it("maps attempts to ratings and ranks due recall items by interview_weight * (1 - R)", () => {
    expect(attemptToFsrsRating(true, 0, 10, 20)).toBe(4);
    expect(attemptToFsrsRating(true, 0, 22, 20)).toBe(3);
    expect(attemptToFsrsRating(true, 0, 30, 20)).toBe(2);
    expect(attemptToFsrsRating(true, 1, 10, 20)).toBe(2);
    expect(attemptToFsrsRating(true, 2, 10, 20)).toBe(1);
    expect(attemptToFsrsRating(false, 0, 10, 20)).toBe(1);

    expect(retrievability(0, 0)).toBe(0);
    expect(nextInterval(10, 0.9)).toBe(10);
    expect(() => nextInterval(10, 0)).toThrow();

    const t0 = 1_767_254_400_000;
    const c1 = reviewCard(createEmptyCard("i1", ["ah.frequency_maps"], t0), 4, t0);
    const c2 = reviewCard(createEmptyCard("i2", ["tb.bit_ops"], t0), 4, t0);
    const cards = { i1: c1, i2: c2 };
    const later = t0 + 40 * MS_PER_DAY;
    expect(computeCardRetrievability(createEmptyCard("new", ["tb.bit_ops"], t0), later)).toBe(1.0);
    expect(computeSkillRetrievability(cards, "ah.frequency_maps", later)).toBeLessThan(0.85);
    expect(computeSkillRetrievability(cards, "dp.one_d", later)).toBe(1.0);

    const ranked = rankRecallDueItems(
      cards,
      { "ah.frequency_maps": 0.95, "tb.bit_ops": 0.3 },
      later,
    );
    expect(ranked[0]?.item_id).toBe("i1");

    // Repeated lapses must never poison stability to 0 or NaN
    let lapseCard = reviewCard(createEmptyCard("lapse", ["ah.frequency_maps"], t0), 3, t0);
    for (let i = 1; i <= 50; i += 1) {
      lapseCard = reviewCard(lapseCard, 1, t0 + i * MS_PER_DAY);
      expect(Number.isFinite(lapseCard.stability)).toBe(true);
      expect(lapseCard.stability).toBeGreaterThanOrEqual(0.01);
      expect(lapseCard.elapsed_days).toBeGreaterThanOrEqual(0);
    }
  });
});
