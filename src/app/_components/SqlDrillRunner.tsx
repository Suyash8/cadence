"use client";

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
import { CodeEditor } from "./CodeEditor";
import {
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
  const [mobilePane, setMobilePane] = useState<"schema" | "query" | "diff">("query");
  const [hintsUsed, setHintsUsed] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [logging, setLogging] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const activeDrillIdRef = useRef(drill.id);
  const runIdRef = useRef(0);

  const parsedTables = useMemo(() => parseDdlTables(drill.schema_sql), [drill.schema_sql]);
  const fsrsOptions = useMemo(
    () =>
      computeFsrsPreviews({
        stability: fsrsCard && fsrsCard.stability > 0 ? fsrsCard.stability : 0.5,
        difficulty: fsrsCard && fsrsCard.difficulty > 0 ? fsrsCard.difficulty : 5.0,
        reps: fsrsCard?.reps ?? 0,
        lapses: fsrsCard?.lapses ?? 0,
      }),
    [fsrsCard],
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

        setOutcome(raced);

        if (raced.ok) {
          const expectedCols =
            reqDrill.expected_rows.length > 0
              ? Object.keys(reqDrill.expected_rows[0] ?? {})
              : raced.columns;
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
          setMobilePane("diff");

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
          setMobilePane("diff");
        }
      } catch (err) {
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
    setLogging(true);
    const submitRes = await apiFetch<{ verdict?: string }>("/api/judge/submit", {
      method: "POST",
      body: {
        itemId: drill.id,
        language: "sql",
        code: sqlText,
        hintsUsed,
      },
    });
    if (!submitRes.ok) {
      setLogging(false);
      setFeedback(submitRes.error ?? "Server-side SQL verification failed.");
      return;
    }
    const solved = grade >= 2 && submitRes.data?.verdict === "PASS";
    const res = await apiFetch("/api/attempts", {
      method: "POST",
      body: {
        clientEventId: makeClientEventId("sql"),
        itemId: drill.id,
        elapsedMinutes: Math.max(1, Math.round(elapsedSeconds / 60)),
        failureTags: solved ? [] : [cellDiff?.columnMismatch ? "off_by_one" : "sql_join_logic"],
      },
    });
    setLogging(false);
    if (res.ok) {
      setFeedback("Saved recall grade and updated your Skill DAG.");
      onAttemptLogged();
    } else {
      setFeedback(res.error ?? "Failed to save attempt.");
    }
  }

  const expectedCols = useMemo(
    () =>
      drill.expected_rows.length > 0
        ? Object.keys(drill.expected_rows[0] ?? {})
        : outcome?.ok
          ? outcome.columns
          : [],
    [drill.expected_rows, outcome],
  );

  return (
    <div className="flex h-full flex-col bg-[var(--bg-canvas)]">
      {/* Mobile 3-Segment Switcher (<1024px) */}
      <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 lg:hidden">
        <SegmentedTabs
          ariaLabel="SQL studio view"
          value={mobilePane}
          onChange={(v) => setMobilePane(v as "schema" | "query" | "diff")}
          tabs={[
            { id: "schema", label: "Schema" },
            { id: "query", label: "Query" },
            { id: "diff", label: "Diff" },
          ]}
        />
        <Button variant="primary" size="sm" loading={running} onClick={() => void handleRunSql(false)}>
          <Play size={13} />
          Run
        </Button>
      </div>

      {/* Main Split: 220px Schema Explorer + 1fr SQL Editor & Cell Diff */}
      <div className="grid flex-1 min-h-0 grid-cols-1 lg:grid-cols-[220px_1fr]">
        {/* Left 220px Schema Explorer */}
        <aside
          className={`border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-y-auto p-3 space-y-3 ${
            mobilePane === "schema" ? "block" : "hidden lg:block"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 type-micro text-[var(--text-muted)]">
              <Database size={12} />
              SCHEMA EXPLORER
            </span>
            <Badge variant="neutral">PG 16</Badge>
          </div>

          <p className="m-0 text-[12.5px] leading-[1.5] text-[var(--text-secondary)]">
            {drill.prompt}
          </p>

          <div className="space-y-2.5">
            {parsedTables.map((tbl) => (
              <div
                key={tbl.name}
                className="rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] overflow-hidden"
              >
                <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-[11.5px] font-semibold text-[var(--text-ink)]">
                  {tbl.name}
                </div>
                <div className="divide-y divide-[var(--border-subtle)]">
                  {tbl.columns.map((col) => (
                    <div
                      key={col.name}
                      className="flex items-center justify-between gap-1 px-2.5 py-1 font-mono text-[11px]"
                    >
                      <span className="truncate text-[var(--text-ink)]">{col.name}</span>
                      <span className="flex items-center gap-1 shrink-0">
                        {col.key !== "NONE" && (
                          <span className="rounded bg-[var(--brand-soft)] px-1 text-[9.5px] font-semibold text-[var(--brand-text)]">
                            {col.key}
                          </span>
                        )}
                        <span className="text-[var(--text-muted)]">{col.pgType}</span>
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
              className="text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-ink)] bg-transparent border-0 p-0 cursor-pointer"
            >
              Report schema issue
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
          <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[12px] font-semibold text-[var(--text-ink)]">
                PostgreSQL (PGlite WASM)
              </span>
              <span className="hidden sm:inline font-mono text-[11px] text-[var(--text-muted)]">
                {drill.order_sensitive ? "Order-sensitive" : "Order-independent"}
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
                Run SQL
                <Kbd className="bg-white/15 border-white/25 text-white">⌘↵</Kbd>
              </Button>
            </div>
          </div>

          {/* SQL CodeMirror Editor */}
          <div
            className={`flex-1 min-h-[200px] overflow-auto ${
              mobilePane === "diff" ? "hidden lg:block" : "block"
            }`}
          >
            <CodeEditor value={sqlText} onChange={setSqlText} language="sql" showToolbar={false} onRun={() => void handleRunSql(false)} />
          </div>

          {/* Output Tabs & Cell Diff Grid */}
          <div
            className={`border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] ${
              mobilePane === "query" ? "hidden lg:block" : "block"
            }`}
          >
            <div className="flex h-9 items-center justify-between px-3 border-b border-[var(--border-hairline)]">
              <div className="flex items-center gap-3">
                {(
                  [
                    { id: "diff", label: "Cell Diff" },
                    { id: "plan", label: "EXPLAIN ANALYZE" },
                    { id: "reference", label: "Reference SQL" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setOutputTab(t.id);
                      if (t.id === "reference") setHintsUsed((h) => Math.max(1, h));
                    }}
                    className={`h-9 border-b-2 bg-transparent px-1 text-[12px] font-medium cursor-pointer border-x-0 border-t-0 ${
                      outputTab === t.id
                        ? "border-b-[var(--brand-fill)] text-[var(--text-ink)]"
                        : "border-b-transparent text-[var(--text-muted)] hover:text-[var(--text-ink)]"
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
                  <div className="px-4 py-6 text-[13px] text-[var(--text-muted)]">
                    Run query (<Kbd hideOnTouch={false}>⌘↵</Kbd>) to inspect deterministic cell
                    diff.
                  </div>
                ) : !outcome.ok ? (
                  <div
                    role="alert"
                    className="bg-[var(--status-weak-soft)] px-4 py-3 font-mono text-[12.5px] text-[var(--status-weak)]"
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

            {outputTab === "plan" && (
              <pre className="m-0 max-h-[220px] overflow-auto bg-[var(--bg-canvas)] p-3 font-mono text-[12px] leading-[1.55] text-[var(--text-secondary)]">
                {explainLines
                  ? explainLines.join("\n")
                  : "Press ⌘⇧E or click EXPLAIN to inspect the PostgreSQL query plan."}
              </pre>
            )}

            {outputTab === "reference" && (
              drill.reference_query ? (
                <pre className="m-0 max-h-[220px] overflow-auto bg-[var(--bg-canvas)] p-3 font-mono text-[12px] leading-[1.55] text-[var(--text-ink)]">
                  {drill.reference_query}
                </pre>
              ) : (
                <div className="bg-[var(--bg-canvas)] p-4 text-[12.5px] text-[var(--text-secondary)]">
                  Reference SQL solutions for this tier are included in Cadence Pro. You can still
                  read the full schema, run queries, and inspect cell diffs here.
                </div>
              )
            )}

            {feedback && (
              <div className="border-t border-[var(--border-hairline)] bg-[var(--status-confirmed-soft)] px-3 py-1.5 text-[12px] font-medium text-[var(--status-confirmed)]">
                {feedback}
              </div>
            )}

            {/* Live FSRS Rating Bar once query has been verified */}
            {outcome?.ok && cellDiff?.passed && (
              <FsrsBar
                options={fsrsOptions}
                disabled={logging}
                onRate={(g) => void handleCommitFsrs(g)}
              />
            )}
            {outcome?.ok && cellDiff && !cellDiff.passed && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 py-2.5 text-[12px] text-[var(--text-secondary)]">
                <span>Output does not match expected rows yet. Fix your query or log this attempt as a miss.</span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={logging}
                  onClick={() => void handleCommitFsrs(1)}
                >
                  Log miss (Again)
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
