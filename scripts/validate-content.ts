// scripts/validate-content.ts — BUG-16 CI Content Gate
// Asserts: every DAG node (Tiers 0-5, slotIndex 0..n-1), 0 cycles, >= 36 micro-lessons (>= 18 Tier-0),
// 100% non-empty statement_md + starter_code + >= 8 test_cases on dsa-problems.json, 0 orphan subskills.
import fs from "node:fs";
import path from "node:path";

interface DagNode {
  id: string;
  name: string;
  domain: "dsa" | "sql" | "core_cs";
  tier?: number;
  slotIndex?: number;
  prerequisites: string[];
}

interface MicroLesson {
  id: string;
  subskill_id: string;
  tier: number;
  title: string;
  mental_model: string;
  visual_trace: string[];
  common_pitfall: string;
  check_probe: {
    question: string;
    options: string[];
    correct_index: number;
    explanation: string;
  };
}

interface DsaProblem {
  id: string;
  title: string;
  subskills: string[];
  statement_md?: string;
  starter_code?: { python?: string; cpp?: string; java?: string; go?: string };
  test_cases?: Array<{ visibility?: string }>;
}

const root = process.cwd();
const dagRaw = JSON.parse(fs.readFileSync(path.join(root, "content/skill-dag.json"), "utf8")) as {
  nodes: DagNode[];
};
const microRaw = JSON.parse(
  fs.readFileSync(path.join(root, "content/packs/micro-lessons.json"), "utf8"),
) as { lessons: MicroLesson[] };
const dsaRaw = JSON.parse(
  fs.readFileSync(path.join(root, "content/packs/dsa-problems.json"), "utf8"),
) as { items: DsaProblem[] };

const errors: string[] = [];

// 1. Validate the DAG's node count and slotIndex range, tier 0..5, unique IDs.
// The count comes from the graph itself rather than a pinned literal, so adding
// nodes does not require editing this gate; the invariants below still hold.
const dagNodeCount = dagRaw.nodes.length;
if (dagNodeCount < 1) {
  errors.push(`DAG has no nodes`);
}
const nodeIds = new Set<string>();
const slotSet = new Set<number>();
const inDegree = new Map<string, number>();
const adj = new Map<string, string[]>();

for (const n of dagRaw.nodes) {
  if (nodeIds.has(n.id)) errors.push(`Duplicate DAG node id: ${n.id}`);
  nodeIds.add(n.id);
  inDegree.set(n.id, 0);
  adj.set(n.id, []);
  if (typeof n.tier !== "number" || n.tier < 0 || n.tier > 5) {
    errors.push(`Node ${n.id} missing valid tier (0..5)`);
  }
  if (typeof n.slotIndex !== "number" || n.slotIndex < 0 || n.slotIndex > dagNodeCount - 1) {
    errors.push(`Node ${n.id} missing valid slotIndex (0..${dagNodeCount - 1})`);
  } else {
    slotSet.add(n.slotIndex);
  }
}
if (slotSet.size !== dagNodeCount) {
  errors.push(
    `Expected ${dagNodeCount} unique slotIndex values (0..${dagNodeCount - 1}), found ${slotSet.size}`,
  );
}

for (const n of dagRaw.nodes) {
  for (const p of n.prerequisites) {
    if (!nodeIds.has(p)) {
      errors.push(`Node ${n.id} references unknown prerequisite ${p}`);
    } else {
      adj.get(p)!.push(n.id);
      inDegree.set(n.id, (inDegree.get(n.id) ?? 0) + 1);
    }
  }
}

// Kahn cycle check
const queue: string[] = [];
for (const [id, deg] of inDegree.entries()) {
  if (deg === 0) queue.push(id);
}
let visited = 0;
while (queue.length > 0) {
  const cur = queue.shift()!;
  visited++;
  for (const nxt of adj.get(cur) ?? []) {
    const nextDeg = (inDegree.get(nxt) ?? 0) - 1;
    inDegree.set(nxt, nextDeg);
    if (nextDeg === 0) queue.push(nxt);
  }
}
if (visited !== dagRaw.nodes.length) {
  errors.push(`DAG contains a cycle (visited ${visited} of ${dagRaw.nodes.length} nodes)`);
}

// 2. Validate micro-lessons.json (>= 36 total, >= 18 Tier-0, >= 9 DAG-aligned Tier-1)
const tier0Lessons = microRaw.lessons.filter((l) => l.tier === 0);
const tier1Lessons = microRaw.lessons.filter((l) => l.tier === 1);
if (microRaw.lessons.length < 36) {
  errors.push(`Expected >= 36 micro-lessons, found ${microRaw.lessons.length}`);
}
if (tier0Lessons.length < 18) {
  errors.push(`Expected >= 18 Tier-0 micro-lessons, found ${tier0Lessons.length}`);
}
if (tier1Lessons.length < 9) {
  errors.push(
    `Expected >= 9 DAG-aligned Tier-1 micro-lessons (36 total), found ${tier1Lessons.length}`,
  );
}
for (const l of microRaw.lessons) {
  if (!nodeIds.has(l.subskill_id)) {
    errors.push(`Micro-lesson ${l.id} references unknown subskill ${l.subskill_id}`);
  }
  if (!l.mental_model || l.visual_trace.length < 3 || !l.common_pitfall) {
    errors.push(`Micro-lesson ${l.id} missing required pedagogy fields`);
  }
}

// 3. Validate 100% in-app statements, starter_code, and >= 8 test cases on dsa-problems.json
for (const item of dsaRaw.items) {
  for (const s of item.subskills) {
    if (!nodeIds.has(s)) {
      errors.push(`DSA problem ${item.id} references orphan subskill ${s}`);
    }
  }
  if (!item.statement_md || item.statement_md.trim().length < 40) {
    errors.push(`DSA problem ${item.id} missing non-empty statement_md`);
  }
  if (item.statement_md && item.statement_md.includes("Design and implement an optimal solution")) {
    errors.push(`DSA problem ${item.id} contains templated placeholder statement_md`);
  }
  const rawItem = item as unknown as {
    judge_spec?: { entry_fn?: string };
    test_cases?: Array<{ args?: unknown[]; expected?: unknown }>;
  };
  if (!rawItem.judge_spec?.entry_fn) {
    errors.push(`DSA problem ${item.id} missing judge_spec.entry_fn`);
  }
  if ((rawItem.test_cases ?? []).some((tc) => !Array.isArray(tc.args) || tc.expected === "ok")) {
    errors.push(`DSA problem ${item.id} contains stub test_cases without typed args`);
  }
  if (
    !item.starter_code?.python ||
    !item.starter_code?.cpp ||
    !item.starter_code?.java ||
    !item.starter_code?.go
  ) {
    errors.push(`DSA problem ${item.id} missing 4-language starter_code`);
  }
  const cases = item.test_cases ?? [];
  const pubCount = cases.filter((c) => c.visibility === "public").length;
  const hidCount = cases.filter((c) => c.visibility === "hidden").length;
  if (pubCount < 3 || hidCount < 5) {
    errors.push(`DSA problem ${item.id} requires >= 3 public & >= 5 hidden test_cases`);
  }
}

// --- Validate remaining 5 content packs (sql-drills, core-cs-cards, coding-probes, mcq-diagnostic, machine-coding) ---
const readJson = (rel: string) =>
  JSON.parse(fs.readFileSync(path.join(process.cwd(), rel), "utf8"));

const dagTierMap = new Map<string, number>();
for (const n of dagRaw.nodes) if (typeof n.tier === "number") dagTierMap.set(n.id, n.tier);

for (const l of microRaw.lessons) {
  const expectedTier = dagTierMap.get(l.subskill_id);
  if (expectedTier !== undefined && l.tier !== expectedTier) {
    errors.push(
      `micro-lessons.json: ${l.id} tier=${l.tier} does not match DAG tier=${expectedTier} for ${l.subskill_id}`,
    );
  }
  if (
    !l.check_probe ||
    !Array.isArray(l.check_probe.options) ||
    l.check_probe.options.length !== 4
  ) {
    errors.push(`micro-lessons.json: ${l.id} check_probe must have 4 options`);
  }
  if (
    l.check_probe &&
    (typeof l.check_probe.correct_index !== "number" ||
      l.check_probe.correct_index < 0 ||
      l.check_probe.correct_index > 3)
  ) {
    errors.push(`micro-lessons.json: ${l.id} check_probe correct_index out of range`);
  }
}

const sqlDrills = readJson("content/packs/sql-drills.json").drills ?? [];
for (const d of sqlDrills) {
  if (!d.verified_at) errors.push(`sql-drills.json: ${d.id} missing verified_at`);
  if (!d.reference_query || !d.schema_sql)
    errors.push(`sql-drills.json: ${d.id} missing schema/reference_query`);
}

const coreCsCards = readJson("content/packs/core-cs-cards.json").cards ?? [];
for (const c of coreCsCards) {
  if (!c.verified_at) errors.push(`core-cs-cards.json: ${c.id} missing verified_at`);
  if (!c.prompt || !c.answer) errors.push(`core-cs-cards.json: ${c.id} missing prompt/answer`);
}

const codingProbes = readJson("content/packs/coding-probes.json").probes ?? [];
for (const p of codingProbes) {
  if (!p.verified_at) errors.push(`coding-probes.json: ${p.id} missing verified_at`);
  if (!Array.isArray(p.test_cases) || p.test_cases.length < 8) {
    errors.push(`coding-probes.json: ${p.id} requires >=8 test cases`);
  }
}

const mcqRaw = readJson("content/packs/mcq-diagnostic.json");
const mcqDiag = mcqRaw.items ?? mcqRaw.questions ?? [];
for (const q of mcqDiag) {
  if (!q.verified_at) errors.push(`mcq-diagnostic.json: ${q.id} missing verified_at`);
  if (!Array.isArray(q.options) || q.options.length !== 4) {
    errors.push(`mcq-diagnostic.json: ${q.id} must have 4 options`);
  }
  if (!q.rationale || String(q.rationale).trim().length < 10) {
    errors.push(`mcq-diagnostic.json: ${q.id} missing rationale`);
  }
}

// Option order is shuffled per learner; length is the other tell, so cap how often it works.
{
  const items = mcqDiag as Array<{ options: string[]; correct_index: number }>;
  const longest = items.filter((q) =>
    q.options.every(
      (o, i) => i === q.correct_index || o.length < q.options[q.correct_index]!.length,
    ),
  ).length;
  if (longest > items.length * 0.35) {
    errors.push(
      `mcq-diagnostic.json: the correct option is the longest in ${longest}/${items.length} questions (limit 35%)`,
    );
  }
}

const machineCoding = readJson("content/packs/machine-coding.json").specs ?? [];
for (const m of machineCoding) {
  if (!m.verified_at) errors.push(`machine-coding.json: ${m.id} missing verified_at`);
}

// 3b. No item ID may be reused anywhere, and no problem may appear twice for the same sub-skill.
// Three authoring waves produced nine duplicate problems and one reused ID; nothing caught either.
{
  const ids = [
    ...dsaRaw.items.map((p) => p.id),
    ...(sqlDrills as Array<{ id: string }>).map((d) => d.id),
    ...(coreCsCards as Array<{ id: string }>).map((c) => c.id),
    ...(mcqDiag as Array<{ id: string }>).map((m) => m.id),
    ...(codingProbes as Array<{ id: string }>).map((p) => p.id),
    ...(machineCoding as Array<{ id: string }>).map((m) => m.id),
  ];
  const seenIds = new Set<string>();
  for (const id of ids) {
    if (seenIds.has(id)) errors.push(`duplicate content ID "${id}"`);
    seenIds.add(id);
  }
  const seenProblems = new Map<string, string>();
  for (const item of dsaRaw.items as Array<{ id: string; slug?: string; subskills?: string[] }>) {
    if (!item.slug) continue;
    const key = `${item.slug}::${[...(item.subskills ?? [])].sort().join(",")}`;
    const prior = seenProblems.get(key);
    if (prior)
      errors.push(
        `problem "${item.slug}" listed twice for the same sub-skills: ${prior} and ${item.id}`,
      );
    seenProblems.set(key, item.id);
  }
}

// 4. Every DAG node must have at least one DSA item, SQL drill, Core CS card, or coding probe
const coveredNodeIds = new Set<string>();
for (const p of dsaRaw.items) {
  for (const s of p.subskills) coveredNodeIds.add(s);
}
for (const d of sqlDrills as Array<{ subskills?: string[] }>) {
  for (const s of d.subskills ?? []) coveredNodeIds.add(s);
}
for (const c of coreCsCards as Array<{ subskill_id?: string }>) {
  if (c.subskill_id) coveredNodeIds.add(c.subskill_id);
}
for (const pr of codingProbes as Array<{ subskills?: string[] }>) {
  for (const s of pr.subskills ?? []) coveredNodeIds.add(s);
}
for (const n of dagRaw.nodes) {
  if (!coveredNodeIds.has(n.id)) {
    errors.push(
      `DAG node "${n.id}" (tier ${n.tier}, ${n.domain}) has no DSA item, SQL drill, Core CS card, or coding probe`,
    );
  }
}

if (errors.length > 0) {
  console.error("Content validation FAILED:");
  for (const err of errors.slice(0, 30)) {
    console.error("  -", err);
  }
  process.exit(1);
}

console.log(
  `All 8 content packs validated: ${sqlDrills.length} SQL drills, ${coreCsCards.length} Core CS cards, ${codingProbes.length} coding probes, ${mcqDiag.length} MCQs, ${machineCoding.length} machine-coding specs.`,
);
console.log(
  `Content validation PASSED: ${dagRaw.nodes.length} DAG nodes (0 cycles), ${microRaw.lessons.length} micro-lessons (${tier0Lessons.length} Tier-0, ${tier1Lessons.length} Tier-1), ${dsaRaw.items.length} DSA problems (100% in-app statements & 8-case harnesses).`,
);
