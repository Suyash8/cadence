import { describe, expect, it } from "vitest";
import pack from "../../content/packs/sql-drills.json";
import { executeSqlServerJudge } from "../../src/infrastructure/sandbox/server-judge";

describe("every SQL drill accepts its own reference query", () => {
  for (const drill of pack.drills) {
    it(
      drill.id,
      async () => {
        const result = await executeSqlServerJudge({
          schemaSql: drill.schema_sql,
          seedSql: drill.seed_sql,
          expectedRows: drill.expected_rows,
          expectedColumns: drill.expected_columns,
          orderSensitive: drill.order_sensitive,
          userSql: drill.reference_query,
        });
        expect(result.failureSummary).toBeNull();
        expect(result.verdict).toBe("PASS");
      },
      30_000,
    );
  }
});
