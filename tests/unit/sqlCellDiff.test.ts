// tests/unit/sqlCellDiff.test.ts — Deterministic PostgreSQL Cell-Level Diff & Trap Detector
import { describe, expect, it } from "vitest";
import { diffSqlResult } from "@/lib/ux/sqlCellDiff";

const TRAPS = [
  {
    pattern_regex: "\\bRANK\\s*\\(",
    diagnosis: "RANK() skips rank 2 after a tie. Swap in DENSE_RANK().",
  },
];

describe("Deterministic SQL Cell-Level Diff Engine", () => {
  it("detects RANK() tie mismatch and produces exact cell coordinates + human diagnosis", () => {
    const res = diffSqlResult(
      ["dept", "emp", "rnk"],
      [
        { dept: "Eng", emp: "Ava", rnk: 1 },
        { dept: "Eng", emp: "Ben", rnk: 1 },
        { dept: "Eng", emp: "Cal", rnk: 3 },
      ],
      ["dept", "emp", "rnk"],
      [
        { dept: "Eng", emp: "Ava", rnk: 1 },
        { dept: "Eng", emp: "Ben", rnk: 1 },
        { dept: "Eng", emp: "Cal", rnk: 2 },
      ],
      "SELECT dept, emp, RANK() OVER (PARTITION BY dept ORDER BY salary DESC) AS rnk FROM employees",
      TRAPS,
      true,
    );
    expect(res.passed).toBe(false);
    expect(res.mismatchCount).toBe(1);
    expect(res.cells[2]?.[2]).toMatchObject({ actual: "3", expected: "2", matched: false });
    expect(res.diagnosis).toContain("DENSE_RANK()");
  });

  it("names both column orders when only the SELECT-list order differs", () => {
    const rows = [
      { id: 2, discount: null },
      { id: 3, discount: 10 },
      { id: 5, discount: 0 },
    ];
    const swapped = rows.map((r) => ({ discount: r.discount, id: r.id }));
    const res = diffSqlResult(
      ["id", "discount"],
      swapped,
      ["discount", "id"],
      rows,
      "SELECT id, discount FROM products WHERE discount IS DISTINCT FROM 5 ORDER BY id;",
      [],
      true,
    );
    expect(res.passed).toBe(false);
    expect(res.diagnosis).toContain("Column order:");
    expect(res.diagnosis).toContain("[id, discount]");
    expect(res.diagnosis).toContain("[discount, id]");
    expect(res.diagnosis).toContain("reorder the SELECT list");
  });

  it("still reports a plain column mismatch when the values differ too", () => {
    const res = diffSqlResult(
      ["id"],
      [{ id: 2 }],
      ["discount", "id"],
      [{ discount: null, id: 2 }],
      "SELECT id FROM products",
      [],
      true,
    );
    expect(res.diagnosis).toContain("Column mismatch:");
    expect(res.diagnosis).not.toContain("Column order:");
  });

  it("distinguishes SQL NULL from empty string cleanly", () => {
    const res = diffSqlResult(
      ["v"],
      [{ v: null }],
      ["v"],
      [{ v: "" }],
      "SELECT NULL AS v",
      [],
      true,
    );
    expect(res.passed).toBe(false);
    expect(res.cells[0]?.[0]?.actual).toBeNull();
    expect(res.cells[0]?.[0]?.expected).toBe("");
  });
});
