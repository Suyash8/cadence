export interface SqlExecutor {
  exec(sql: string): Promise<unknown>;
  query<T = Record<string, unknown>>(
    sql: string,
  ): Promise<{ rows: T[]; fields?: Array<{ name: string }> }>;
}

export interface SqlDrillSpec {
  id: string;
  subskills: string[];
  archetype: string;
  difficulty_elo: number;
  par_minutes: number;
  title: string;
  prompt: string;
  schema_sql: string;
  seed_sql: string;
  reference_query: string;
  expected_columns?: string[] | undefined;
  expected_rows: Record<string, unknown>[];
  order_sensitive: boolean;
  tags: string[];
  verified_at: string | null;
  source: string;
}

export type SqlDrillRunOutcome =
  | {
      ok: true;
      matched: boolean;
      columns: string[];
      rows: Record<string, unknown>[];
      actualCount: number;
      expectedCount: number;
      firstMismatch: string | null;
      durationMs: number;
    }
  | {
      ok: false;
      error: string;
      durationMs: number;
    };

export function normalizeSqlValue(val: unknown): unknown {
  if (typeof val === "bigint") return Number(val);
  if (val instanceof Date) return val.toISOString();
  if (Array.isArray(val)) return val.map(normalizeSqlValue);
  if (val !== null && typeof val === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(val).sort()) {
      out[k] = normalizeSqlValue((val as Record<string, unknown>)[k]);
    }
    return out;
  }
  return val;
}

export function normalizeSqlRows(
  rows: readonly Record<string, unknown>[],
  orderSensitive: boolean,
): string[] {
  const mapped = rows.map((row) => JSON.stringify(normalizeSqlValue(row)));
  if (!orderSensitive) {
    mapped.sort();
  }
  return mapped;
}

export function compareSqlResults(
  actualRows: readonly Record<string, unknown>[],
  expectedRows: readonly Record<string, unknown>[],
  orderSensitive: boolean,
): {
  matched: boolean;
  actualCount: number;
  expectedCount: number;
  firstMismatch: string | null;
} {
  const actual = normalizeSqlRows(actualRows, orderSensitive);
  const expected = normalizeSqlRows(expectedRows, orderSensitive);

  const maxLen = Math.max(actual.length, expected.length);
  for (let idx = 0; idx < maxLen; idx += 1) {
    const act = actual[idx];
    const exp = expected[idx];
    if (act !== exp) {
      return {
        matched: false,
        actualCount: actualRows.length,
        expectedCount: expectedRows.length,
        firstMismatch: `Row ${idx + 1}: expected ${exp ?? "<missing>"}, got ${act ?? "<missing>"}`,
      };
    }
  }

  return {
    matched: true,
    actualCount: actualRows.length,
    expectedCount: expectedRows.length,
    firstMismatch: null,
  };
}

export function formatSqlCellValue(val: unknown): string {
  if (val === null || val === undefined) return "NULL";
  if (typeof val === "bigint") return String(val);
  if (val instanceof Date) return val.toISOString();
  if (typeof val === "object") return JSON.stringify(normalizeSqlValue(val));
  return String(val);
}

export async function runSqlDrillQuery(
  executor: SqlExecutor,
  drill: SqlDrillSpec,
  userSql: string,
): Promise<SqlDrillRunOutcome> {
  const trimmed = userSql.trim();
  if (!trimmed) {
    return { ok: false, error: "Enter a SQL query before running.", durationMs: 0 };
  }

  const startMs = Date.now();
  try {
    await executor.exec(`
      RESET ALL;
      DROP SCHEMA IF EXISTS "cadence_drill" CASCADE;
      CREATE SCHEMA "cadence_drill";
      SET search_path TO "cadence_drill";
      ${drill.schema_sql}
      ${drill.seed_sql}
    `);

    const queryResult = await executor.query<Record<string, unknown>>(trimmed);
    const durationMs = Math.max(0, Date.now() - startMs);
    const rows = queryResult.rows;

    const fieldNames = queryResult.fields?.map((f) => f.name).filter((n) => n.length > 0) ?? [];
    const fallbackCols =
      rows[0] !== undefined
        ? Object.keys(rows[0])
        : drill.expected_rows[0] !== undefined
          ? Object.keys(drill.expected_rows[0])
          : [];
    const columns = fieldNames.length > 0 ? fieldNames : fallbackCols;

    const cmp = compareSqlResults(rows, drill.expected_rows, drill.order_sensitive);
    return {
      ok: true,
      matched: cmp.matched,
      columns,
      rows,
      actualCount: cmp.actualCount,
      expectedCount: cmp.expectedCount,
      firstMismatch: cmp.firstMismatch,
      durationMs,
    };
  } catch (err) {
    const durationMs = Math.max(0, Date.now() - startMs);
    return {
      ok: false,
      error: err instanceof Error ? err.message : "SQL execution error",
      durationMs,
    };
  }
}

/**
 * True when the executor can still answer a trivial query. A PGlite instance that hit a WASM
 * abort or ran out of memory throws on everything afterwards, so a failed run has to be told
 * apart from a dead one: only a dead instance is thrown away, and the next run then builds a
 * fresh one instead of the panel staying dead for the rest of the session.
 */
export async function sqlExecutorIsAlive(executor: SqlExecutor): Promise<boolean> {
  try {
    await executor.query("SELECT 1 AS ok");
    return true;
  } catch {
    return false;
  }
}
