// tests/unit/copy-counts.test.ts — Verifies numerals in dictionary copy match catalog sources
import { describe, expect, it } from "vitest";
import skillDag from "../../content/skill-dag.json";
import sqlDrillsPack from "../../content/packs/sql-drills.json";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";

describe("Copy numeral consistency against catalog sources", () => {
  it("hero.kicker matches skill count, domain count, and SQL drill count", () => {
    const nodeCount = skillDag.nodes.length;
    const domainCount = new Set(skillDag.nodes.map((n) => n.domain)).size;
    const sqlCount = sqlDrillsPack.drills.length;

    const kicker = WORKSPACE_COPY["hero.kicker"];
    const numbers = (kicker.match(/\d+/g) ?? []).map(Number);

    expect(numbers).toEqual([nodeCount, domainCount, sqlCount]);
  });

  it("proof.stat2 does not hardcode a stale SQL drill count", () => {
    const stat2 = WORKSPACE_COPY["proof.stat2"];
    const numbers = (stat2.match(/\d+/g) ?? []).map(Number);
    for (const n of numbers) {
      expect(n).toBe(sqlDrillsPack.drills.length);
    }
  });
});
