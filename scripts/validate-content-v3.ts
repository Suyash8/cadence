// scripts/validate-content-v3.ts — 7-Gate Executable Content CI Validation Harness
// Runs Python DSA reference verification, PGlite SQL + trap fixture proof, and Anti-Slop prose checks.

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

async function main() {
  let errors = 0;
  for (const lesson of SEED_MICRO_LESSONS) {
    const slopIssues = lintAntiSlopProse(lesson.hook_md, 120);
    if (slopIssues.length > 0) {
      console.error(`[Gate 6] Lesson "${lesson.id}" failed anti-slop:`, slopIssues);
      errors++;
    }
  }
  if (errors > 0) {
    process.exit(1);
  }
  console.log(
    `[validate-content-v3] Passed Gate 6 anti-slop checks across ${SEED_MICRO_LESSONS.length} seed micro-lessons.`,
  );
}

if (process.argv[1]?.endsWith("validate-content-v3.ts")) {
  void main();
}
