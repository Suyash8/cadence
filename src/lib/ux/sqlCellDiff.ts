// src/lib/ux/sqlCellDiff.ts — Upgrade 3: Deterministic PostgreSQL Cell-Level Diff Engine

export interface CellDiff {
  rowIndex: number;
  colName: string;
  actual: string | null;
  expected: string | null;
  matched: boolean;
}

export interface SqlTrapDetector {
  id?: string;
  pattern_regex: string;
  diagnosis: string;
}

export interface SqlDiffResult {
  passed: boolean;
  mismatchCount: number;
  rowCountActual: number;
  rowCountExpected: number;
  columnMismatch: string | null;
  diagnosis: string;
  cells: CellDiff[][];
}

export const DEFAULT_SQL_TRAPS: SqlTrapDetector[] = [
  {
    id: "trap-rank-vs-dense",
    pattern_regex: "\\bRANK\\s*\\(",
    diagnosis: "RANK() skips rank 2 after a tie (1, 1, 3). Swap in DENSE_RANK().",
  },
  {
    id: "trap-row-number-ties",
    pattern_regex: "\\bROW_NUMBER\\s*\\(",
    diagnosis: "ROW_NUMBER() breaks ties arbitrarily. Use DENSE_RANK() when ties share a tier.",
  },
  {
    id: "trap-not-in-null",
    pattern_regex: "\\bNOT\\s+IN\\s*\\(",
    diagnosis: "NOT IN returns empty when the subquery emits NULL. Prefer NOT EXISTS or LEFT JOIN.",
  },
  {
    id: "trap-where-on-left-join",
    pattern_regex: "\\bLEFT\\s+(?:OUTER\\s+)?JOIN\\b[\\s\\S]*\\bWHERE\\b",
    diagnosis: "Filtering a LEFT JOIN right-table column in WHERE turns it into an INNER JOIN.",
  },
];

function normVal(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : v.toFixed(2);
  if (typeof v === "boolean") return v ? "true" : "false";
  if (v instanceof Date) return v.toISOString();
  return String(v).trim();
}

export function diffSqlResult(
  actualCols: string[],
  actualRows: Record<string, unknown>[],
  expectedCols: string[],
  expectedRows: Record<string, unknown>[],
  userSql: string,
  trapDetectors: SqlTrapDetector[],
  orderSensitive: boolean,
): SqlDiffResult {
  // A column-order slip and a wrong-column slip are different mistakes and need different
  // instructions. When the query returns the same columns holding the same values and only the
  // order differs, say that, with both lists, instead of leaving the learner to re-read the schema.
  const sameColumnSet =
    actualCols.length === expectedCols.length &&
    [...actualCols].sort().join("\u0000") === [...expectedCols].sort().join("\u0000");
  const rowValueKey = (row: Record<string, unknown> | undefined, cols: string[]) =>
    cols
      .map((c) => normVal(row?.[c]))
      .sort()
      .join("\u0000");
  const onlyOrderDiffers =
    sameColumnSet &&
    actualRows.length === expectedRows.length &&
    actualRows
      .map((r) => rowValueKey(r, actualCols))
      .sort()
      .join("\u0001") ===
      expectedRows
        .map((r) => rowValueKey(r, expectedCols))
        .sort()
        .join("\u0001");

  const colMismatch =
    actualCols.join(",") !== expectedCols.join(",")
      ? onlyOrderDiffers
        ? `Column order: your query returns [${actualCols.join(", ")}], the drill expects [${expectedCols.join(", ")}]. Same values and same rows - reorder the SELECT list to match.`
        : `Column mismatch: expected [${expectedCols.join(", ")}], got [${actualCols.join(", ")}].`
      : null;

  const sortKey = (r: Record<string, unknown>) =>
    expectedCols.map((c) => normVal(r[c]) ?? "\0").join("|");

  const act = orderSensitive
    ? actualRows
    : [...actualRows].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  const exp = orderSensitive
    ? expectedRows
    : [...expectedRows].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));

  let mismatchCount = 0;
  const maxRows = Math.max(act.length, exp.length);
  const cells: CellDiff[][] = [];

  for (let i = 0; i < maxRows; i++) {
    const rowDiff: CellDiff[] = expectedCols.map((colName) => {
      const a = i < act.length ? normVal(act[i]?.[colName]) : null;
      const e = i < exp.length ? normVal(exp[i]?.[colName]) : null;
      const matched = i < act.length && i < exp.length && a === e;
      if (!matched) mismatchCount++;
      return { rowIndex: i, colName, actual: a, expected: e, matched };
    });
    cells.push(rowDiff);
  }

  const passed = !colMismatch && act.length === exp.length && mismatchCount === 0;
  let diagnosis = passed
    ? `Exact match · ${act.length} rows × ${expectedCols.length} cols`
    : (colMismatch ??
      `${mismatchCount} cell${mismatchCount === 1 ? "" : "s"} differ · Expected ${exp.length} rows, got ${act.length}.`);

  if (!passed) {
    const detectors = trapDetectors.length > 0 ? trapDetectors : DEFAULT_SQL_TRAPS;
    const trap = detectors.find((t) => {
      try {
        return new RegExp(t.pattern_regex, "i").test(userSql);
      } catch {
        return false;
      }
    });
    if (trap) {
      diagnosis = `${mismatchCount} cell${mismatchCount === 1 ? "" : "s"} differ · ${trap.diagnosis}`;
    }
  }

  return {
    passed,
    mismatchCount,
    rowCountActual: act.length,
    rowCountExpected: exp.length,
    columnMismatch: colMismatch,
    diagnosis,
    cells,
  };
}
