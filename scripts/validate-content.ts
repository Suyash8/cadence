import { PGlite } from "@electric-sql/pglite";
import { execFileSync } from "node:child_process";
import { loadAllContentPacks } from "../src/infrastructure/content/loader";

function fail(message: string): never {
  console.error(`CONTENT VALIDATION FAILED: ${message}`);
  process.exit(1);
}

function normalizeRowValue(val: unknown): unknown {
  if (typeof val === "bigint") return Number(val);
  if (val instanceof Date) return val.toISOString();
  if (Array.isArray(val)) return val.map(normalizeRowValue);
  if (val !== null && typeof val === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(val).sort()) {
      out[k] = normalizeRowValue((val as Record<string, unknown>)[k]);
    }
    return out;
  }
  return val;
}

function normalizeRows(rows: Record<string, unknown>[], orderSensitive: boolean): string[] {
  const mapped = rows.map((row) => JSON.stringify(normalizeRowValue(row)));
  if (!orderSensitive) {
    mapped.sort();
  }
  return mapped;
}

async function main(): Promise<void> {
  // 1. Reuse DAG validator
  execFileSync("npx", ["tsx", "scripts/validate-dag.ts"], { stdio: "inherit" });

  // 2. Load & schema-validate all 6 packs
  const packs = loadAllContentPacks();
  const nodeMap = new Map(packs.dag.nodes.map((n) => [n.id, n]));

  // 3. Unique ID check across all content packs
  const seenIds = new Set<string>();
  const registerId = (id: string, kind: string) => {
    if (seenIds.has(id)) {
      fail(`Duplicate content id "${id}" in ${kind}`);
    }
    seenIds.add(id);
  };

  // 4. Validate DSA problems
  const dsaBySkill = new Map<string, { count: number; archetypes: Set<string> }>();
  for (const node of packs.dag.nodes) {
    if (node.domain === "dsa") {
      dsaBySkill.set(node.id, { count: 0, archetypes: new Set() });
    }
  }
  for (const item of packs.dsaProblems) {
    registerId(item.id, "dsa-problems");
    for (const s of item.subskills) {
      const node = nodeMap.get(s);
      if (!node || node.domain !== "dsa") {
        fail(`DSA item "${item.id}" references non-DSA/missing subskill "${s}"`);
      }
      const stats = dsaBySkill.get(s);
      if (stats) {
        stats.count += 1;
        stats.archetypes.add(item.archetype);
      }
    }
  }
  const dsaUnder4: string[] = [];
  for (const [subId, stats] of dsaBySkill.entries()) {
    if (stats.count < 3) {
      fail(`DSA subskill "${subId}" has only ${stats.count} items (minimum 3 required).`);
    }
    if (stats.archetypes.size < 2) {
      fail(
        `DSA subskill "${subId}" covers only ${stats.archetypes.size} archetype (minimum 2 required).`,
      );
    }
    if (stats.count < 4) {
      dsaUnder4.push(`${subId} (${stats.count})`);
    }
  }

  // 5. Validate 36 SQL drills via real PGlite execution
  if (packs.sqlDrills.length !== 36) {
    fail(`Expected exactly 36 SQL drills, got ${packs.sqlDrills.length}`);
  }
  const sqlSkillCounts = new Map<string, number>();
  for (const node of packs.dag.nodes) {
    if (node.domain === "sql") sqlSkillCounts.set(node.id, 0);
  }

  const pglite = new PGlite();
  try {
    for (let idx = 0; idx < packs.sqlDrills.length; idx += 1) {
      const drill = packs.sqlDrills[idx];
      if (!drill) continue;
      registerId(drill.id, "sql-drills");
      for (const s of drill.subskills) {
        const node = nodeMap.get(s);
        if (!node || node.domain !== "sql") {
          fail(`SQL drill "${drill.id}" references invalid subskill "${s}"`);
        }
        sqlSkillCounts.set(s, (sqlSkillCounts.get(s) ?? 0) + 1);
      }

      const schemaName = `drill_${idx}`;
      await pglite.exec(`
        RESET ALL;
        DROP SCHEMA IF EXISTS "${schemaName}" CASCADE;
        CREATE SCHEMA "${schemaName}";
        SET search_path TO "${schemaName}";
        ${drill.schema_sql}
        ${drill.seed_sql}
      `);
      const res = await pglite.query<Record<string, unknown>>(drill.reference_query);
      const actual = normalizeRows(res.rows, drill.order_sensitive);
      const expected = normalizeRows(drill.expected_rows, drill.order_sensitive);
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        fail(
          `SQL drill "${drill.id}" row mismatch.\nExpected: ${JSON.stringify(expected)}\nActual:   ${JSON.stringify(actual)}`,
        );
      }
    }
  } finally {
    await pglite.close();
  }

  for (const [subId, count] of sqlSkillCounts.entries()) {
    if (count < 1) {
      fail(`SQL subskill "${subId}" has 0 drills.`);
    }
  }

  // 6. Validate Core CS cards (>= 8 per Core CS subskill, all 4 languages in lang.*)
  const coreBySkill = new Map<string, number>();
  const langCoverage = new Map<string, Set<string>>();
  for (const node of packs.dag.nodes) {
    if (node.domain === "core_cs") {
      coreBySkill.set(node.id, 0);
      if (node.language_instantiated) {
        langCoverage.set(node.id, new Set());
      }
    }
  }
  for (const card of packs.coreCsCards) {
    registerId(card.id, "core-cs-cards");
    const node = nodeMap.get(card.subskill_id);
    if (!node || node.domain !== "core_cs") {
      fail(`Core CS card "${card.id}" references invalid subskill "${card.subskill_id}"`);
    }
    coreBySkill.set(card.subskill_id, (coreBySkill.get(card.subskill_id) ?? 0) + 1);
    if (node.language_instantiated && card.language !== "any") {
      langCoverage.get(card.subskill_id)?.add(card.language);
    }
  }
  for (const [subId, count] of coreBySkill.entries()) {
    if (count < 8) {
      fail(`Core CS subskill "${subId}" has ${count} cards (minimum 8 required).`);
    }
  }
  for (const [subId, langs] of langCoverage.entries()) {
    for (const reqLang of ["python", "cpp", "java", "go"]) {
      if (!langs.has(reqLang)) {
        fail(`Language-instantiated subskill "${subId}" missing card for "${reqLang}".`);
      }
    }
  }

  // 7. Validate MCQ diagnostic bank (>= 54: DSA >= 24, SQL >= 12, Core CS >= 18)
  const mcqCounts = { dsa: 0, sql: 0, core_cs: 0 };
  const answerKeyDist: [number, number, number, number] = [0, 0, 0, 0];
  for (const mcq of packs.mcqDiagnostic) {
    registerId(mcq.id, "mcq-diagnostic");
    const node = nodeMap.get(mcq.subskill_id);
    if (!node || node.domain !== mcq.domain) {
      fail(`MCQ "${mcq.id}" subskill "${mcq.subskill_id}" does not match domain "${mcq.domain}"`);
    }
    mcqCounts[mcq.domain] += 1;
    answerKeyDist[mcq.correct_index] += 1;
  }
  if (
    packs.mcqDiagnostic.length < 54 ||
    mcqCounts.dsa < 24 ||
    mcqCounts.sql < 12 ||
    mcqCounts.core_cs < 18
  ) {
    fail(
      `MCQ targets unmet: total=${packs.mcqDiagnostic.length}, dsa=${mcqCounts.dsa}, sql=${mcqCounts.sql}, core_cs=${mcqCounts.core_cs}`,
    );
  }
  for (let optIdx = 0; optIdx < 4; optIdx += 1) {
    if ((answerKeyDist[optIdx] ?? 0) < 10) {
      fail(
        `MCQ answer key distribution unbalanced: index ${optIdx} appears ${answerKeyDist[optIdx]} times (min 10 required; dist=${JSON.stringify(answerKeyDist)}).`,
      );
    }
  }

  // 8. Validate 6 coding probes via real Python3 execution
  if (packs.codingProbes.length !== 6) {
    fail(`Expected 6 coding probes, got ${packs.codingProbes.length}`);
  }
  for (const probe of packs.codingProbes) {
    registerId(probe.id, "coding-probes");
    for (const s of probe.subskills) {
      if (!nodeMap.has(s)) {
        fail(`Coding probe "${probe.id}" references unknown subskill "${s}"`);
      }
    }
    for (const tc of probe.test_cases) {
      const stdout = execFileSync("python3", ["-c", probe.reference_solution_python], {
        input: tc.input_json,
        encoding: "utf8",
        timeout: 5000,
      }).trim();
      if (stdout !== tc.expected_stdout.trim()) {
        fail(
          `Coding probe "${probe.id}" test "${tc.name}" stdout mismatch.\nExpected: ${tc.expected_stdout.trim()}\nActual:   ${stdout}`,
        );
      }
    }
  }

  // 9. Validate Machine Coding specs
  if (packs.machineCodingSpecs.length < 2) {
    fail(`Expected >= 2 machine coding specs, got ${packs.machineCodingSpecs.length}`);
  }
  for (const spec of packs.machineCodingSpecs) {
    registerId(spec.id, "machine-coding");
    if (spec.excluded_from_mastery !== true) {
      fail(`Machine coding spec "${spec.id}" must set excluded_from_mastery: true`);
    }
  }

  console.log(
    `OK: dsa=${packs.dsaProblems.length} (under4=${dsaUnder4.length}), sql_drills=${packs.sqlDrills.length} (PGlite verified), core_cs_cards=${packs.coreCsCards.length}, mcq=${packs.mcqDiagnostic.length} (dsa=${mcqCounts.dsa}/sql=${mcqCounts.sql}/cs=${mcqCounts.core_cs}), probes=${packs.codingProbes.length} (Python3 verified), machine_coding=${packs.machineCodingSpecs.length}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
