"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch, makeClientEventId } from "./api-client";
import { CodeEditor } from "./CodeEditor";
import {
  formatSqlCellValue,
  runSqlDrillQuery,
  type SqlDrillRunOutcome,
  type SqlDrillSpec,
  type SqlExecutor,
} from "./sql-runner-utils";

let browserPglitePromise: Promise<SqlExecutor> | null = null;

async function getBrowserPglite(): Promise<SqlExecutor> {
  if (!browserPglitePromise) {
    browserPglitePromise = (async () => {
      const { PGlite } = await import("@electric-sql/pglite");
      const db = new PGlite();
      return db as unknown as SqlExecutor;
    })().catch((err) => {
      browserPglitePromise = null;
      throw err;
    });
  }
  return browserPglitePromise;
}

export function warmBrowserPglite(): Promise<void> {
  return getBrowserPglite()
    .then(() => undefined)
    .catch(() => undefined);
}

const SQL_FAILURE_TAGS = [
  "sql_join_logic",
  "wrong_pattern",
  "edge_case_overflow",
  "careless_read",
  "timeout",
] as const;

export function SqlDrillRunner({
  drill,
  onAttemptLogged,
  onFlagged,
}: {
  drill: SqlDrillSpec;
  onAttemptLogged: () => void;
  onFlagged: (itemId: string) => void;
}) {
  const [sqlText, setSqlText] = useState("-- Write your PostgreSQL SELECT query below\nSELECT ");
  const [running, setRunning] = useState(false);
  const [pgliteBooted, setPgliteBooted] = useState(false);
  const [outcome, setOutcome] = useState<SqlDrillRunOutcome | null>(null);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [showReference, setShowReference] = useState(false);

  const [timerRunning, setTimerRunning] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const [logging, setLogging] = useState(false);
  const [selectedTag, setSelectedTag] =
    useState<(typeof SQL_FAILURE_TAGS)[number]>("sql_join_logic");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [flagOpen, setFlagOpen] = useState(false);
  const [flagReason, setFlagReason] = useState("");
  const activeDrillIdRef = useRef(drill.id);
  const runIdRef = useRef(0);

  useEffect(() => {
    activeDrillIdRef.current = drill.id;
    runIdRef.current += 1;
    setRunning(false);
    setSqlText("-- Write your PostgreSQL SELECT query below\nSELECT ");
    setOutcome(null);
    setHintsUsed(0);
    setShowReference(false);
    setTimerRunning(false);
    setElapsedSeconds(0);
    setFeedback(null);
    setError(null);
    setFlagOpen(false);
    setFlagReason("");
  }, [drill.id]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  async function handleRunSql(): Promise<void> {
    const reqDrill = drill;
    const reqDrillId = drill.id;
    const reqRunId = runIdRef.current + 1;
    runIdRef.current = reqRunId;
    setRunning(true);
    setError(null);
    setFeedback(null);
    if (!timerRunning) {
      setTimerRunning(true);
    }

    try {
      const db = await getBrowserPglite();
      if (activeDrillIdRef.current !== reqDrillId || runIdRef.current !== reqRunId) {
        return;
      }
      setPgliteBooted(true);
      const result = await runSqlDrillQuery(db, reqDrill, sqlText);
      if (activeDrillIdRef.current !== reqDrillId || runIdRef.current !== reqRunId) {
        return;
      }
      setOutcome(result);
    } catch (err) {
      if (activeDrillIdRef.current !== reqDrillId || runIdRef.current !== reqRunId) {
        return;
      }
      setOutcome({
        ok: false,
        error: err instanceof Error ? err.message : "Failed to initialize in-browser PGlite.",
        durationMs: 0,
      });
    } finally {
      if (activeDrillIdRef.current === reqDrillId && runIdRef.current === reqRunId) {
        setRunning(false);
      }
    }
  }

  function handleRevealHint(): void {
    if (!showReference) {
      setShowReference(true);
      setHintsUsed((h) => Math.max(1, h + 1));
    }
  }

  async function handleLogAttempt(solved: boolean): Promise<void> {
    setLogging(true);
    setError(null);
    setFeedback(null);

    const elapsedMinutes = Math.max(1, Math.round(elapsedSeconds / 60));
    const isVerifiedSolve = solved && Boolean(outcome?.ok && outcome.matched);
    const res = await apiFetch<{ duplicate: boolean }>("/api/attempts", {
      method: "POST",
      body: {
        clientEventId: makeClientEventId(`sql-${drill.id}`),
        itemId: drill.id,
        subskills: drill.subskills,
        archetype: drill.archetype,
        difficultyElo: drill.difficulty_elo,
        parMinutes: drill.par_minutes,
        tier: isVerifiedSolve ? "T1" : "T3",
        solved,
        hintsUsed,
        elapsedMinutes,
        timed: timerRunning || elapsedSeconds > 0,
        failureTags: solved ? [] : [selectedTag],
        patternCorrect: solved ? true : selectedTag !== "wrong_pattern",
      },
    });
    setLogging(false);

    if (!res.ok) {
      setError(res.error ?? "Failed to log SQL drill attempt.");
      return;
    }

    setTimerRunning(false);
    setFeedback(
      solved
        ? `Logged ${isVerifiedSolve ? "T1 PGlite-verified" : "T3"} solve for ${drill.title}.`
        : `Logged failed attempt (${selectedTag}) to telemetry & mistake log.`,
    );
    onAttemptLogged();
  }

  async function handleFlag(): Promise<void> {
    const trimmed = flagReason.trim();
    if (!trimmed) return;
    setLogging(true);
    const res = await apiFetch("/api/content/flag", {
      method: "POST",
      body: { itemId: drill.id, reason: trimmed },
    });
    setLogging(false);
    if (res.ok) {
      onFlagged(drill.id);
    } else {
      setError(res.error ?? "Failed to flag SQL drill.");
    }
  }

  const mm = String(Math.floor(elapsedSeconds / 60)).padStart(2, "0");
  const ss = String(elapsedSeconds % 60).padStart(2, "0");
  const expectedCols = drill.expected_rows[0] ? Object.keys(drill.expected_rows[0]) : [];

  return (
    <div className="cadence-card p-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold m-0">{drill.title}</h3>
          <div
            className="text-xs font-mono-tabular mt-0.5 flex flex-wrap gap-2"
            style={{ color: "var(--text-muted)" }}
          >
            <span>{drill.subskills.join(", ")}</span>
            <span>· Elo {drill.difficulty_elo}</span>
            <span>· Par {drill.par_minutes}m</span>
            <span>· {drill.order_sensitive ? "ORDER SENSITIVE" : "ORDER INSENSITIVE"}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span
            className="font-mono-tabular font-semibold px-2 py-1 rounded border"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            {mm}:{ss}
          </span>
          <button
            type="button"
            onClick={() => setTimerRunning((v) => !v)}
            className="px-2.5 py-1 rounded border cursor-pointer"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-ink)",
            }}
          >
            {timerRunning ? "Pause" : "Start Timer"}
          </button>
          <button
            type="button"
            onClick={() => setFlagOpen((v) => !v)}
            className="px-2.5 py-1 rounded border cursor-pointer"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-muted)",
            }}
          >
            Flag Item
          </button>
        </div>
      </div>

      {flagOpen && (
        <div
          className="p-2.5 rounded border flex flex-wrap items-center gap-2 text-xs"
          style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
        >
          <input
            type="text"
            aria-label="Reason for flagging SQL drill"
            placeholder="Reason (e.g. ambiguous expected output)..."
            value={flagReason}
            onChange={(e) => setFlagReason(e.target.value)}
            className="flex-1 min-w-48 px-2 py-1 rounded border"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          />
          <button
            type="button"
            disabled={logging || !flagReason.trim()}
            onClick={() => void handleFlag()}
            className="px-2.5 py-1 rounded border cursor-pointer font-medium"
            style={{ borderColor: "var(--status-weak)", color: "var(--status-weak)" }}
          >
            Confirm Flag
          </button>
        </div>
      )}

      <p className="text-sm m-0">{drill.prompt}</p>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
        <details
          open
          className="p-2.5 rounded border"
          style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
        >
          <summary className="cursor-pointer font-semibold">Schema & Seed SQL</summary>
          <pre className="mt-2 mb-0 overflow-x-auto font-mono-tabular text-[11px] whitespace-pre-wrap">
            {`${drill.schema_sql}\n\n${drill.seed_sql}`}
          </pre>
        </details>

        <details
          open
          className="p-2.5 rounded border"
          style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
        >
          <summary className="cursor-pointer font-semibold">
            Expected Output ({drill.expected_rows.length} rows)
          </summary>
          {expectedCols.length === 0 ? (
            <p className="mt-2 mb-0" style={{ color: "var(--text-muted)" }}>
              0 expected rows.
            </p>
          ) : (
            <div className="cadence-table-wrap mt-2 max-h-40">
              <table className="w-full text-left text-[11px] font-mono-tabular">
                <thead>
                  <tr className="border-b" style={{ borderColor: "var(--border-subtle)" }}>
                    {expectedCols.map((col) => (
                      <th key={col} scope="col" className="py-1 pr-2">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {drill.expected_rows.slice(0, 8).map((row, idx) => (
                    <tr
                      key={idx}
                      className="border-b last:border-b-0"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      {expectedCols.map((col) => (
                        <td key={col} className="py-1 pr-2">
                          {formatSqlCellValue(row[col])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </details>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium">
            PostgreSQL Editor (PGlite WASM {pgliteBooted ? "ready" : "loads on run"})
          </span>
          <span className="font-mono-tabular" style={{ color: "var(--text-muted)" }}>
            Hints used: {hintsUsed}
          </span>
        </div>
        <CodeEditor
          value={sqlText}
          language="sql"
          ariaLabel={`SQL solution for ${drill.title}`}
          minHeight={180}
          onChange={(next) => {
            setSqlText(next);
            if (!timerRunning && next.trim().length > 48) {
              setTimerRunning(true);
            }
          }}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button
          type="button"
          disabled={running}
          onClick={() => void handleRunSql()}
          className="px-3.5 py-1.5 rounded font-semibold cursor-pointer"
          style={{ backgroundColor: "var(--brand-fill)", color: "var(--brand-fill-ink)" }}
        >
          {running ? "Running PGlite..." : "Run & Verify in Browser (PGlite)"}
        </button>

        <button
          type="button"
          onClick={handleRevealHint}
          disabled={showReference}
          className="px-3 py-1.5 rounded border cursor-pointer"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
            color: "var(--text-ink)",
          }}
        >
          {showReference ? "Reference Shown (Hint 1)" : "Reveal Reference Query (+1 Hint)"}
        </button>

        <button
          type="button"
          disabled={logging || !(outcome?.ok && outcome.matched)}
          onClick={() => void handleLogAttempt(true)}
          className="px-3 py-1.5 rounded border font-semibold cursor-pointer disabled:opacity-50"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--status-confirmed)",
            color: "var(--status-confirmed)",
          }}
        >
          Log Verified Solve (T1)
        </button>
      </div>

      {showReference && (
        <div
          className="p-2.5 rounded border text-xs"
          style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
        >
          <div className="font-semibold mb-1" style={{ color: "var(--status-provisional)" }}>
            Reference Query (Hint Used)
          </div>
          <pre className="m-0 font-mono-tabular whitespace-pre-wrap">{drill.reference_query}</pre>
        </div>
      )}

      {outcome && (
        <div
          className="p-3 rounded border space-y-2 text-xs"
          style={{
            backgroundColor: "var(--bg-canvas)",
            borderColor:
              outcome.ok && outcome.matched
                ? "var(--status-confirmed)"
                : outcome.ok
                  ? "var(--status-provisional)"
                  : "var(--status-weak)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular">
            <strong
              style={{
                color:
                  outcome.ok && outcome.matched
                    ? "var(--status-confirmed)"
                    : outcome.ok
                      ? "var(--status-provisional)"
                      : "var(--status-weak)",
              }}
            >
              {outcome.ok
                ? outcome.matched
                  ? "VERIFIED PASS — Exact normalized match"
                  : `RESULT MISMATCH — ${outcome.actualCount} actual vs ${outcome.expectedCount} expected`
                : "SQL ERROR"}
            </strong>
            <span style={{ color: "var(--text-muted)" }}>{outcome.durationMs} ms</span>
          </div>

          {!outcome.ok && (
            <pre
              className="m-0 font-mono-tabular whitespace-pre-wrap"
              style={{ color: "var(--status-weak)" }}
            >
              {outcome.error}
            </pre>
          )}

          {outcome.ok && outcome.firstMismatch && (
            <div className="font-mono-tabular" style={{ color: "var(--status-provisional)" }}>
              {outcome.firstMismatch}
            </div>
          )}

          {outcome.ok && outcome.rows.length > 0 && (
            <div
              tabIndex={0}
              role="region"
              aria-label="Actual PGlite query result"
              className="cadence-table-wrap border rounded max-h-48"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <table className="w-full text-left text-[11px] font-mono-tabular">
                <thead>
                  <tr className="border-b" style={{ borderColor: "var(--border-subtle)" }}>
                    {outcome.columns.map((col) => (
                      <th key={col} scope="col" className="py-1 px-2">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {outcome.rows.slice(0, 25).map((row, idx) => (
                    <tr
                      key={idx}
                      className="border-b last:border-b-0"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      {outcome.columns.map((col) => (
                        <td key={col} className="py-1 px-2">
                          {formatSqlCellValue(row[col])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div
        className="pt-2 border-t flex flex-wrap items-center gap-2 text-xs"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <label htmlFor={`fail-tag-${drill.id}`} style={{ color: "var(--text-muted)" }}>
          Stuck? Log failure with tag:
        </label>
        <select
          id={`fail-tag-${drill.id}`}
          value={selectedTag}
          onChange={(e) => setSelectedTag(e.target.value as (typeof SQL_FAILURE_TAGS)[number])}
          className="px-2 py-1 rounded border font-mono-tabular"
          style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-subtle)" }}
        >
          {SQL_FAILURE_TAGS.map((tag) => (
            <option key={tag} value={tag}>
              {tag}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={logging}
          onClick={() => void handleLogAttempt(false)}
          className="px-2.5 py-1 rounded border cursor-pointer"
          style={{ borderColor: "var(--status-weak)", color: "var(--status-weak)" }}
        >
          Log Failed Attempt
        </button>
      </div>

      {error && (
        <div role="alert" className="text-xs" style={{ color: "var(--status-weak)" }}>
          {error}
        </div>
      )}
      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className="text-xs"
          style={{ color: "var(--status-confirmed)" }}
        >
          {feedback}
        </div>
      )}
    </div>
  );
}
