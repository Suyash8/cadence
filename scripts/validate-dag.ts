import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

const EXPECTED_IDS_BY_DOMAIN = {
  dsa: [
    "ah.frequency_maps",
    "ah.prefix_sums",
    "ah.in_place_ops",
    "ah.grouping_encoding",
    "tp.converging",
    "tp.fast_slow_partition",
    "tp.merge_dedupe",
    "sw.fixed",
    "sw.variable_longest",
    "sw.variable_shortest_cover",
    "st.matching_simulation",
    "st.monotonic",
    "st.expression_eval",
    "bs.classic_boundaries",
    "bs.rotated_modified",
    "bs.answer_space",
    "ll.reversal_pointers",
    "ll.cycle_merge",
    "tr.traversals",
    "tr.bst",
    "tr.path_recursion",
    "tr.construction_serialization",
    "hp.top_k",
    "hp.two_heaps",
    "hp.k_way_merge",
    "bt.subsets_perms",
    "bt.combination_constraints",
    "bt.grid_search",
    "gr.traversal_grid",
    "gr.topo_sort",
    "gr.union_find",
    "gr.shortest_path",
    "gr.cycle_bipartite",
    "dp.one_d",
    "dp.grid_2d",
    "dp.knapsack",
    "dp.string_lcs_edit",
    "dp.state_machine_interval",
    "gi.intervals",
    "gi.greedy_choice",
    "tb.trie",
    "tb.bit_ops",
  ],
  sql: [
    "sql.select_filter",
    "sql.joins",
    "sql.aggregation_groupby",
    "sql.subqueries_cte",
    "sql.window_functions",
    "sql.set_ops_null",
    "sql.dml_constraints",
    "sql.indexing_plans",
  ],
  core_cs: [
    "os.processes_threads",
    "os.scheduling",
    "os.memory_virtual",
    "os.sync_deadlocks",
    "os.io_filesystems",
    "dbms.relational_normalization",
    "dbms.transactions_acid",
    "dbms.indexing_storage",
    "dbms.concurrency_control",
    "dbms.query_execution",
    "cn.layers_tcp_ip",
    "cn.tcp_mechanics",
    "cn.http_tls_dns",
    "cn.sockets_io",
    "conc.threads_locks",
    "conc.atomics_memory_model",
    "conc.producer_consumer",
    "conc.thread_pools",
    "lang.memory_model",
    "lang.object_model",
    "lang.runtime_gc",
    "lang.stdlib_containers",
  ],
} as const;

const TIER_0_IDS = new Set<string>([
  "ah.frequency_maps",
  "ah.prefix_sums",
  "ah.in_place_ops",
  "ah.grouping_encoding",
  "tp.converging",
  "sw.fixed",
  "st.matching_simulation",
  "bs.classic_boundaries",
  "ll.reversal_pointers",
  "tr.traversals",
  "sql.select_filter",
  "os.processes_threads",
  "dbms.relational_normalization",
  "cn.layers_tcp_ip",
  "lang.memory_model",
]);

const REQUIRED_EDGES: ReadonlyArray<readonly [string, string]> = [
  ["gr.shortest_path", "hp.top_k"],
  ["gr.shortest_path", "gr.traversal_grid"],
  ["dp.knapsack", "dp.one_d"],
  ["os.sync_deadlocks", "os.processes_threads"],
];

const DomainSchema = z.enum(["dsa", "sql", "core_cs"]);

const DagNodeSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  domain: DomainSchema,
  category: z.string().min(1),
  prerequisites: z.array(z.string().min(1)).max(3),
  aliases: z.array(z.string().trim().min(1)).min(1),
  interview_weights: z.record(z.string().min(1), z.number().gt(0).lte(1)),
  language_instantiated: z.boolean(),
});

const SkillDagSchema = z.object({
  version: z.string().min(1),
  nodes: z.array(DagNodeSchema).min(72).max(200),
});

const TrackSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  version: z.string().min(1),
  interview_weights: z.record(z.string().min(1), z.number().gt(0).lte(1)),
});

const LoopSectionSchema = z.object({
  domain: DomainSchema,
  subskill_ids: z.array(z.string().min(1)).min(1).optional(),
  item_count: z.number().int().positive(),
  difficulty_range: z.tuple([
    z.number().int().min(800).max(2400),
    z.number().int().min(800).max(2400),
  ]),
  time_budget_minutes: z.number().int().positive(),
});

const LoopRoundSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  sections: z.array(LoopSectionSchema).min(1),
  pass_rule: z.object({
    min_items_passed: z.number().int().positive(),
  }),
});

const LoopProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  version: z.string().min(1),
  rounds: z.array(LoopRoundSchema).min(1),
  overall_pass_rule: z.object({
    min_rounds_passed: z.number().int().positive(),
    required_round_ids: z.array(z.string().min(1)),
  }),
});

function fail(message: string): never {
  console.error(`VALIDATION FAILED: ${message}`);
  process.exit(1);
}

function readJsonFile(filePath: string): unknown {
  const raw = fs.readFileSync(filePath, "utf8");
  return JSON.parse(raw) as unknown;
}

function assertNoSalaryFields(value: unknown, trail: string): void {
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoSalaryFields(item, `${trail}[${idx}]`));
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      const lower = key.toLowerCase();
      if (lower.includes("salary") || lower.includes("compensation")) {
        fail(`Forbidden salary/compensation field "${trail}.${key}" found in loop profile.`);
      }
      assertNoSalaryFields(child, `${trail}.${key}`);
    }
  }
}

function main(): void {
  const rootDir = process.cwd();
  const dagPath = path.join(rootDir, "content", "skill-dag.json");
  const tracksDir = path.join(rootDir, "content", "tracks");
  const profilesDir = path.join(rootDir, "content", "loop-profiles");

  if (!fs.existsSync(dagPath)) {
    fail(`Missing ${dagPath}`);
  }

  const dagResult = SkillDagSchema.safeParse(readJsonFile(dagPath));
  if (!dagResult.success) {
    fail(`skill-dag.json schema error: ${dagResult.error.message}`);
  }
  const dag = dagResult.data;

  // 1. Exact ID set & domain assignment
  const nodeMap = new Map<string, (typeof dag.nodes)[number]>();
  for (const node of dag.nodes) {
    if (nodeMap.has(node.id)) {
      fail(`Duplicate node id: ${node.id}`);
    }
    nodeMap.set(node.id, node);
  }

  const allExpectedIds = new Set<string>([
    ...EXPECTED_IDS_BY_DOMAIN.dsa,
    ...EXPECTED_IDS_BY_DOMAIN.sql,
    ...EXPECTED_IDS_BY_DOMAIN.core_cs,
  ]);
  if (allExpectedIds.size !== 72) {
    fail(`Internal bug: expected 72 unique IDs, got ${allExpectedIds.size}`);
  }

  for (const [domain, expectedList] of Object.entries(EXPECTED_IDS_BY_DOMAIN) as Array<
    [z.infer<typeof DomainSchema>, readonly string[]]
  >) {
    for (const id of expectedList) {
      const node = nodeMap.get(id);
      if (!node) {
        fail(`Missing required sub-skill id "${id}" in domain "${domain}"`);
      }
      if (node.domain !== domain) {
        fail(`Node "${id}" has domain "${node.domain}", expected "${domain}"`);
      }
    }
  }

  // 2. Category counts
  const dsaCategories = new Map<string, number>();
  const coreCsCategories = new Map<string, number>();
  for (const node of dag.nodes) {
    if (node.domain === "dsa") {
      dsaCategories.set(node.category, (dsaCategories.get(node.category) ?? 0) + 1);
    } else if (node.domain === "core_cs") {
      coreCsCategories.set(node.category, (coreCsCategories.get(node.category) ?? 0) + 1);
    }
  }
  if (dsaCategories.size < 13) {
    fail(`Expected at least 13 DSA pattern categories, got ${dsaCategories.size}`);
  }
  if (coreCsCategories.size < 5) {
    fail(`Expected at least 5 Core CS categories, got ${coreCsCategories.size}`);
  }

  // 3. Tier-0 & prerequisite edges validation
  let edgeCount = 0;
  for (const node of dag.nodes) {
    if (TIER_0_IDS.has(node.id)) {
      if (node.prerequisites.length !== 0) {
        fail(
          `Tier-0 node "${node.id}" must have 0 prerequisites, got ${node.prerequisites.length}`,
        );
      }
    } else if (node.prerequisites.length > 3) {
      fail(
        `Node "${node.id}" must have at most 3 prerequisites, got ${node.prerequisites.length}`,
      );
    }
    const seenPrereqs = new Set<string>();
    for (const prereq of node.prerequisites) {
      if (prereq === node.id) {
        fail(`Self-loop detected on "${node.id}"`);
      }
      if (!nodeMap.has(prereq)) {
        fail(`Node "${node.id}" references missing prerequisite "${prereq}"`);
      }
      if (seenPrereqs.has(prereq)) {
        fail(`Node "${node.id}" lists duplicate prerequisite "${prereq}"`);
      }
      seenPrereqs.add(prereq);
      edgeCount += 1;
    }
  }

  // 4. Required edges
  for (const [childId, parentId] of REQUIRED_EDGES) {
    const child = nodeMap.get(childId);
    if (!child || !child.prerequisites.includes(parentId)) {
      fail(`Required edge missing: ${childId} <- ${parentId}`);
    }
  }

  // 5. Kahn's topological sort (acyclicity + max depth <= 4)
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  const depth = new Map<string, number>();

  for (const node of dag.nodes) {
    inDegree.set(node.id, node.prerequisites.length);
    dependents.set(node.id, []);
    depth.set(node.id, 0);
  }
  for (const node of dag.nodes) {
    for (const prereq of node.prerequisites) {
      const list = dependents.get(prereq);
      if (list) list.push(node.id);
    }
  }

  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }

  let visitedCount = 0;
  let maxDepth = 0;
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) continue;
    visitedCount += 1;
    const currentDepth = depth.get(current) ?? 0;
    if (currentDepth > maxDepth) maxDepth = currentDepth;

    for (const dep of dependents.get(current) ?? []) {
      const prevDepDepth = depth.get(dep) ?? 0;
      if (currentDepth + 1 > prevDepDepth) {
        depth.set(dep, currentDepth + 1);
      }
      const nextDeg = (inDegree.get(dep) ?? 0) - 1;
      inDegree.set(dep, nextDeg);
      if (nextDeg === 0) {
        queue.push(dep);
      }
    }
  }

  if (visitedCount !== dag.nodes.length) {
    fail(
      `Cycle detected in skill DAG: topological sort visited ${visitedCount}/${dag.nodes.length} nodes`,
    );
  }
  if (maxDepth > 6) {
    fail(`Skill DAG max depth ${maxDepth} exceeds limit of 6`);
  }

  // 6. Role tracks & interview_weights parity
  if (!fs.existsSync(tracksDir)) {
    fail(`Missing tracks directory: ${tracksDir}`);
  }
  const trackFiles = fs
    .readdirSync(tracksDir)
    .filter((f) => f.endsWith(".json"))
    .sort();
  if (trackFiles.length < 2) {
    fail(`Expected at least 2 role tracks, found ${trackFiles.length}`);
  }

  const tracks = new Map<string, z.infer<typeof TrackSchema>>();
  for (const file of trackFiles) {
    const parsed = TrackSchema.safeParse(readJsonFile(path.join(tracksDir, file)));
    if (!parsed.success) {
      fail(`Track "${file}" schema error: ${parsed.error.message}`);
    }
    const track = parsed.data;
    if (tracks.has(track.id)) {
      fail(`Duplicate track id "${track.id}"`);
    }
    const weightKeys = Object.keys(track.interview_weights);
    if (weightKeys.length < 72) {
      fail(`Track "${track.id}" must cover at least 72 base sub-skills, got ${weightKeys.length}`);
    }
    for (const id of allExpectedIds) {
      const w = track.interview_weights[id];
      if (w === undefined) {
        fail(`Track "${track.id}" missing weight for "${id}"`);
      }
      const node = nodeMap.get(id);
      if (!node || node.interview_weights[track.id] !== w) {
        fail(
          `Weight mismatch for node "${id}" on track "${track.id}": DAG=${node?.interview_weights[track.id]} vs track=${w}`,
        );
      }
    }
    tracks.set(track.id, track);
  }

  if (!tracks.has("systems-backend") || !tracks.has("general-sde")) {
    fail('Required role tracks "systems-backend" and "general-sde" must both exist');
  }
  for (const node of dag.nodes) {
    for (const trackId of Object.keys(node.interview_weights)) {
      if (!tracks.has(trackId)) {
        fail(`Node "${node.id}" defines weight for unknown track "${trackId}"`);
      }
    }
  }

  // 7. Loop profiles
  if (!fs.existsSync(profilesDir)) {
    fail(`Missing loop-profiles directory: ${profilesDir}`);
  }
  const profileFiles = fs
    .readdirSync(profilesDir)
    .filter((f) => f.endsWith(".json"))
    .sort();
  if (profileFiles.length < 3) {
    fail(`Expected at least 3 loop profiles, found ${profileFiles.length}`);
  }

  const profileIds = new Set<string>();
  for (const file of profileFiles) {
    const raw = readJsonFile(path.join(profilesDir, file));
    assertNoSalaryFields(raw, file);
    const parsed = LoopProfileSchema.safeParse(raw);
    if (!parsed.success) {
      fail(`Loop profile "${file}" schema error: ${parsed.error.message}`);
    }
    const profile = parsed.data;
    if (profileIds.has(profile.id)) {
      fail(`Duplicate loop profile id "${profile.id}"`);
    }
    profileIds.add(profile.id);

    const roundIds = new Set<string>();
    for (const round of profile.rounds) {
      if (roundIds.has(round.id)) {
        fail(`Loop profile "${profile.id}" has duplicate round id "${round.id}"`);
      }
      roundIds.add(round.id);

      let totalItems = 0;
      for (const section of round.sections) {
        totalItems += section.item_count;
        const [minDiff, maxDiff] = section.difficulty_range;
        if (minDiff > maxDiff) {
          fail(
            `Loop profile "${profile.id}" round "${round.id}" has inverted difficulty_range [${minDiff}, ${maxDiff}]`,
          );
        }
        if (section.subskill_ids) {
          for (const subId of section.subskill_ids) {
            const node = nodeMap.get(subId);
            if (!node) {
              fail(
                `Loop profile "${profile.id}" round "${round.id}" references unknown subskill "${subId}"`,
              );
            }
            if (node.domain !== section.domain) {
              fail(
                `Loop profile "${profile.id}" round "${round.id}" subskill "${subId}" has domain "${node.domain}", expected "${section.domain}"`,
              );
            }
          }
        }
      }
      if (round.pass_rule.min_items_passed > totalItems) {
        fail(
          `Loop profile "${profile.id}" round "${round.id}" requires ${round.pass_rule.min_items_passed} passed items, but only ${totalItems} exist`,
        );
      }
    }

    if (profile.overall_pass_rule.min_rounds_passed > profile.rounds.length) {
      fail(
        `Loop profile "${profile.id}" requires ${profile.overall_pass_rule.min_rounds_passed} passed rounds, but only ${profile.rounds.length} exist`,
      );
    }
    for (const reqRoundId of profile.overall_pass_rule.required_round_ids) {
      if (!roundIds.has(reqRoundId)) {
        fail(
          `Loop profile "${profile.id}" required_round_ids references missing round "${reqRoundId}"`,
        );
      }
    }
  }

  const dsaCount = dag.nodes.filter((n) => n.domain === "dsa").length;
  const sqlCount = dag.nodes.filter((n) => n.domain === "sql").length;
  const csCount = dag.nodes.filter((n) => n.domain === "core_cs").length;
  console.log(
    `OK: ${dag.nodes.length} nodes (${dsaCount} dsa / ${sqlCount} sql / ${csCount} core_cs), ${edgeCount} edges, max_depth=${maxDepth}, ${tracks.size} tracks, ${profileIds.size} loop profiles`,
  );
}

main();
