import { describe, expect, it } from "vitest";
import { ContentBundleV2Schema } from "@/lib/schemas/content-v3";

describe("Item 2b: Generated ContentBundleV2 shape", () => {
  it.each(["drill_pack", "mistake_autopsy", "jd_sprint"] as const)(
    "validates the emitted ContentBundleV2 shape with zero issues for mode %s",
    (mode) => {
      const itemId = `ai-${mode}-1`;
      const bundle = {
        bundle_version: 2 as const,
        prompt_id: itemId,
        micro_lessons: [],
        dsa_problems: [
          {
            id: itemId,
            skill_id: "ah.frequency_maps",
            tier: 2,
            archetype: "ai_generated",
            difficulty_elo: 1450,
            par_minutes: 20,
            title: `Generated ${mode} Drill`,
            statement_md:
              "Given an array of integers nums and an integer k, return the number of contiguous subarrays whose sum equals k.",
            constraints: ["Time target: O(n)", "Space target: O(n)"],
            test_cases: [
              {
                id: "tc_1",
                input_json: '{"nums":[1,1,1],"k":2}',
                expected_json: "2",
                is_sample: true,
              },
            ],
          },
        ],
        sql_drills: [],
        core_cs_cards: [],
        nodes: [],
        plan_hints: [],
      };

      const parsed = ContentBundleV2Schema.safeParse(bundle);
      expect(parsed.success).toBe(true);
    },
  );
});
