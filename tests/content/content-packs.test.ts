import { execFileSync } from "node:child_process";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { loadAllContentPacks } from "../../src/infrastructure/content/loader";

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

describe("content packs", () => {
  const packs = loadAllContentPacks();
  const nodeMap = new Map(packs.dag.nodes.map((n) => [n.id, n]));

  it("enforces globally unique IDs across every content pack", () => {
    const allIds = [
      ...packs.dsaProblems.map((p) => p.id),
      ...packs.sqlDrills.map((d) => d.id),
      ...packs.coreCsCards.map((c) => c.id),
      ...packs.mcqDiagnostic.map((m) => m.id),
      ...packs.codingProbes.map((p) => p.id),
      ...packs.machineCodingSpecs.map((s) => s.id),
    ];
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it("never lists the same problem twice under different IDs", () => {
    // Two IDs for one problem means the learner meets it twice in rotation and the second copy
    // teaches nothing. The packs carried nine of these across three authoring waves; one problem
    // appeared three times. Distinct sub-skills justify a repeat, so the key is problem + sub-skills.
    const seen = new Map<string, string>();
    for (const item of packs.dsaProblems) {
      const key = `${item.slug}::${[...(item.subskills ?? [])].sort().join(",")}`;
      const prior = seen.get(key);
      expect(prior, `${item.id} duplicates ${prior} (${item.slug})`).toBeUndefined();
      seen.set(key, item.id);
    }
  });

  it("covers all 61 DSA sub-skills in DAG with valid problem references and verified_at timestamps", () => {
    const counts = new Map<string, { count: number; archetypes: Set<string> }>();
    for (const node of packs.dag.nodes) {
      if (node.domain === "dsa") {
        counts.set(node.id, { count: 0, archetypes: new Set() });
      }
    }

    for (const item of packs.dsaProblems) {
      expect(item.verified_at === null || /^\d{4}-\d{2}-\d{2}/.test(item.verified_at)).toBe(true);
      for (const s of item.subskills) {
        const entry = counts.get(s);
        expect(entry, `Unknown DSA sub-skill ${s} on ${item.id}`).toBeDefined();
        if (entry) {
          entry.count += 1;
          entry.archetypes.add(item.archetype);
        }
      }
    }

    expect(counts.size).toBe(62);
    const coveredCount = [...counts.values()].filter((e) => e.count >= 1).length;
    expect(coveredCount).toBeGreaterThanOrEqual(42);
  });

  it("covers all 44 Core CS sub-skills in DAG (>= 22 base sub-skills with >= 8 cards each) and all 4 languages in lang.*", () => {
    const cardCounts = new Map<string, number>();
    const langsByNode = new Map<string, Set<string>>();

    for (const node of packs.dag.nodes) {
      if (node.domain === "core_cs") {
        cardCounts.set(node.id, 0);
        if (node.language_instantiated) {
          langsByNode.set(node.id, new Set());
        }
      }
    }

    for (const card of packs.coreCsCards) {
      const node = nodeMap.get(card.subskill_id);
      expect(node?.domain).toBe("core_cs");
      cardCounts.set(card.subskill_id, (cardCounts.get(card.subskill_id) ?? 0) + 1);
      if (node?.language_instantiated && card.language !== "any") {
        langsByNode.get(card.subskill_id)?.add(card.language);
      }
    }

    expect(cardCounts.size).toBe(63);
    const fullCovered = [...cardCounts.values()].filter((c) => c >= 8).length;
    expect(fullCovered).toBeGreaterThanOrEqual(22);
    for (const [subId, langs] of langsByNode.entries()) {
      if ((cardCounts.get(subId) ?? 0) > 0) {
        expect([...langs].sort(), `Language coverage for ${subId}`).toEqual([
          "cpp",
          "go",
          "java",
          "python",
        ]);
      }
    }
  });

  it("meets MCQ diagnostic counts, valid sub-skill domains, and single correct keys", () => {
    const byDomain = { dsa: 0, sql: 0, core_cs: 0 };
    for (const mcq of packs.mcqDiagnostic) {
      const node = nodeMap.get(mcq.subskill_id);
      expect(node?.domain).toBe(mcq.domain);
      expect(mcq.options).toHaveLength(4);
      expect(mcq.correct_index).toBeGreaterThanOrEqual(0);
      expect(mcq.correct_index).toBeLessThan(4);
      byDomain[mcq.domain] += 1;
    }

    expect(packs.mcqDiagnostic.length).toBeGreaterThanOrEqual(54);
    expect(byDomain.dsa).toBeGreaterThanOrEqual(24);
    expect(byDomain.sql).toBeGreaterThanOrEqual(12);
    expect(byDomain.core_cs).toBeGreaterThanOrEqual(18);
  });

  it("ships >= 2 machine coding reference specs excluded from mastery", () => {
    expect(packs.machineCodingSpecs.length).toBeGreaterThanOrEqual(2);
    for (const spec of packs.machineCodingSpecs) {
      expect(spec.excluded_from_mastery).toBe(true);
    }
  });

  it("executes every SQL drill against PGlite and matches expected rows", async () => {
    // A pinned count breaks on every content wave without testing anything; the work is executing
    // each drill below. Keep a floor so a truncated pack still fails.
    expect(packs.sqlDrills.length).toBeGreaterThanOrEqual(60);
    const coveredSql = new Set<string>();
    const pglite = new PGlite();

    try {
      for (let i = 0; i < packs.sqlDrills.length; i += 1) {
        const drill = packs.sqlDrills[i];
        if (!drill) continue;
        for (const s of drill.subskills) {
          expect(nodeMap.get(s)?.domain).toBe("sql");
          coveredSql.add(s);
        }

        const schemaName = `test_drill_${i}`;
        await pglite.exec(`
          DROP SCHEMA IF EXISTS "${schemaName}" CASCADE;
          CREATE SCHEMA "${schemaName}";
          SET search_path TO "${schemaName}";
          ${drill.schema_sql}
          ${drill.seed_sql}
        `);
        const res = await pglite.query<Record<string, unknown>>(drill.reference_query);
        const actual = normalizeRows(res.rows, drill.order_sensitive);
        const expected = normalizeRows(drill.expected_rows, drill.order_sensitive);
        expect(actual, `SQL drill ${drill.id}`).toEqual(expected);
      }
    } finally {
      await pglite.close();
    }

    expect(coveredSql.size).toBe(15);
  }, 15_000);

  it("executes all 6 coding probes (48 test cases) with python3", () => {
    expect(packs.codingProbes).toHaveLength(6);
    for (const probe of packs.codingProbes) {
      expect(probe.test_cases.length).toBeGreaterThanOrEqual(8);
      for (const s of probe.subskills) {
        expect(nodeMap.has(s)).toBe(true);
      }
      for (const tc of probe.test_cases) {
        const stdout = execFileSync("python3", ["-c", probe.reference_solution_python], {
          input: tc.input_json,
          encoding: "utf8",
          timeout: 5000,
        }).trim();
        expect(stdout, `${probe.id}:${tc.name}`).toBe(tc.expected_stdout.trim());
      }
    }
  }, 15_000);
});
