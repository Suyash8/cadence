import { describe, expect, it } from "vitest";
import pack from "../../content/packs/mcq-diagnostic.json";
import { optionOrder } from "@/domain/engine/option-order";

describe("diagnostic option order", () => {
  it("is a stable permutation", () => {
    const order = optionOrder("user:item", 4);
    expect([...order].sort()).toEqual([0, 1, 2, 3]);
    expect(optionOrder("user:item", 4)).toEqual(order);
  });

  it("spreads the correct answer across positions", () => {
    const items = (pack as { items: Array<{ id: string; correct_index: number }> }).items;
    const counts = [0, 0, 0, 0];
    for (const item of items) {
      const shown = optionOrder(`u1:${item.id}`, 4).indexOf(item.correct_index);
      counts[shown] = (counts[shown] ?? 0) + 1;
    }
    for (const count of counts) expect(count / items.length).toBeLessThan(0.35);
  });
});
