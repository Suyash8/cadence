// src/components/studio/SqlDiffGrid.tsx — C14 Deterministic PostgreSQL Cell Diff Viewer
import type { SqlDiffResult } from "@/lib/ux/sqlCellDiff";

export function SqlDiffGrid({
  diff,
  latencyMs,
  columns,
}: {
  diff: SqlDiffResult;
  latencyMs: number;
  columns: string[];
}) {
  return (
    <div className="flex flex-col border-t border-line bg-ground">
      <div
        role={diff.passed ? "status" : "alert"}
        aria-live={diff.passed ? "polite" : "assertive"}
        className={`flex min-h-9 flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-caption font-medium ${
          diff.passed
            ? "bg-action-soft text-action-text"
            : "bg-danger-soft text-danger-text"
        }`}
      >
        <span>{diff.diagnosis}</span>
        <span className="font-mono text-micro tabular-nums">{latencyMs}ms PGlite</span>
      </div>

      <div className="overflow-x-auto max-h-65">
        <table className="w-full border-collapse font-mono text-caption tabular-nums">
          <thead className="sticky top-0 z-1 bg-sunk">
            <tr className="border-b border-line-strong">
              {columns.map((c) => (
                <th
                  key={c}
                  scope="col"
                  className="px-2.5 py-2 text-left text-micro font-semibold text-ink-soft whitespace-nowrap"
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {diff.cells.map((row, rIdx) => (
              <tr key={rIdx} className="h-8 bg-card">
                {row.map((cell) => (
                  <td
                    key={cell.colName}
                    className={`px-2.5 py-1.5 whitespace-nowrap ${
                      cell.matched
                        ? "text-ink"
                        : "bg-danger-soft ring-1 ring-inset ring-danger"
                    }`}
                  >
                    {cell.matched ? (
                      cell.actual === null ? (
                        <span className="rounded bg-sunk px-1 text-micro italic text-ink-muted">
                          NULL
                        </span>
                      ) : (
                        cell.actual
                      )
                    ) : (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="text-danger-text line-through">
                          {cell.actual ?? "NULL"}
                        </span>
                        <span className="text-ink-muted">→</span>
                        <span className="font-semibold text-action-text">
                          {cell.expected ?? "NULL"}
                        </span>
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
