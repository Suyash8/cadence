import { describe, expect, it } from "vitest";
import { extractAndHealJson } from "@/domain/engine/bridge-ingest-v2";

describe("Item 2a: extractAndHealJson preserves inner code fences", () => {
  it("parses a valid bundle whose statement_md contains a python fenced code block", () => {
    const bundle = {
      bundle_version: 2,
      prompt_id: "ai-fence-test-1",
      micro_lessons: [],
      dsa_problems: [
        {
          id: "ai-fence-test-1",
          skill_id: "ah.frequency_maps",
          tier: 2,
          archetype: "core_pattern",
          difficulty_elo: 1400,
          par_minutes: 20,
          title: "Window Sum Example",
          statement_md:
            "Given an array, compute max sum:\n\n```python\ndef solve(nums):\n    return max(nums)\n```\n\nReturn the integer result.",
          constraints: ["Time: O(n)", "Space: O(1)"],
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
    expect(parsed.dsa_problems[0]!.statement_md).toContain("```python\ndef solve(nums):");
    expect(parsed.dsa_problems[0]!.statement_md).toContain("return max(nums)\n```");
  });

  it("unwraps an outer json fence while keeping inner python fence intact", () => {
    const inner = JSON.stringify({
      bundle_version: 2,
      prompt_id: "outer-wrap",
      dsa_problems: [
        {
          id: "outer-wrap",
          statement_md: "Example:\n```python\nprint(1)\n```",
        },
      ],
    });
    const res = extractAndHealJson("```json\n" + inner + "\n```");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(
      (res.data as { dsa_problems: Array<{ statement_md: string }> }).dsa_problems[0]!.statement_md,
    ).toBe("Example:\n```python\nprint(1)\n```");
  });

  it("returns explicit error when no JSON object exists", () => {
    const res = extractAndHealJson("Just plain text with no braces at all.");
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toBe(
      "No JSON object found in pasted text. Include the object exactly as the prompt asked for it.",
    );
  });
});
