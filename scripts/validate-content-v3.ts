// scripts/validate-content-v3.ts — 7-Gate Executable Content CI Validation Harness
// Runs Python DSA reference verification (Gate 4), PGlite SQL + trap fixture proof (Gate 5), and Anti-Slop prose checks (Gate 6).

import { spawnSync } from "node:child_process";
import { PGlite } from "@electric-sql/pglite";
import {
  lintAntiSlopProse,
  type DsaProblemV3,
  type SqlDrillV3,
} from "../src/lib/schemas/content-v3";
import { SEED_MICRO_LESSONS } from "../src/lib/content/microLessonsSeed";

export function verifyDsaProblemExecution(problem: DsaProblemV3): void {
  if (!problem.reference_solutions?.python) {
    throw new Error(`DSA "${problem.id}" missing Python reference_solutions.python`);
  }
  const runnerScript = `
import json, sys
ns = {}
exec(${JSON.stringify(problem.reference_solutions.python)}, ns)
fn = [v for k, v in ns.items() if callable(v) and not k.startswith("_")][-1]
cases = json.loads(sys.stdin.read())
for tc in cases:
    inp = json.loads(tc["input_json"])
    exp = json.loads(tc["expected_json"])
    got = fn(**inp) if isinstance(inp, dict) else fn(inp)
    assert got == exp, f"{tc['id']}: expected {exp!r}, got {got!r}"
`;
  const res = spawnSync("python3", ["-c", runnerScript], {
    input: JSON.stringify(problem.test_cases),
    timeout: 5000,
    encoding: "utf8",
  });
  if (res.status !== 0) {
    throw new Error(`DSA "${problem.id}" failed reference execution:\n${res.stderr}`);
  }
}

export async function verifySqlDrillAndTraps(
  pglite: PGlite,
  drill: SqlDrillV3,
  idx: number,
): Promise<void> {
  const schema = `v3_drill_${idx}`;
  await pglite.exec(
    `DROP SCHEMA IF EXISTS "${schema}" CASCADE; CREATE SCHEMA "${schema}"; SET search_path TO "${schema}"; ${drill.schema_sql}; ${drill.seed_sql};`,
  );
  const ref = await pglite.query(drill.reference_query);
  if (ref.rows.length !== drill.expected_rows.length) {
    throw new Error(
      `SQL "${drill.id}" expected ${drill.expected_rows.length} rows, got ${ref.rows.length}`,
    );
  }
  for (const trap of drill.trap_detectors) {
    if (!trap.buggy_sql_fixture) continue;
    const rx = new RegExp(trap.pattern_regex, "i");
    if (!rx.test(trap.buggy_sql_fixture)) {
      throw new Error(
        `SQL "${drill.id}" trap "${trap.id}" regex did NOT match its own buggy fixture.`,
      );
    }
    const buggy = await pglite.query(trap.buggy_sql_fixture);
    if (JSON.stringify(buggy.rows) === JSON.stringify(ref.rows)) {
      throw new Error(`SQL "${drill.id}" trap "${trap.id}" buggy fixture unexpectedly passed.`);
    }
  }
}

const CANONICAL_DSA_CANARY: DsaProblemV3 = {
  id: "dsa-canary-two-sum",
  skill_id: "fnd_hash_map_basics",
  tier: 0,
  archetype: "complement_lookup",
  difficulty_elo: 950,
  par_minutes: 10,
  title: "Two Sum Complement Indices",
  statement_md: "Return indices of two distinct numbers in nums summing to target.",
  constraints: ["2 <= len(nums) <= 10^4"],
  reference_solutions: {
    python: `def two_sum(nums, target):
    seen = {}
    for i, x in enumerate(nums):
        if target - x in seen:
            return [seen[target - x], i]
        seen[x] = i
    return []`,
  },
  test_cases: [
    {
      id: "tc1",
      input_json: '{"nums":[2,7,11,15],"target":9}',
      expected_json: "[0,1]",
      is_sample: true,
    },
    {
      id: "tc2",
      input_json: '{"nums":[3,2,4],"target":6}',
      expected_json: "[1,2]",
      is_sample: true,
    },
    {
      id: "tc3",
      input_json: '{"nums":[3,3],"target":6}',
      expected_json: "[0,1]",
      is_sample: false,
    },
  ],
};

const CANONICAL_SQL_CANARY: SqlDrillV3 = {
  id: "sql-canary-dense-rank",
  skill_id: "sql_window_ranking",
  tier: 2,
  archetype: "window_ranking",
  difficulty_elo: 1420,
  par_minutes: 10,
  title: "Department Top Unique Salaries",
  prompt_md: "Rank unique salaries per department without skipping ranks on ties.",
  schema_sql: "CREATE TABLE emp (name TEXT, salary INT);",
  seed_sql: "INSERT INTO emp VALUES ('Ava',100),('Ben',100),('Cal',90);",
  reference_query:
    "SELECT name, DENSE_RANK() OVER (ORDER BY salary DESC)::INT AS rnk FROM emp ORDER BY rnk, name;",
  expected_columns: ["name", "rnk"],
  expected_rows: [
    { name: "Ava", rnk: 1 },
    { name: "Ben", rnk: 1 },
    { name: "Cal", rnk: 2 },
  ],
  order_sensitive: true,
  trap_detectors: [
    {
      id: "trap-rank",
      pattern_regex: "\\bRANK\\s*\\(",
      diagnosis: "RANK() skips rank 2 on ties; swap in DENSE_RANK().",
      buggy_sql_fixture:
        "SELECT name, RANK() OVER (ORDER BY salary DESC)::INT AS rnk FROM emp ORDER BY rnk, name;",
    },
  ],
};

async function main() {
  // Gate 4: Executable Python DSA Runner
  verifyDsaProblemExecution(CANONICAL_DSA_CANARY);

  // Gate 5: Live PGlite SQL + Trap Fixture Proof
  const db = new PGlite();
  try {
    await verifySqlDrillAndTraps(db, CANONICAL_SQL_CANARY, 0);
  } finally {
    await db.close();
  }

  // Gate 6: Anti-Slop Prose Linter
  for (const lesson of SEED_MICRO_LESSONS) {
    const slopIssues = lintAntiSlopProse(lesson.hook_md, 120);
    if (slopIssues.length > 0) {
      throw new Error(`Lesson "${lesson.id}" failed Gate 6 anti-slop: ${slopIssues.join("; ")}`);
    }
  }

  console.log(
    `[validate-content-v3] Passed Gate 4 (Python DSA), Gate 5 (PGlite SQL + Trap Proof), and Gate 6 (Anti-Slop across ${SEED_MICRO_LESSONS.length} lessons).`,
  );
}

if (process.argv[1]?.endsWith("validate-content-v3.ts")) {
  void main();
}
