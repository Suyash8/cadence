import { describe, expect, it } from "vitest";
import { extractAndHealJson } from "@/domain/engine/bridge-ingest-v2";

describe("extractAndHealJson must not rewrite text inside JSON string values", () => {
  it("keeps commas that sit before ] or } inside a string value", () => {
    const bundle = {
      bundle_version: 2,
      prompt_id: "ai-string-comma-1",
      micro_lessons: [],
      dsa_problems: [
        {
          id: "ai-string-comma-1",
          skill_id: "ah.frequency_maps",
          title: "Bracket notes",
          statement_md:
            "Traverse the window, ] closes the right bound, } closes the block. Example: nums = [1, 2, ] is invalid input.",
          constraints: ["Return the count, } is the end marker"],
        },
      ],
      sql_drills: [],
      core_cs_cards: [],
      nodes: [],
      plan_hints: [],
    };

    const res = extractAndHealJson(JSON.stringify(bundle, null, 2));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const parsed = res.data as typeof bundle;
    expect(parsed.dsa_problems[0]!.statement_md).toBe(bundle.dsa_problems[0]!.statement_md);
    expect(parsed.dsa_problems[0]!.constraints[0]).toBe(bundle.dsa_problems[0]!.constraints[0]);
  });

  it("still removes a real trailing comma between JSON tokens", () => {
    const res = extractAndHealJson('{"a": [1, 2, ], "b": {"c": 3, }, }');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toEqual({ a: [1, 2], b: { c: 3 } });
    expect(res.autoFixes.join(" ")).toContain("trailing commas");
  });

  it("does not claim a trailing-comma fix when the text has none", () => {
    const res = extractAndHealJson('{"a": "x, ] y"}');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toEqual({ a: "x, ] y" });
    expect(res.autoFixes.join(" ")).not.toContain("trailing commas");
  });
});
