import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { computeStreak, dailyQuests, levelInfo, xpForLevel } from "@/domain/game/rules";

const days = (...d: number[]) => d.map((n) => `2026-03-${String(n).padStart(2, "0")}`);
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe("streak", () => {
  it("is not broken by a day that is still in progress", () => {
    const s = computeStreak(days(1, 2, 3), "2026-03-04");
    expect(s).toMatchObject({ current: 3, activeToday: false });
  });

  it("resets after a missed day without a freeze", () => {
    expect(computeStreak(days(1, 2, 3), "2026-03-05").current).toBe(0);
    expect(computeStreak(days(1, 2, 4), "2026-03-04").current).toBe(1);
  });

  it("earns a freeze every seventh day and spends it on a miss", () => {
    expect(computeStreak(days(...range(1, 7)), "2026-03-07").freezes).toBe(1);
    const s = computeStreak(days(...range(1, 7), 9), "2026-03-09");
    expect(s).toMatchObject({ current: 8, freezes: 0, best: 8 });
  });

  it("holds at most two freezes", () => {
    expect(computeStreak(days(...range(1, 28)), "2026-03-28").freezes).toBe(2);
  });
});

describe("levels and quests", () => {
  it("levels up exactly on the threshold", () => {
    expect(levelInfo(xpForLevel(2) - 1).level).toBe(1);
    expect(levelInfo(xpForLevel(2))).toMatchObject({ level: 2, into: 0 });
  });

  it("gives three different quests on any day", () => {
    const stats = {
      xp: 0,
      lessons: 0,
      perfects: 0,
      correct: 0,
      bestCombo: 0,
      lightning: 0,
      drills: 0,
    };
    for (let d = 1; d <= 28; d += 1) {
      const quests = dailyQuests(days(d)[0]!, 40, stats);
      expect(new Set(quests.map((q) => q.id)).size).toBe(3);
    }
  });
});

describe("code-gap questions", () => {
  it("match a fresh build, so every wrong option still fails a test case", () => {
    expect(() =>
      execFileSync("python3", ["tests/content/gen_code_gaps.py", "--check"], { timeout: 180_000 }),
    ).not.toThrow();
  }, 200_000);
});
