import { describe, expect, it } from "vitest";
import { exportPlanToMarkdown } from "@/lib/ux/planExport";

describe("P1-6: Export dated Cadence plan to Markdown", () => {
  it("renders priority queue items, skipped skills count, and dated headline", () => {
    const md = exportPlanToMarkdown({
      localDate: "2026-12-22",
      sprintDays: 18,
      dayNumber: 1,
      dailyMinutes: 120,
      items: [
        {
          item_id: "dsa.two-sum",
          title: "Two Sum",
          domain: "dsa",
          expected_minutes: 15,
          completed: false,
          subskills: ["ah.frequency_maps"],
        },
      ],
      totalDagSkills: 120,
    });

    expect(md).toContain("Day 1 of 18 (2026-12-22)");
    expect(md).toContain("- [ ] **Two Sum** (DSA · 15m)");
    expect(md).toContain("What You Are Skipping");
    expect(md).toContain("119");
  });
});
