import { describe, expect, it } from "vitest";
import { advanceQueue } from "@/lib/ux/queueNavigator";

const queue = [
  { item_id: "A", position: 0, completed: false, subskills: [] },
  { item_id: "B", position: 1, completed: false, subskills: [] },
  { item_id: "C", position: 2, completed: false, subskills: [] },
];

describe("advanceQueue when there is no known current item", () => {
  it("offers the first incomplete item instead of skipping it", () => {
    expect(advanceQueue(queue, null, 3)).toEqual({
      nextItemId: "A",
      nextIndex: 0,
      sessionComplete: false,
    });
  });

  it("does not report the session complete while an item is still incomplete", () => {
    const partiallyDone = [
      { item_id: "A", position: 0, completed: false, subskills: [] },
      { item_id: "B", position: 1, completed: true, subskills: [] },
    ];
    expect(advanceQueue(partiallyDone, null, 3)).toEqual({
      nextItemId: "A",
      nextIndex: 0,
      sessionComplete: false,
    });
  });

  it("treats an unknown current item id the same as no current item", () => {
    expect(advanceQueue(queue, "missing-item", 1)).toEqual({
      nextItemId: "A",
      nextIndex: 0,
      sessionComplete: false,
    });
  });

  it("still advances past a known current item", () => {
    expect(advanceQueue(queue, "A", 3)).toEqual({
      nextItemId: "B",
      nextIndex: 1,
      sessionComplete: false,
    });
    expect(advanceQueue(queue, "C", "skip")).toEqual({
      nextItemId: "A",
      nextIndex: 0,
      sessionComplete: false,
    });
  });
});
