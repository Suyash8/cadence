import { describe, expect, it } from "vitest";
import { describeBundleCounts } from "@/app/_components/ui-labels";

describe("the bundle summary counts plan hints", () => {
  const bundle = {
    micro_lessons: [],
    dsa_problems: [{}],
    sql_drills: [],
    core_cs_cards: [],
    nodes: [],
    plan_hints: [{}, {}, {}],
  };

  it("names the plan hints a Company Sprint carries", () => {
    const text = describeBundleCounts(bundle);
    expect(text).toContain("1 problem");
    expect(text).toContain("3 plan hints");
  });

  it("says one plan hint, not 1 plan hints", () => {
    expect(describeBundleCounts({ ...bundle, plan_hints: [{}] })).toContain("1 plan hint.");
  });
});
