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
    <div className="flex flex-col border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
      <div
        role={diff.passed ? "status" : "alert"}
        aria-live={diff.passed ? "polite" : "assertive"}
        className={`flex min-h-9 flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[12.5px] font-medium ${
          diff.passed
            ? "bg-[var(--status-confirmed-soft)] text-[var(--status-confirmed)]"
            : "bg-[var(--status-weak-soft)] text-[var(--status-weak)]"
        }`}
      >
        <span>{diff.diagnosis}</span>
        <span className="font-mono text-[11px] tabular-nums">{latencyMs}ms PGlite</span>
      </div>

      <div className="overflow-x-auto max-h-[260px]">
        <table className="w-full border-collapse font-mono text-[12.5px] tabular-nums">
          <thead className="sticky top-0 z-[1] bg-[var(--bg-surface)]">
            <tr className="border-b border-[var(--border-strong)]">
              {columns.map((c) => (
                <th
                  key={c}
                  scope="col"
                  className="px-2.5 py-2 text-left text-[11.5px] font-semibold text-[var(--text-secondary)] whitespace-nowrap"
                >
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {diff.cells.map((row, rIdx) => (
              <tr key={rIdx} className="h-8 bg-[var(--bg-elevated)]">
                {row.map((cell) => (
                  <td
                    key={cell.colName}
                    className={`px-2.5 py-1.5 whitespace-nowrap ${
                      cell.matched
                        ? "text-[var(--text-ink)]"
                        : "bg-[var(--status-weak-soft)] ring-1 ring-inset ring-[var(--status-weak)]"
                    }`}
                  >
                    {cell.matched ? (
                      cell.actual === null ? (
                        <span className="rounded bg-[var(--bg-subtle)] px-1 text-[11px] italic text-[var(--text-muted)]">
                          NULL
                        </span>
                      ) : (
                        cell.actual
                      )
                    ) : (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="text-[var(--status-weak)] line-through">
                          {cell.actual ?? "NULL"}
                        </span>
                        <span className="text-[var(--text-muted)]">→</span>
                        <span className="font-semibold text-[var(--status-confirmed)]">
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
