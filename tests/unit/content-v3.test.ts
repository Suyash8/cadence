// tests/unit/content-v3.test.ts — Content Pack v3 Schemas, Reading Map & Anti-Slop Linter
import { describe, expect, it } from "vitest";
import { getMicroLessonForSkill, SEED_MICRO_LESSONS } from "@/lib/content/microLessonsSeed";
import { getPrimarySourcesForSkill } from "@/lib/content/readingMap";
import {
  ContentBundleV2Schema,
  lintAntiSlopProse,
  MicroLessonV3Schema,
} from "@/lib/schemas/content-v3";

describe("Content Pack v3 Schemas, Reading Map & Anti-Slop Linter", () => {
  it("validates all seed interactive micro-lessons against MicroLessonV3Schema and Gate 6 anti-slop", () => {
    for (const lesson of SEED_MICRO_LESSONS) {
      const parsed = MicroLessonV3Schema.safeParse(lesson);
      expect(parsed.success, `Lesson ${lesson.id} failed Zod v3`).toBe(true);
      expect(lintAntiSlopProse(lesson.hook_md, 120)).toEqual([]);
    }

    const fallback = getMicroLessonForSkill("custom_new_skill", "Custom Skill", "dsa");
    expect(MicroLessonV3Schema.safeParse(fallback).success).toBe(true);
  });

  it("rejects AI-slop prose and enforces word budgets", () => {
    const issues = lintAntiSlopProse(
      "In the world of computer science, let's dive in and supercharge your prep!",
      8,
    );
    expect(issues.length).toBeGreaterThanOrEqual(3);
  });

  it("returns at most 2 canonical primary-source HTTPS links per skill with zero SEO farms", () => {
    const probes: Array<[string, "dsa" | "sql" | "core_cs"]> = [
      ["dsa_topological_sort", "dsa"],
      ["sql_window_ranking", "sql"],
      ["cs_db_mvcc", "core_cs"],
      ["cs_dist_consensus", "core_cs"],
      ["unknown_skill_x", "dsa"],
    ];
    for (const [skillId, domain] of probes) {
      const refs = getPrimarySourcesForSkill(skillId, domain);
      expect(refs.length).toBeGreaterThanOrEqual(1);
      expect(refs.length).toBeLessThanOrEqual(2);
      for (const r of refs) {
        expect(r.url.startsWith("https://")).toBe(true);
        expect(r.url).not.toMatch(/geeksforgeeks|medium\.com/i);
      }
    }
  });

  it("validates a complete AI Bridge v2 typed content bundle", () => {
    const parsed = ContentBundleV2Schema.safeParse({
      bundle_version: 2,
      prompt_id: "p-v3-check",
      micro_lessons: [SEED_MICRO_LESSONS[0]],
      nodes: [
        {
          id: "usr_clickhouse_mergetree",
          name: "ClickHouse MergeTree",
          domain: "core_cs",
          tier: 4,
          category: "Columnar Storage",
          prerequisites: ["cs_db_btree_lsm"],
          aliases: ["clickhouse"],
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });
});
