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

  it("distinguishes SQL NULL from empty string cleanly", () => {
    const res = diffSqlResult(["v"], [{ v: null }], ["v"], [{ v: "" }], "SELECT NULL AS v", [], true);
    expect(res.passed).toBe(false);
    expect(res.cells[0]?.[0]?.actual).toBeNull();
    expect(res.cells[0]?.[0]?.expected).toBe("");
  });
});
