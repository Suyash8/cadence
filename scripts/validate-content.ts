// scripts/validate-content.ts — BUG-16 CI Content Gate
// Asserts: 120 DAG nodes (Tiers 0-5, slotIndex 0..119), 0 cycles, >= 36 micro-lessons (>= 18 Tier-0),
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

// 1. Validate 120 DAG nodes, slotIndex 0..119, tier 0..5, unique IDs
if (dagRaw.nodes.length !== 120) {
  errors.push(`Expected exactly 120 DAG nodes, found ${dagRaw.nodes.length}`);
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
  if (typeof n.slotIndex !== "number" || n.slotIndex < 0 || n.slotIndex > 119) {
    errors.push(`Node ${n.id} missing valid slotIndex (0..119)`);
  } else {
    slotSet.add(n.slotIndex);
  }
}
if (slotSet.size !== 120) {
  errors.push(`Expected 120 unique slotIndex values (0..119), found ${slotSet.size}`);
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

// 2. Validate micro-lessons.json (>= 36 total, >= 18 Tier-0, >= 18 Tier-1)
const tier0Lessons = microRaw.lessons.filter((l) => l.tier === 0);
const tier1Lessons = microRaw.lessons.filter((l) => l.tier === 1);
if (microRaw.lessons.length < 36) {
  errors.push(`Expected >= 36 micro-lessons, found ${microRaw.lessons.length}`);
}
if (tier0Lessons.length < 18) {
  errors.push(`Expected >= 18 Tier-0 micro-lessons, found ${tier0Lessons.length}`);
}
if (tier1Lessons.length < 18) {
  errors.push(`Expected >= 18 Tier-1 micro-lessons, found ${tier1Lessons.length}`);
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

if (errors.length > 0) {
  console.error("Content validation FAILED:");
  for (const err of errors.slice(0, 30)) {
    console.error("  -", err);
  }
  process.exit(1);
}

console.log(
  `Content validation PASSED: ${dagRaw.nodes.length} DAG nodes (0 cycles), ${microRaw.lessons.length} micro-lessons (${tier0Lessons.length} Tier-0, ${tier1Lessons.length} Tier-1), ${dsaRaw.items.length} DSA problems (100% in-app statements & 8-case harnesses).`,
);
