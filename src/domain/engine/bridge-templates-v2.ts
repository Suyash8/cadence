// src/domain/engine/bridge-templates-v2.ts — AI Bridge 2.0: 6 Task-Specific Prompt Templates & Learner Context Packet

export type BridgeTemplateId =
  | "TPL_BEGINNER_LESSON"
  | "TPL_DSA_TRANSFER"
  | "TPL_SQL_DRILL"
  | "TPL_CS_SCENARIO"
  | "TPL_COMPANY_SPRINT"
  | "TPL_CUSTOM_TOPIC";

export function generateModeForTemplate(templateId: BridgeTemplateId): "drill_pack" | "jd_sprint" {
  return templateId === "TPL_COMPANY_SPRINT" ? "jd_sprint" : "drill_pack";
}

export interface BridgeTemplateMeta {
  id: BridgeTemplateId;
  shortLabel: string;
  title: string;
  useCase: string;
  outputs: string;
  guardrail: string;
}

export const BRIDGE_TEMPLATES: readonly BridgeTemplateMeta[] = [
  {
    id: "TPL_BEGINNER_LESSON",
    shortLabel: "Lesson",
    title: "Guided lesson",
    useCase: "Explain a topic from scratch with 4-step traces and Guided Skeletons.",
    outputs: "1 micro_lesson + 1 beginner drill",
    guardrail: "Max 120 words/card, 4-step trace, Guided Skeleton required.",
  },
  {
    id: "TPL_DSA_TRANSFER",
    shortLabel: "Transfer DSA",
    title: "Transfer to a new problem",
    useCase: "Generate fresh disguises for a pattern you already memorized.",
    outputs: "2 self-contained dsa_problems",
    guardrail: "New surface story, 3 Common Traps, Python reference + test cases.",
  },
  {
    id: "TPL_SQL_DRILL",
    shortLabel: "SQL Drill",
    title: "SQL drill, checked against a database",
    useCase: "Drill PostgreSQL 16 window frames, joins, or gaps & islands.",
    outputs: "2 sql_drills (verified live in PGlite)",
    guardrail: "Postgres 16 syntax, tie/NULL seed rows, regex trap matcher.",
  },
  {
    id: "TPL_CS_SCENARIO",
    shortLabel: "CS Scenario",
    title: "Production incident cards",
    useCase: "Generate concrete outage scenarios for MVCC, Kafka, TCP, or locks.",
    outputs: "4 core_cs_cards",
    guardrail: "Zero textbook trivia; 3 rubric checkpoints + interviewer follow-up.",
  },
  {
    id: "TPL_COMPANY_SPRINT",
    shortLabel: "Company Sprint",
    title: "One-week company sprint",
    useCase: "Weight your existing DAG toward Stripe, Uber, or Jane Street loops.",
    outputs: "2–4 plan_hints + tailored drills",
    guardrail: "Maps strictly to existing DAG IDs; zero hallucinated cycles.",
  },
  {
    id: "TPL_CUSTOM_TOPIC",
    shortLabel: "Custom Topic",
    title: "New skills for the graph",
    useCase: "Add ClickHouse MergeTrees, Rust Lifetimes, or niche systems topics.",
    outputs: "1–2 usr_* nodes + lesson + cards",
    guardrail: "Attaches cleanly to existing whitelist prerequisites (max 3).",
  },
] as const;

export interface LearnerContextInput {
  experienceTierLabel: string;
  explanationStyle: "concise" | "step_by_step";
  preferredLanguage: string;
  targetLoop: string;
  targetCompanyArchetype?: string;
  recurringTraps: readonly string[];
  validSkillIds: readonly string[];
}

export function buildLearnerContextPacket(ctx: LearnerContextInput): string {
  const styleText =
    ctx.explanationStyle === "step_by_step"
      ? "Hand-Holding Step-by-Step (include Guided Skeletons + concrete 4-element traces)"
      : "Direct & Concise (invariants, complexity analysis, minimal boilerplate)";

  const traps =
    ctx.recurringTraps.length > 0
      ? JSON.stringify(ctx.recurringTraps.slice(0, 4))
      : '["Off-by-one boundary checks", "RANK() vs DENSE_RANK() on ties"]';

  return [
    "LEARNER CONTEXT (Anonymized — Zero PII):",
    `- Experience Tier: ${ctx.experienceTierLabel}`,
    `- Explanation Style: ${styleText}`,
    `- Preferred Language: ${ctx.preferredLanguage}`,
    `- Target Loop: ${ctx.targetLoop}${ctx.targetCompanyArchetype ? ` (${ctx.targetCompanyArchetype})` : ""}`,
    `- Top Recurring Traps: ${traps}`,
    `- Valid Existing Skill IDs You May Reference: ${JSON.stringify(ctx.validSkillIds.slice(0, 18))}`,
  ].join("\n");
}

export function compileBridgeV2Prompt(args: {
  templateId: BridgeTemplateId;
  promptId: string;
  scopeTopic: string;
  context: LearnerContextInput;
}): string {
  const contextBlock = buildLearnerContextPacket(args.context);
  const scope = args.scopeTopic.trim() || args.context.validSkillIds[0] || "dsa_sliding_window_var";

  const sharedHeader = [
    "SYSTEM ROLE: You are a calm senior staff engineer authoring structured learning material for Cadence.",
    'VOICE RULES: Plain English, concrete 4-element traces, zero exclamation marks, zero "In the world of computer science..." intros.',
    "",
    contextBlock,
    "",
  ].join("\n");

  switch (args.templateId) {
    case "TPL_BEGINNER_LESSON":
      return [
        sharedHeader,
        `TASK: Generate 1 Interactive Micro-Lesson and 1 Guided Beginner DSA Drill for "${scope}".`,
        "OUTPUT CONTRACT:",
        "- Return ONLY a single valid JSON object (markdown ```json fences are allowed).",
        `- Include exact "bundle_version": 2 and "prompt_id": "${args.promptId}".`,
        "- Every lesson hook_md <= 120 words. Include 3-5 worked_steps and 1-2 micro_checks.",
        "",
        "EXACT TARGET JSON EXAMPLE:",
        JSON.stringify(
          {
            bundle_version: 2,
            prompt_id: args.promptId,
            micro_lessons: [
              {
                id: "usr_les_example_01",
                skill_id: args.context.validSkillIds[0] ?? "ah.frequency_maps",
                tier: 0,
                title: "Step-by-Step Invariant Walkthrough",
                estimated_minutes: 4,
                hook_md:
                  "Scanning an array for a pair takes O(N^2). Storing seen complements in a hash map drops that to O(N) in one pass.",
                mental_model:
                  "Check for target - x before inserting x so an index never matches itself.",
                worked_input: "nums = [2, 7, 11, 15], target = 9",
                worked_steps: [
                  {
                    step_num: 1,
                    state_snapshot: "i=0, seen={}",
                    action_explanation: "Store 2 -> 0.",
                  },
                  {
                    step_num: 2,
                    state_snapshot: "i=1, seen={2:0}",
                    action_explanation: "Complement 2 exists at index 0; return [0, 1].",
                  },
                ],
                micro_checks: [
                  {
                    id: "usr_chk_01",
                    kind: "spot_bug",
                    prompt_md: "Why check for the complement before inserting the current element?",
                    code_snippet: null,
                    options: [
                      "Prevents an element from matching itself",
                      "Makes hashing O(log N)",
                      "Saves memory",
                      "Avoids negative keys",
                    ],
                    correct_index: 0,
                    explanation: "Checking first guarantees two distinct indices.",
                  },
                ],
              },
            ],
            dsa_problems: [],
            sql_drills: [],
            core_cs_cards: [],
            nodes: [],
            plan_hints: [],
          },
          null,
          2,
        ),
      ].join("\n");

    case "TPL_DSA_TRANSFER":
      return [
        sharedHeader,
        `TASK: Create 2 original, self-contained DSA transfer problems for "${scope}" using fresh surface stories.`,
        "OUTPUT CONTRACT:",
        `- Return ONLY one valid JSON object with "bundle_version": 2 and "prompt_id": "${args.promptId}".`,
        "- Include statement_md, constraints, playbook (with 3 common_traps), reference_solutions.python, and >= 5 executable test_cases.",
        "- Do NOT link to external URLs; make each problem 100% solvable in-app.",
        "",
        "EXACT TARGET JSON EXAMPLE:",
        JSON.stringify(
          {
            bundle_version: 2,
            prompt_id: args.promptId,
            dsa_problems: [
              {
                id: "usr_dsa_deploy_waves",
                skill_id: args.context.validSkillIds[0] ?? "gr.topological_sort",
                tier: 3,
                archetype: "kahn_dependency_wave",
                difficulty_elo: 1520,
                par_minutes: 18,
                title: "Microservice Deploy Wave Order",
                strict_title: "Service Dependency Sequence",
                statement_md:
                  "Given n services labeled 0..n-1 and pairs [svc, dep] meaning dep must deploy before svc, return a valid order or [] on cycle.",
                constraints: ["1 <= n <= 10^4", "0 <= len(deps) <= 5 * 10^4"],
                playbook: {
                  pattern_name: "Kahn's BFS Topological Sort",
                  mental_model: "Queue services with in-degree 0 and peel waves until empty.",
                  time_target: "O(V + E)",
                  space_target: "O(V + E)",
                  common_traps: [
                    {
                      id: "t1",
                      title: "Reversed edge",
                      explanation: "Build edge dep -> svc and increment indeg[svc].",
                      failing_input_signature: "n=2, deps=[[1,0]]",
                    },
                  ],
                },
                reference_solutions: {
                  python:
                    "from collections import deque\ndef solve(n, deps):\n    adj = [[] for _ in range(n)]\n    indeg = [0] * n\n    for svc, dep in deps:\n        adj[dep].append(svc); indeg[svc] += 1\n    q = deque(i for i in range(n) if indeg[i] == 0)\n    out = []\n    while q:\n        u = q.popleft(); out.append(u)\n        for v in adj[u]:\n            indeg[v] -= 1\n            if indeg[v] == 0: q.append(v)\n    return out if len(out) == n else []",
                },
                test_cases: [
                  {
                    id: "tc1",
                    input_json: '{"n":2,"deps":[[1,0]]}',
                    expected_json: "[0,1]",
                    is_sample: true,
                    failure_diagnosis: "Check edge direction dep -> svc.",
                  },
                ],
              },
            ],
            micro_lessons: [],
            sql_drills: [],
            core_cs_cards: [],
            nodes: [],
            plan_hints: [],
          },
          null,
          2,
        ),
      ].join("\n");

    case "TPL_SQL_DRILL":
      return [
        sharedHeader,
        `TASK: Create 2 PostgreSQL 16 drills for "${scope}".`,
        "OUTPUT CONTRACT:",
        `- Return ONLY one valid JSON object with "bundle_version": 2 and "prompt_id": "${args.promptId}".`,
        "- Use valid PostgreSQL 16 syntax (no MySQL backticks or IFNULL; use COALESCE).",
        "- Cadence executes schema_sql + seed_sql + reference_query live in PGlite during import and verifies expected_rows.",
        "",
        "EXACT TARGET JSON EXAMPLE:",
        JSON.stringify(
          {
            bundle_version: 2,
            prompt_id: args.promptId,
            sql_drills: [
              {
                id: "usr_sql_rolling_7d_rev",
                skill_id: args.context.validSkillIds[0] ?? "sql.window_functions",
                tier: 3,
                archetype: "range_interval_rolling",
                difficulty_elo: 1560,
                par_minutes: 12,
                title: "7-Calendar-Day Rolling Ledger Revenue",
                prompt_md:
                  "Compute each day's tx_date and 7-calendar-day rolling rev_7d. Sort by tx_date ASC.",
                schema_sql:
                  "CREATE TABLE daily_rev (tx_date DATE PRIMARY KEY, amount INT NOT NULL);",
                seed_sql:
                  "INSERT INTO daily_rev VALUES ('2026-01-01',100),('2026-01-03',200),('2026-01-10',50);",
                reference_query:
                  "SELECT tx_date::TEXT AS tx_date, SUM(amount) OVER (ORDER BY tx_date RANGE BETWEEN INTERVAL '6 days' PRECEDING AND CURRENT ROW)::INT AS rev_7d FROM daily_rev ORDER BY tx_date;",
                expected_columns: ["tx_date", "rev_7d"],
                expected_rows: [
                  { tx_date: "2026-01-01", rev_7d: 100 },
                  { tx_date: "2026-01-03", rev_7d: 300 },
                  { tx_date: "2026-01-10", rev_7d: 50 },
                ],
                order_sensitive: true,
                trap_detectors: [
                  {
                    id: "t-rows",
                    pattern_regex: "ROWS\\s+BETWEEN",
                    diagnosis:
                      "ROWS counts physical rows instead of calendar days; use RANGE BETWEEN INTERVAL '6 days' PRECEDING.",
                  },
                ],
              },
            ],
            micro_lessons: [],
            dsa_problems: [],
            core_cs_cards: [],
            nodes: [],
            plan_hints: [],
          },
          null,
          2,
        ),
      ].join("\n");

    case "TPL_CS_SCENARIO":
      return [
        sharedHeader,
        `TASK: Create 4 production incident Core CS cards for "${scope}" (language: "${args.context.preferredLanguage}").`,
        "OUTPUT CONTRACT:",
        '- Never write "What is X?" textbook trivia. Describe a concrete production failure or architecture trade-off.',
        "- Include strictly 3 rubric_checkpoints and 1 sharp interviewer_followup.",
        "",
        "EXACT TARGET JSON EXAMPLE:",
        JSON.stringify(
          {
            bundle_version: 2,
            prompt_id: args.promptId,
            core_cs_cards: [
              {
                id: "usr_cs_cache_stampede_01",
                subskill_id: args.context.validSkillIds[0] ?? "cs.caching",
                tier: 4,
                language: "any",
                difficulty_elo: 1680,
                title: "Hot-Key TTL Expiry Thundering Herd",
                scenario_md:
                  "At 12:00:00 a hot Redis key expires and 4,000 app servers miss cache simultaneously, saturating PostgreSQL. Explain 3 distinct defenses.",
                rubric_checkpoints: [
                  "Singleflight request coalescing so only 1 caller recomputes while others wait.",
                  "Probabilistic early recomputation (XFetch) or background refresh before TTL expiry.",
                  "Stale-while-revalidate or jittered TTLs to prevent synchronized expiry waves.",
                ],
                interviewer_followup:
                  "What happens if the singleflight leader crashes mid-query? Bound wait time with a context deadline and fall back.",
              },
            ],
            micro_lessons: [],
            dsa_problems: [],
            sql_drills: [],
            nodes: [],
            plan_hints: [],
          },
          null,
          2,
        ),
      ].join("\n");

    case "TPL_COMPANY_SPRINT":
      return [
        sharedHeader,
        `TASK: Build a targeted 7-day interview sprint for "${scope}" using ONLY existing valid skill IDs.`,
        "OUTPUT CONTRACT:",
        `- Emit 2-4 plan_hints (priority_multiplier 1.2–2.5, expires_in_days 7–14) with "prompt_id": "${args.promptId}".`,
        "- Never invent Elo or mastery scores.",
        "",
        "EXACT TARGET JSON EXAMPLE:",
        JSON.stringify(
          {
            bundle_version: 2,
            prompt_id: args.promptId,
            plan_hints: [
              {
                id: "usr_hint_sprint_1",
                subskill_id: args.context.validSkillIds[0] ?? "sql.window_functions",
                priority_multiplier: 2.0,
                expires_in_days: 10,
                reason: "High frequency of rolling-window and ledger aggregation questions.",
              },
            ],
            micro_lessons: [],
            dsa_problems: [],
            sql_drills: [],
            core_cs_cards: [],
            nodes: [],
          },
          null,
          2,
        ),
      ].join("\n");

    case "TPL_CUSTOM_TOPIC":
    default:
      return [
        sharedHeader,
        `TASK: Create 1-2 new custom Skill DAG nodes for "${scope}" attached to valid whitelist prerequisites, plus 1 Micro-Lesson or Core CS cards.`,
        "OUTPUT CONTRACT:",
        '- New node IDs MUST start with "usr_" (e.g. "usr_clickhouse_mergetree").',
        "- Maximum 3 prerequisites per node, strictly from the Valid Skill ID list above.",
        "",
        "EXACT TARGET JSON EXAMPLE:",
        JSON.stringify(
          {
            bundle_version: 2,
            prompt_id: args.promptId,
            nodes: [
              {
                id: "usr_custom_topic_node",
                name: scope,
                domain: "core_cs",
                tier: 4,
                category: "Custom Systems",
                prerequisites: args.context.validSkillIds.slice(0, 2),
                aliases: [scope.toLowerCase()],
              },
            ],
            micro_lessons: [],
            dsa_problems: [],
            sql_drills: [],
            core_cs_cards: [],
            plan_hints: [],
          },
          null,
          2,
        ),
      ].join("\n");
  }
}
