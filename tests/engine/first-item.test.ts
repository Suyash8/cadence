import { describe, expect, it } from "vitest";
import { orderPlanItems } from "@/domain/engine/scheduler";
import type { PlanItem } from "@/domain/types";

const item = (item_id: string, priority_value: number) =>
  ({ item_id, priority_value, block: "core", completed: false, difficulty_elo: 1000 }) as PlanItem;

describe("orderPlanItems", () => {
  const items = [item("testing", 9), item("arrays", 1)];

  it("follows the curriculum for a learner with no history", () => {
    const rank = new Map([
      ["arrays", 1],
      ["testing", 17],
    ]);
    expect(orderPlanItems(items, null, rank).map((i) => i.item_id)).toEqual(["arrays", "testing"]);
  });

  it("follows priority otherwise", () => {
    expect(orderPlanItems(items).map((i) => i.item_id)).toEqual(["testing", "arrays"]);
  });
});
