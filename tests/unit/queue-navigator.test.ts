import { describe, expect, it } from "vitest";
import { advanceQueue, resolveDeepLinkedItem } from "@/lib/ux/queueNavigator";

describe("P1-2: Deterministic queue advancement and deep-link resolution", () => {
  const sampleQueue = [
    { item_id: "dsa.two-sum", completed: false, subskills: ["ah.frequency_maps"] },
    { item_id: "dsa.valid-anagram", completed: false, subskills: ["ah.frequency_maps"] },
    { item_id: "dsa.group-anagrams", completed: false, subskills: ["ah.grouping"] },
  ];

  it("advances deterministically for every FSRS grade (1=Again, 2=Hard, 3=Good, 4=Easy) and Skip", () => {
    // Grade 3 (Good) on item 0 -> advances to item 1
    expect(advanceQueue(sampleQueue, "dsa.two-sum", 3)).toEqual({
      nextItemId: "dsa.valid-anagram",
      nextIndex: 1,
      sessionComplete: false,
    });

    // Grade 4 (Easy) on item 0 -> advances to item 1 (never jumps to item 16)
    expect(advanceQueue(sampleQueue, "dsa.two-sum", 4)).toEqual({
      nextItemId: "dsa.valid-anagram",
      nextIndex: 1,
      sessionComplete: false,
    });

    // Grade 2 (Hard) on item 1 -> advances to item 2
    expect(advanceQueue(sampleQueue, "dsa.valid-anagram", 2)).toEqual({
      nextItemId: "dsa.group-anagrams",
      nextIndex: 2,
      sessionComplete: false,
    });

    // Grade 1 (Again / I don't know) on item 0 -> moves to next incomplete item 1
    expect(advanceQueue(sampleQueue, "dsa.two-sum", 1)).toEqual({
      nextItemId: "dsa.valid-anagram",
      nextIndex: 1,
      sessionComplete: false,
    });

    // Skip on item 1 -> moves to item 2
    expect(advanceQueue(sampleQueue, "dsa.valid-anagram", "skip")).toEqual({
      nextItemId: "dsa.group-anagrams",
      nextIndex: 2,
      sessionComplete: false,
    });

    // Completing the last remaining item -> sessionComplete: true
    const lastRemaining = [
      { item_id: "dsa.two-sum", completed: true, subskills: ["ah.frequency_maps"] },
      { item_id: "dsa.valid-anagram", completed: true, subskills: ["ah.frequency_maps"] },
      { item_id: "dsa.group-anagrams", completed: false, subskills: ["ah.grouping"] },
    ];
    expect(advanceQueue(lastRemaining, "dsa.group-anagrams", 3)).toEqual({
      nextItemId: null,
      nextIndex: 3,
      sessionComplete: true,
    });
  });

  it("resolves /practice?skill=... deep links to exact matching Core CS / DSA / SQL item", () => {
    const resolved = resolveDeepLinkedItem({
      requestedItemId: null,
      requestedSkillId: "cs.complexity.big_o",
      planItems: [
        { item_id: "cs.lang.memory_model_1", completed: false, subskills: ["lang.memory_model"] },
      ],
      catalogItems: [],
      coreCsCards: [
        { id: "cs.lang.memory_model_1", subskill_id: "lang.memory_model" },
        { id: "cs.big_o_1", subskill_id: "cs.complexity.big_o" },
      ],
      sqlDrills: [],
    });
    expect(resolved).toBe("cs.big_o_1");
  });
});
