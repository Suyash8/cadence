"use client";

import dynamic from "next/dynamic";
import { Database, Play, RotateCcw, Terminal } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FsrsBar } from "@/components/studio/FsrsBar";
import { SqlDiffGrid } from "@/components/studio/SqlDiffGrid";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Kbd } from "@/components/ui/Kbd";
import { SegmentedTabs } from "@/components/ui/Tabs";
import { computeFsrsPreviews, type FsrsGrade } from "@/lib/ux/fsrsPreview";
import { DEFAULT_SQL_TRAPS, diffSqlResult, type SqlDiffResult } from "@/lib/ux/sqlCellDiff";
import { apiFetch, makeClientEventId } from "./api-client";
import {
  runSqlDrillQuery,
  sqlExecutorIsAlive,
  type SqlDrillRunOutcome,
  type SqlDrillSpec,
  type SqlExecutor,
} from "./sql-runner-utils";

// Loaded with the first drill shown, not with every page that imports this runner.
const CodeEditor = dynamic(() => import("./CodeEditor").then((m) => m.CodeEditor), {
  ssr: false,
  loading: () => <div className="h-full min-h-40" aria-busy="true" />,
});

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

function resetBrowserPglite(): void {
  browserPglitePromise = null;
}

interface ParsedSchemaTable {
  name: string;
  columns: Array<{ name: string; pgType: string; key: "PK" | "FK" | "NONE" }>;
}

function parseDdlTables(ddl: string): ParsedSchemaTable[] {
  const tables: ParsedSchemaTable[] = [];
  const rx = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-zA-Z0-9_."]+)\s*\(([\s\S]*?)\);/gi;
  let match: RegExpExecArray | null;
  while ((match = rx.exec(ddl)) !== null) {
    const rawName = match[1]?.replace(/"/g, "") ?? "table";
    const body = match[2] ?? "";
    const cols: ParsedSchemaTable["columns"] = [];
    for (const rawLine of body.split(",")) {
      const line = rawLine.trim();
      if (!line || /^(PRIMARY|FOREIGN|UNIQUE|CONSTRAINT|CHECK)\b/i.test(line)) continue;
      const parts = line.split(/\s+/);
      const colName = parts[0]?.replace(/"/g, "");
      const pgType = (parts[1] ?? "text").toLowerCase();
      if (!colName) continue;
      const key: "PK" | "FK" | "NONE" = /PRIMARY\s+KEY/i.test(line)
        ? "PK"
        : /REFERENCES/i.test(line)
          ? "FK"
          : "NONE";
      cols.push({ name: colName, pgType, key });
    }
    tables.push({ name: rawName, columns: cols });
  }
  return tables;
}

export function SqlDrillRunner({
  drill,
  fsrsCard,
  onAttemptLogged,
  onFlagged,
}: {
  drill: SqlDrillSpec;
  fsrsCard?: { stability: number; difficulty: number; reps: number; lapses: number } | null;
  onAttemptLogged: () => void;
  onFlagged?: (itemId: string) => void;
}) {
  const [sqlText, setSqlText] = useState("-- Write your PostgreSQL query below\nSELECT ");
  const [running, setRunning] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [outcome, setOutcome] = useState<SqlDrillRunOutcome | null>(null);
  const [cellDiff, setCellDiff] = useState<SqlDiffResult | null>(null);
  const [explainLines, setExplainLines] = useState<string[] | null>(null);
  const [outputTab, setOutputTab] = useState<"diff" | "plan" | "reference">("diff");
  const [mobilePane, setMobilePane] = useState<"schema" | "query" | "output">("query");
  const [hintsUsed, setHintsUsed] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [logging, setLogging] = useState(false);
  // The grade the learner pressed, lit while the server verifies and records it. The SQL judge
  // runs a real database, so this press can take seconds: the bar has to show the choice at once.
  const [chosenGrade, setChosenGrade] = useState<FsrsGrade | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const activeDrillIdRef = useRef(drill.id);
  const runIdRef = useRef(0);

  const parsedTables = useMemo(() => parseDdlTables(drill.schema_sql), [drill.schema_sql]);
  const fsrsOptions = useMemo(
    () => computeFsrsPreviews(fsrsCard ?? null, { hintsUsed }),
    [fsrsCard, hintsUsed],
  );

  useEffect(() => {
    activeDrillIdRef.current = drill.id;
    runIdRef.current += 1;
    setRunning(false);
    setTimedOut(false);
    setSqlText("-- Write your PostgreSQL query below\nSELECT ");
    setOutcome(null);
    setCellDiff(null);
    setExplainLines(null);
    setOutputTab("diff");
    setHintsUsed(0);
    setElapsedSeconds(0);
    setFeedback(null);
    void warmBrowserPglite();
  }, [drill.id]);

  useEffect(() => {
    const id = window.setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [drill.id]);

  const handleRunSql = useCallback(
    async (withExplain = false) => {
      const reqDrill = drill;
      const reqDrillId = drill.id;
      const reqRunId = runIdRef.current + 1;
      runIdRef.current = reqRunId;
      setRunning(true);
      setTimedOut(false);
      setFeedback(null);

      try {
        const db = await getBrowserPglite();
        if (activeDrillIdRef.current !== reqDrillId || runIdRef.current !== reqRunId) return;

        // Hard 5,000ms timeout guard for runaway recursive CTEs
        const timeoutPromise = new Promise<"TIMEOUT">((resolve) =>
          setTimeout(() => resolve("TIMEOUT"), 5000),
        );

        const execPromise = runSqlDrillQuery(db, reqDrill, sqlText);
        const raced = await Promise.race([execPromise, timeoutPromise]);

        if (activeDrillIdRef.current !== reqDrillId || runIdRef.current !== reqRunId) return;

        if (raced === "TIMEOUT") {
          setTimedOut(true);
          setOutcome({
            ok: false,
            error:
              "PostgreSQL worker timed out after 5,000ms — likely an unbounded recursive CTE or Cartesian join.",
            durationMs: 5000,
          });
          setCellDiff(null);
          return;
        }

        if (!raced.ok) {
          // A WASM abort leaves PGlite unusable for the rest of the session. Probe it and throw a
          // dead instance away, so the next run rebuilds the database and the panel recovers.
          const alive = await sqlExecutorIsAlive(db);
          if (!alive) {
            resetBrowserPglite();
            setOutcome({
              ok: false,
              error: `${raced.error} The in-browser database crashed; the next run starts a fresh one.`,
              durationMs: raced.durationMs,
            });
            setCellDiff(null);
            setMobilePane("output");
            return;
          }
        }

        setOutcome(raced);

        if (raced.ok) {
          const expectedCols =
            reqDrill.expected_columns ??
            (reqDrill.expected_rows.length > 0
              ? Object.keys(reqDrill.expected_rows[0] ?? {})
              : raced.columns);
          const diff = diffSqlResult(
            raced.columns,
            raced.rows,
            expectedCols,
            reqDrill.expected_rows,
            sqlText,
            DEFAULT_SQL_TRAPS,
            reqDrill.order_sensitive,
          );
          setCellDiff(diff);
          setOutputTab(withExplain ? "plan" : "diff");
          setMobilePane("output");

          if (withExplain) {
            try {
              const planRes = await db.query<{ "QUERY PLAN": string }>(
                `EXPLAIN ANALYZE ${sqlText.replace(/;\s*$/, "")}`,
              );
              setExplainLines(planRes.rows.map((r) => String(r["QUERY PLAN"] ?? "")));
            } catch {
              setExplainLines(["EXPLAIN ANALYZE unavailable for this statement."]);
            }
          }
        } else {
          setCellDiff(null);
          setMobilePane("output");
        }
      } catch (err) {
        // A failure to reach PGlite at all means the singleton is unusable (or never booted), so
        // drop it and let the next run build a fresh one.
        resetBrowserPglite();
        setOutcome({
          ok: false,
          error: err instanceof Error ? err.message : "Failed to initialize PGlite worker.",
          durationMs: 0,
        });
      } finally {
        if (activeDrillIdRef.current === reqDrillId && runIdRef.current === reqRunId) {
          setRunning(false);
        }
      }
    },
    [drill, sqlText],
  );

  // Keyboard bindings: Cmd+Enter runs SQL, Cmd+Shift+E runs EXPLAIN ANALYZE
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        void handleRunSql(false);
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "e") {
        e.preventDefault();
        void handleRunSql(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleRunSql]);

  async function handleCommitFsrs(grade: FsrsGrade) {
    const gradeLabel = grade === 1 ? "Again" : grade === 2 ? "Hard" : grade === 3 ? "Good" : "Easy";
    setChosenGrade(grade);
    setLogging(true);
    setFeedback(`Rated ${gradeLabel}. Saving...`);
    const submitRes = await apiFetch<{ verdict?: string }>("/api/judge/submit", {
      method: "POST",
      body: {
        itemId: drill.id,
        language: "sql",
        code: sqlText,
        hintsUsed,
      },
    });
    // A miss has to reach the queue even when the verification submit fails: /api/attempts
    // records a T3 miss from the absence of a submission, so a failed judge call must not be the
    // end of the write. The learner's own rating is the evidence for a miss.
    const verifiedPass = submitRes.ok && submitRes.data?.verdict === "PASS";
    const solved = grade >= 2 && verifiedPass;
    const res = await apiFetch("/api/attempts", {
      method: "POST",
      body: {
        clientEventId: makeClientEventId("sql"),
        itemId: drill.id,
        elapsedMinutes: Math.max(1, Math.round(elapsedSeconds / 60)),
        failureTags: solved ? [] : [cellDiff?.columnMismatch ? "off_by_one" : "sql_join_logic"],
        selfAssessedMiss: !solved,
        selfGrade: grade,
      },
    });
    setLogging(false);
    if (res.ok) {
      setFeedback(
        solved
          ? `Rated ${gradeLabel}. Saved recall grade and updated your Skill DAG.`
          : !submitRes.ok
            ? `Rated ${gradeLabel}. The server could not verify the query, so it is saved as an unverified miss.`
            : `Rated ${gradeLabel}. Saved recall grade and updated your Skill DAG.`,
      );
      onAttemptLogged();
    } else {
      setChosenGrade(null);
      setFeedback(res.error ?? "Failed to save attempt.");
    }
  }

  const expectedCols = useMemo(
    () =>
      drill.expected_columns ??
      (drill.expected_rows.length > 0
        ? Object.keys(drill.expected_rows[0] ?? {})
        : outcome?.ok
          ? outcome.columns
          : []),
    [drill.expected_columns, drill.expected_rows, outcome],
  );

  return (
    <div className="flex h-full flex-col bg-card">
      {/* Mobile 3-Segment Switcher (<1024px) */}
      <div className="flex items-center justify-between border-b border-line bg-sunk px-3 py-2 lg:hidden">
        <SegmentedTabs
          ariaLabel="SQL studio view"
          value={mobilePane}
          onChange={(v) => setMobilePane(v as "schema" | "query" | "output")}
          tabs={[
            { id: "schema", label: "Schema" },
            { id: "query", label: "Query" },
            { id: "output", label: "Output" },
          ]}
        />
        <Button
          variant="primary"
          size="sm"
          loading={running}
          onClick={() => void handleRunSql(false)}
        >
          <Play size={13} />
          Run
        </Button>
      </div>

      {/* The question, where it can be read: it used to live in small type inside the schema rail */}
      <div className="shrink-0 border-b border-line px-4 py-3 md:px-5">
        <p className="m-0 max-w-3xl text-body leading-normal text-ink">{drill.prompt}</p>
      </div>

      {/* Main Split: 220px Schema Explorer + 1fr SQL Editor & Cell Diff */}
      <div className="grid flex-1 min-h-0 l-split-220">
        {/* Left 220px Schema Explorer */}
        <aside
          className={`border-r border-line bg-sunk overflow-y-auto p-3 space-y-3 ${
            mobilePane === "schema" ? "block" : "hidden lg:block"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 type-micro text-ink-muted">
              <Database size={12} />
              Schema
            </span>
            <Badge variant="neutral">PG 16</Badge>
          </div>

          <div className="space-y-2.5">
            {parsedTables.map((tbl) => (
              <div key={tbl.name} className="rounded-sm border border-line bg-card overflow-hidden">
                <div className="border-b border-line bg-sunk px-2.5 py-1.5 font-mono text-micro font-semibold text-ink">
                  {tbl.name}
                </div>
                <div className="divide-y divide-line">
                  {tbl.columns.map((col) => (
                    <div
                      key={col.name}
                      className="flex items-center justify-between gap-1 px-2.5 py-1 font-mono text-micro"
                    >
                      <span className="truncate text-ink">{col.name}</span>
                      <span className="flex items-center gap-1 shrink-0">
                        {col.key !== "NONE" && (
                          <span className="rounded bg-action-soft px-1 text-micro font-semibold text-action-text">
                            {col.key}
                          </span>
                        )}
                        <span className="text-ink-muted">{col.pgType}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {onFlagged && (
            <button
              type="button"
              onClick={() => onFlagged(drill.id)}
              className="text-micro text-ink-muted hover:text-ink bg-transparent border-0 p-0 cursor-pointer"
            >
              Report a problem
            </button>
          )}
        </aside>

        {/* Right: SQL Editor + Cell Diff Console */}
        <div
          className={`flex flex-col min-w-0 min-h-0 ${
            mobilePane === "schema" ? "hidden lg:flex" : "flex"
          }`}
        >
          {/* 40px Editor Toolbar */}
          <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-line bg-sunk px-3">
            <div className="flex items-center gap-2">
              <span className="font-mono text-caption font-semibold text-ink">PostgreSQL 16</span>
              <span className="hidden sm:inline font-mono text-micro text-ink-muted">
                {drill.order_sensitive ? "Row order matters" : "Row order does not matter"}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void handleRunSql(true)}
                disabled={running}
              >
                <Terminal size={13} />
                EXPLAIN
                <Kbd>⌘⇧E</Kbd>
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={running}
                onClick={() => void handleRunSql(false)}
              >
                <Play size={13} />
                Run
                <Kbd className="bg-on-action/15 border-on-action/30 text-on-action">⌘↵</Kbd>
              </Button>
            </div>
          </div>

          {/* SQL CodeMirror Editor */}
          <div
            className={`min-h-40 flex-1 overflow-auto lg:h-52 lg:flex-none ${
              mobilePane === "query" ? "block" : "hidden lg:block"
            }`}
          >
            <CodeEditor
              value={sqlText}
              onChange={setSqlText}
              language="sql"
              showToolbar={false}
              onRun={() => void handleRunSql(false)}
            />
          </div>

          {/* Output Tabs & Cell Diff Grid */}
          <div
            className={`overflow-auto border-t border-line bg-card lg:min-h-0 lg:flex-1 ${
              mobilePane === "output" ? "block" : "hidden lg:block"
            }`}
          >
            <div className="flex h-9 items-center justify-between px-3 border-b border-line">
              <div className="flex items-center gap-3">
                {(
                  [
                    { id: "diff", label: "Diff" },
                    { id: "plan", label: "Query plan" },
                    { id: "reference", label: "Reference" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setOutputTab(t.id);
                      if (t.id === "reference") setHintsUsed((h) => Math.max(1, h));
                    }}
                    className={`h-9 border-b-2 bg-transparent px-1 text-caption font-medium cursor-pointer border-x-0 border-t-0 ${
                      outputTab === t.id
                        ? "border-b-action text-ink"
                        : "border-b-transparent text-ink-muted hover:text-ink"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {timedOut && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    resetBrowserPglite();
                    setTimedOut(false);
                    void warmBrowserPglite();
                  }}
                >
                  <RotateCcw size={12} />
                  Reset worker
                </Button>
              )}
            </div>

            {outputTab === "diff" && (
              <>
                {!outcome ? (
                  <div className="flex flex-col items-center gap-3 px-4 py-9 text-center">
                    <p className="m-0 max-w-sm text-caption leading-normal text-ink-muted">
                      Run the query to see your result next to the expected one, cell by cell.
                    </p>
                    <Button
                      variant="primary"
                      size="sm"
                      loading={running}
                      onClick={() => void handleRunSql(false)}
                    >
                      <Play size={13} />
                      Run query
                    </Button>
                  </div>
                ) : !outcome.ok ? (
                  <div
                    role="alert"
                    className="bg-danger-soft px-4 py-3 font-mono text-caption text-danger-text"
                  >
                    {outcome.error}
                  </div>
                ) : cellDiff ? (
                  <SqlDiffGrid
                    diff={cellDiff}
                    latencyMs={Math.max(1, Math.round(outcome.durationMs))}
                    columns={expectedCols}
                  />
                ) : null}
              </>
            )}

            {outputTab === "plan" &&
              (explainLines ? (
                <pre className="m-0 max-h-55 overflow-auto bg-ground p-3 font-mono text-caption leading-normal text-ink-soft">
                  {explainLines.join("\n")}
                </pre>
              ) : (
                <div className="flex flex-col items-center gap-3 px-4 py-9 text-center">
                  <p className="m-0 max-w-sm text-caption leading-normal text-ink-muted">
                    Explain the query to see how PostgreSQL plans to run it.
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={running}
                    onClick={() => void handleRunSql(true)}
                  >
                    <Terminal size={13} />
                    Explain query
                  </Button>
                </div>
              ))}

            {outputTab === "reference" &&
              (drill.reference_query ? (
                <pre className="m-0 max-h-55 overflow-auto bg-ground p-3 font-mono text-caption leading-normal text-ink">
                  {drill.reference_query}
                </pre>
              ) : (
                <div className="bg-ground p-4 text-caption text-ink-soft">
                  Reference SQL solutions for this tier are included in Cadence Pro. You can still
                  read the full schema, run queries, and inspect cell diffs here.
                </div>
              ))}

            {feedback && (
              <div className="border-t border-line bg-action-soft px-3 py-1.5 text-caption font-medium text-action-text">
                {feedback}
              </div>
            )}

            {/* Live FSRS Rating Bar once query has been verified */}
            {outcome?.ok && cellDiff?.passed && (
              <FsrsBar
                options={fsrsOptions}
                disabled={logging}
                chosen={chosenGrade}
                onRate={(g) => void handleCommitFsrs(g)}
              />
            )}
            {outcome?.ok && cellDiff && !cellDiff.passed && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-sunk px-4 py-2.5 text-caption text-ink-soft">
                <span>The rows do not match yet. Fix the query, or log a miss.</span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={logging}
                  onClick={() => void handleCommitFsrs(1)}
                >
                  Log a miss
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
