import { z } from "zod";

export const DomainSchema = z.enum(["dsa", "sql", "core_cs"]);
export const TargetLanguageSchema = z.enum(["any", "python", "cpp", "java", "go"]);

export const DagNodePackSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    domain: DomainSchema,
    category: z.string().min(1),
    tier: z.number().int().min(0).max(5).optional(),
    slotIndex: z.number().int().min(0).optional(),
    prerequisites: z.array(z.string().min(1)).max(3),
    aliases: z.array(z.string().trim().min(1)).min(1),
    interview_weights: z.record(z.string().min(1), z.number().gt(0).lte(1)),
    language_instantiated: z.boolean(),
  })
  .strict();

export const SkillDagPackSchema = z
  .object({
    version: z.string().min(1),
    nodes: z.array(DagNodePackSchema).min(1),
  })
  .strict()
  .superRefine((pack, ctx) => {
    // The graph's size is whatever the graph says it is; slotIndex only has to
    // be a unique index into it. Pinning the count here would mean growing the
    // graph breaks the loader, which is a gate nobody would look at.
    const seen = new Map<number, string>();
    pack.nodes.forEach((node, i) => {
      if (node.slotIndex === undefined) return;
      if (node.slotIndex >= pack.nodes.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `node "${node.id}" has slotIndex ${node.slotIndex} outside 0..${pack.nodes.length - 1}`,
          path: ["nodes", i, "slotIndex"],
        });
        return;
      }
      const owner = seen.get(node.slotIndex);
      if (owner !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `nodes "${owner}" and "${node.id}" share slotIndex ${node.slotIndex}`,
          path: ["nodes", i, "slotIndex"],
        });
        return;
      }
      seen.set(node.slotIndex, node.id);
    });
  });

export const RoleTrackPackSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    description: z.string().min(1),
    version: z.string().min(1),
    interview_weights: z.record(z.string().min(1), z.number().gt(0).lte(1)),
  })
  .strict();

export const LoopProfilePackSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    description: z.string().min(1),
    version: z.string().min(1),
    rounds: z
      .array(
        z
          .object({
            id: z.string().min(1),
            name: z.string().min(1),
            sections: z
              .array(
                z
                  .object({
                    domain: DomainSchema,
                    subskill_ids: z.array(z.string().min(1)).min(1).optional(),
                    item_count: z.number().int().positive(),
                    difficulty_range: z.tuple([
                      z.number().int().min(800).max(2400),
                      z.number().int().min(800).max(2400),
                    ]),
                    time_budget_minutes: z.number().int().positive(),
                  })
                  .strict(),
              )
              .min(1),
            pass_rule: z
              .object({
                min_items_passed: z.number().int().positive(),
              })
              .strict(),
          })
          .strict(),
      )
      .min(1),
    overall_pass_rule: z
      .object({
        min_rounds_passed: z.number().int().positive(),
        required_round_ids: z.array(z.string().min(1)),
      })
      .strict(),
  })
  .strict();

const HttpsUrlSchema = z
  .string()
  .url()
  .refine((u) => u.startsWith("https://"), "URL must use https://");

export const DsaProblemItemSchema = z
  .object({
    id: z.string().min(1),
    platform: z.enum(["leetcode", "cadence"]),
    slug: z.string().regex(/^[a-z0-9-]+$/),
    url: HttpsUrlSchema,
    title: z.string().min(1),
    subskills: z.array(z.string().min(1)).min(1),
    archetype: z.string().min(1),
    difficulty_elo: z.number().int().min(800).max(2400),
    par_minutes: z.number().int().min(5).max(90),
    tags: z.array(z.string().min(1)).min(1),
    testcases_ref: z.string().nullable(),
    verified_at: z.string().nullable(),
    source: z.string().min(1),
    statement_md: z.string().min(20).optional(),
    starter_code: z
      .object({
        python: z.string().min(1),
        cpp: z.string().min(1),
        java: z.string().min(1),
        go: z.string().min(1),
      })
      .optional(),
    judge_spec: z
      .object({ entry_fn: z.string().min(1), comparator: z.string().min(1) })
      .passthrough()
      .optional(),
    test_cases: z
      .array(
        z
          .object({
            name: z.string().min(1),
            args: z.array(z.unknown()).optional(),
            input: z.string().optional(),
            expected: z.unknown(),
            visibility: z.enum(["public", "hidden"]),
          })
          .passthrough(),
      )
      .min(1)
      .optional(),
  })
  .strict();

export const DsaProblemPackSchema = z
  .object({
    version: z.string().min(1),
    items: z.array(DsaProblemItemSchema).min(1),
  })
  .strict();

export const SqlDrillItemSchema = z
  .object({
    id: z.string().min(1),
    subskills: z.array(z.string().min(1)).min(1),
    archetype: z.string().min(1),
    difficulty_elo: z.number().int().min(800).max(2400),
    par_minutes: z.number().int().min(5).max(60),
    title: z.string().min(1),
    prompt: z.string().min(1),
    schema_sql: z.string().min(1),
    seed_sql: z.string().min(1),
    reference_query: z.string().min(1),
    // Column order the grader enforces. JSON object key order is not a reliable source for it.
    expected_columns: z.array(z.string().min(1)).min(1).optional(),
    expected_rows: z.array(z.record(z.string(), z.unknown())),
    order_sensitive: z.boolean(),
    tags: z.array(z.string().min(1)).min(1),
    verified_at: z.string().nullable(),
    source: z.string().min(1),
  })
  .strict();

export const SqlDrillPackSchema = z
  .object({
    version: z.string().min(1),
    drills: z.array(SqlDrillItemSchema).min(1),
  })
  .strict();

export const CoreCsCardItemSchema = z
  .object({
    id: z.string().min(1),
    subskill_id: z.string().min(1),
    language: TargetLanguageSchema,
    difficulty_elo: z.number().int().min(800).max(2400),
    prompt: z.string().min(1),
    answer: z.string().min(1),
    key_points: z.array(z.string().min(1)).min(1),
    tags: z.array(z.string().min(1)).min(1),
    verified_at: z.string().nullable(),
    source: z.string().min(1),
  })
  .strict();

export const CoreCsCardPackSchema = z
  .object({
    version: z.string().min(1),
    cards: z.array(CoreCsCardItemSchema).min(1),
  })
  .strict();

export const McqDiagnosticItemSchema = z
  .object({
    id: z.string().min(1),
    domain: DomainSchema,
    subskill_id: z.string().min(1),
    question: z.string().min(1),
    options: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1), z.string().min(1)]),
    correct_index: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
    rationale: z.string().min(1),
    irt: z
      .object({
        a: z.number().positive(),
        b: z.number().min(-3).max(3),
        c: z.number().min(0).max(0.5),
      })
      .strict(),
    median_response_time_ms: z.number().int().min(5000).max(90000),
    verified_at: z.string().nullable(),
    source: z.string().min(1),
  })
  .strict()
  .refine((m) => new Set(m.options).size === 4, "MCQ options must be 4 distinct strings.");

export const McqDiagnosticPackSchema = z
  .object({
    version: z.string().min(1),
    items: z.array(McqDiagnosticItemSchema).min(1),
  })
  .strict();

export const CodingProbeTestCaseSchema = z
  .object({
    name: z.string().min(1),
    input_json: z.string().min(1),
    expected_stdout: z.string().min(1),
  })
  .strict();

export const CodingProbeItemSchema = z
  .object({
    id: z.string().min(1),
    probe_group: z.enum([
      "arrays_hashing",
      "sliding_window_binary_search",
      "recursion_graph_basics",
    ]),
    subskills: z.array(z.string().min(1)).min(1),
    archetype: z.string().min(1),
    difficulty_elo: z.number().int().min(800).max(2400),
    par_minutes: z.number().int().min(5).max(30),
    title: z.string().min(1),
    prompt: z.string().min(1),
    starter_templates: z
      .object({
        python: z.string().min(1),
        cpp: z.string().min(1),
        java: z.string().min(1),
        go: z.string().min(1),
      })
      .strict(),
    reference_solution_python: z.string().min(1),
    test_cases: z.array(CodingProbeTestCaseSchema).min(8),
    verified_at: z.string().nullable(),
    source: z.string().min(1),
  })
  .strict();

export const CodingProbePackSchema = z
  .object({
    version: z.string().min(1),
    probes: z.array(CodingProbeItemSchema).min(1),
  })
  .strict();

export const MachineCodingSpecSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    excluded_from_mastery: z.literal(true),
    summary: z.string().min(1),
    functional_requirements: z.array(z.string().min(1)).min(3),
    non_functional_requirements: z.array(z.string().min(1)).min(2),
    design_checklist: z.array(z.string().min(1)).min(4),
    edge_cases: z.array(z.string().min(1)).min(3),
    verified_at: z.string().nullable(),
    source: z.string().min(1),
  })
  .strict();

export const MachineCodingPackSchema = z
  .object({
    version: z.string().min(1),
    specs: z.array(MachineCodingSpecSchema).min(1),
  })
  .strict();

export type DsaProblemItem = z.infer<typeof DsaProblemItemSchema>;
export type SqlDrillItem = z.infer<typeof SqlDrillItemSchema>;
export type CoreCsCardItem = z.infer<typeof CoreCsCardItemSchema>;
export type McqDiagnosticItem = z.infer<typeof McqDiagnosticItemSchema>;
export type CodingProbeItem = z.infer<typeof CodingProbeItemSchema>;
export type MachineCodingSpec = z.infer<typeof MachineCodingSpecSchema>;
