// src/lib/schemas/content-v3.ts — Cadence 2.0 Content Pack v3 & AI Bridge v2 Zod Schemas
import { z } from "zod";

export const WorkedStepSchema = z.object({
  step_num: z.number().int().min(1),
  state_snapshot: z.string().min(1).max(200),
  action_explanation: z.string().min(4).max(240),
});

export const MicroCheckSchema = z.object({
  id: z.string().min(2).max(80),
  kind: z.enum(["predict_output", "spot_bug", "fill_invariant", "complexity"]),
  prompt_md: z.string().min(8).max(320),
  code_snippet: z.string().nullable().optional(),
  options: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1), z.string().min(1)]),
  correct_index: z.number().int().min(0).max(3),
  explanation: z.string().min(8).max(320),
});

export const MicroLessonV3Schema = z.object({
  id: z.string().min(3).max(80),
  skill_id: z.string().min(2).max(80),
  tier: z.number().int().min(0).max(5),
  title: z.string().min(4).max(96),
  estimated_minutes: z.number().int().min(1).max(15),
  hook_md: z.string().min(16).max(800),
  mental_model: z.string().min(10).max(240),
  worked_input: z.string().min(2).max(180),
  worked_steps: z.array(WorkedStepSchema).min(2).max(8),
  micro_checks: z.array(MicroCheckSchema).min(1).max(4),
  guided_skeleton_python: z.string().optional(),
});

export const CommonTrapV3Schema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().min(3).max(80),
  explanation: z.string().min(8).max(220),
  failing_input_signature: z.string().min(2).max(120),
});

export const DsaProblemV3Schema = z.object({
  id: z.string().min(3).max(80),
  skill_id: z.string().min(2).max(80),
  tier: z.number().int().min(0).max(5).default(2),
  archetype: z.string().min(2).max(64).default("core_pattern"),
  difficulty_elo: z.number().int().min(800).max(2400).default(1400),
  par_minutes: z.number().int().min(5).max(45).default(20),
  title: z.string().min(4).max(96),
  strict_title: z.string().min(4).max(64).optional(),
  statement_md: z.string().min(24).max(4000),
  constraints: z.array(z.string().min(2)).min(1).max(8),
  playbook: z
    .object({
      pattern_name: z.string().min(2).max(80),
      mental_model: z.string().min(8).max(240),
      time_target: z.string().min(2).max(32),
      space_target: z.string().min(2).max(32),
      common_traps: z.array(CommonTrapV3Schema).min(1).max(4),
    })
    .optional(),
  guided_skeleton: z
    .object({
      python: z.string().optional(),
      typescript: z.string().optional(),
    })
    .optional(),
  reference_solutions: z
    .object({
      python: z.string().min(10),
      typescript: z.string().optional(),
    })
    .optional(),
  test_cases: z
    .array(
      z.object({
        id: z.string().min(1),
        input_json: z.string().min(1),
        expected_json: z.string().min(1),
        is_sample: z.boolean().default(true),
        failure_diagnosis: z.string().min(4).max(200).optional(),
      }),
    )
    .min(1),
});

export const SqlTrapDetectorV3Schema = z.object({
  id: z.string().min(1).max(64),
  pattern_regex: z.string().min(2).max(200),
  diagnosis: z.string().min(8).max(200),
  buggy_sql_fixture: z.string().min(6).optional(),
});

export const SqlDrillV3Schema = z.object({
  id: z.string().min(3).max(80),
  skill_id: z.string().min(2).max(80),
  tier: z.number().int().min(0).max(5).default(2),
  archetype: z.string().min(2).max(64).default("sql_query"),
  difficulty_elo: z.number().int().min(800).max(2400).default(1400),
  par_minutes: z.number().int().min(4).max(30).default(12),
  title: z.string().min(4).max(96),
  prompt_md: z.string().min(16).max(2000),
  schema_sql: z.string().min(12),
  seed_sql: z.string().min(10),
  reference_query: z.string().min(8),
  expected_columns: z.array(z.string().min(1)).min(1),
  expected_rows: z.array(z.record(z.string(), z.unknown())),
  order_sensitive: z.boolean().default(false),
  trap_detectors: z.array(SqlTrapDetectorV3Schema).default([]),
});

export const CoreCsCardV3Schema = z.object({
  id: z.string().min(3).max(80),
  subskill_id: z.string().min(2).max(80),
  tier: z.number().int().min(0).max(5).default(3),
  language: z.enum(["any", "python", "cpp", "java", "go", "typescript"]).default("any"),
  difficulty_elo: z.number().int().min(800).max(2400).default(1500),
  title: z.string().min(4).max(96),
  scenario_md: z.string().min(24).max(2000),
  rubric_checkpoints: z.tuple([z.string().min(8), z.string().min(8), z.string().min(8)]),
  interviewer_followup: z.string().min(8).max(400),
});

export const CustomNodeV3Schema = z.object({
  id: z
    .string()
    .min(4)
    .max(80)
    .regex(/^(usr_|user\.)[a-z0-9_.-]+$/, "Custom node IDs must start with usr_ or user."),
  name: z.string().min(3).max(80),
  domain: z.enum(["dsa", "sql", "core_cs"]),
  tier: z.number().int().min(0).max(5).default(3),
  category: z.string().min(2).max(64),
  prerequisites: z.array(z.string().min(2)).max(3),
  aliases: z.array(z.string().min(1)).default([]),
});

export const PlanHintV3Schema = z.object({
  id: z.string().min(2).max(80),
  subskill_id: z.string().min(2).max(80),
  priority_multiplier: z.number().min(1.0).max(3.0),
  expires_in_days: z.number().int().min(1).max(30).default(10),
  reason: z.string().min(8).max(240),
});

export const ContentBundleV2Schema = z.object({
  bundle_version: z.literal(2).default(2),
  prompt_id: z.string().min(2).max(120),
  micro_lessons: z.array(MicroLessonV3Schema).default([]),
  dsa_problems: z.array(DsaProblemV3Schema).default([]),
  sql_drills: z.array(SqlDrillV3Schema).default([]),
  core_cs_cards: z.array(CoreCsCardV3Schema).default([]),
  nodes: z.array(CustomNodeV3Schema).default([]),
  plan_hints: z.array(PlanHintV3Schema).default([]),
});

export type MicroLessonV3 = z.infer<typeof MicroLessonV3Schema>;
export type DsaProblemV3 = z.infer<typeof DsaProblemV3Schema>;
export type SqlDrillV3 = z.infer<typeof SqlDrillV3Schema>;
export type CoreCsCardV3 = z.infer<typeof CoreCsCardV3Schema>;
export type ContentBundleV2 = z.infer<typeof ContentBundleV2Schema>;

// Gate 6: Anti-Slop Prose Linter
const SLOP_PATTERNS: Array<{ rx: RegExp; reason: string }> = [
  { rx: /\bsupercharge\b/i, reason: 'Contains banned hype word "supercharge"' },
  { rx: /\bin the world of computer science\b/i, reason: "Contains generic textbook cliché intro" },
  { rx: /\blet'?s dive in\b/i, reason: 'Contains banned cheerleader phrase "dive in"' },
  { rx: /\byou'?ve got this\b/i, reason: "Contains patronizing cheerleader copy" },
  { rx: /\bawesome job\b/i, reason: "Contains patronizing praise" },
];

export function lintAntiSlopProse(text: string, maxWords?: number): string[] {
  const issues: string[] = [];
  for (const { rx, reason } of SLOP_PATTERNS) {
    if (rx.test(text)) issues.push(reason);
  }
  if (maxWords !== undefined) {
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    if (words > maxWords) {
      issues.push(`Exceeds ${maxWords}-word budget (${words} words)`);
    }
  }
  return issues;
}
