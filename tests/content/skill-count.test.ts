// tests/content/skill-count.test.ts
// The skill count is a single constant (src/lib/copy/skill-count.ts) because it
// appears in pricing copy, onboarding copy and the Elite entitlement text. These
// tests keep it tied to the graph and keep it from being written as a literal
// again: a stale count on the pricing page is a promise the product breaks.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  SKILL_COUNT,
  SKILL_COUNT_BY_DOMAIN,
  SQL_DRILL_COUNT,
} from "../../src/lib/copy/skill-count";

const root = process.cwd();
const dag = JSON.parse(fs.readFileSync(path.join(root, "content/skill-dag.json"), "utf8")) as {
  nodes: Array<{ tier: number }>;
};

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".next") continue;
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe("skill count", () => {
  it("equals the DAG node count", () => {
    expect(SKILL_COUNT).toBe(dag.nodes.length);
  });

  it("pins the per-domain counts to the graph", () => {
    const byDomain = { dsa: 0, sql: 0, coreCs: 0 };
    for (const node of dag.nodes) {
      const d = (node as { domain?: string }).domain;
      if (d === "dsa") byDomain.dsa += 1;
      else if (d === "sql") byDomain.sql += 1;
      else if (d === "core_cs") byDomain.coreCs += 1;
    }
    expect(SKILL_COUNT_BY_DOMAIN).toEqual(byDomain);
    expect(byDomain.dsa + byDomain.sql + byDomain.coreCs).toBe(SKILL_COUNT);
  });

  it("pins the SQL drill count to the pack", () => {
    const drills = JSON.parse(
      fs.readFileSync(path.join(root, "content/packs/sql-drills.json"), "utf8"),
    ) as { drills: unknown[] };
    expect(SQL_DRILL_COUNT).toBe(drills.drills.length);
  });

  it("is not written as a literal anywhere in src", () => {
    // Tier-scoped counts are legitimately their own numbers; the next test pins
    // them to the graph so they cannot drift either.
    const tier0 = dag.nodes.filter((n) => n.tier === 0).length;
    const tiers0to4 = dag.nodes.filter((n) => n.tier <= 4).length;
    const allowed = new Set<string>([String(SKILL_COUNT), String(tier0), String(tiers0to4)]);

    const offenders: string[] = [];
    for (const file of walk(path.join(root, "src"))) {
      if (file.endsWith(path.join("lib", "copy", "skill-count.ts"))) continue;
      const lines = fs.readFileSync(file, "utf8").split("\n");
      lines.forEach((line, i) => {
        const code = line.trim();
        if (code.startsWith("//") || code.startsWith("*") || code.startsWith("/*")) return;
        for (const match of line.matchAll(/(\d+)[ -]skills?\b/g)) {
          if (!allowed.has(match[1] ?? "")) {
            offenders.push(`${path.relative(root, file)}:${i + 1}: ${code.slice(0, 120)}`);
          }
        }
      });
    }
    expect(offenders).toEqual([]);
  });

  it("keeps the tier-scoped copy in step with the graph", () => {
    const entitlements = fs.readFileSync(
      path.join(root, "src/domain/engine/entitlements.ts"),
      "utf8",
    );
    const tier0 = dag.nodes.filter((n) => n.tier === 0).length;
    const tiers0to4 = dag.nodes.filter((n) => n.tier <= 4).length;
    expect(entitlements).toContain(`Tier 0: ${tier0} skills`);
    expect(entitlements).toContain(`Tiers 0 to 4: ${tiers0to4} skills`);
  });
});
