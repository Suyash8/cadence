"use client";

import { CheckCircle2, Copy, Sparkles, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { SegmentedTabs } from "@/components/ui/Tabs";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";
import { apiFetch, makeClientEventId } from "../../_components/api-client";
import { WorkspaceSkeleton } from "../../_components/Skeleton";
import { useToast } from "../../_components/ToastProvider";
import { useWorkspace } from "../../_components/WorkspaceContext";

interface CompilePayload {
  request: { prompt_id: string; trigger: string; scope: string };
  prompt: string;
  estimated_tokens: number;
}

interface DiffPreviewDto {
  added_nodes: string[];
  added_items: string[];
  added_cards: string[];
}

export default function BridgePage() {
  const { authLoading, refreshCatalog } = useWorkspace();
  const { pushToast } = useToast();

  const [mobilePane, setMobilePane] = useState<"compile" | "validate">("compile");
  const [topicQuery, setTopicQuery] = useState("");
  const [compiled, setCompiled] = useState<CompilePayload | null>(null);
  const [bundleText, setBundleText] = useState("");
  const [clientJsonError, setClientJsonError] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [diffPreview, setDiffPreview] = useState<DiffPreviewDto | null>(null);
  const [busy, setBusy] = useState(false);

  // 200ms debounced client-side JSON syntax check
  useEffect(() => {
    if (!bundleText.trim()) {
      setClientJsonError(null);
      return;
    }
    const t = setTimeout(() => {
      try {
        JSON.parse(bundleText);
        setClientJsonError(null);
      } catch (err) {
        setClientJsonError(err instanceof Error ? err.message : "Invalid JSON syntax");
      }
    }, 200);
    return () => clearTimeout(t);
  }, [bundleText]);

  const handleCompile = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!topicQuery.trim()) return;
      setBusy(true);
      const res = await apiFetch<CompilePayload>("/api/bridge/compile", {
        method: "POST",
        body: { topicQuery: topicQuery.trim() },
      });
      setBusy(false);
      if (!res.ok || !res.data) {
        pushToast({
          title: "Prompt compilation failed",
          description: res.error ?? undefined,
          tone: "error",
        });
        return;
      }
      setCompiled(res.data);
      pushToast({
        title: `Compiled schema-enforced prompt (~${res.data.estimated_tokens} tokens)`,
        tone: "success",
      });
    },
    [pushToast, topicQuery],
  );

  async function handleCopyPrompt() {
    if (!compiled) return;
    try {
      await navigator.clipboard.writeText(compiled.prompt);
      pushToast({
        title: `Compiled prompt copied (${compiled.prompt.length.toLocaleString()} chars)`,
        description: "Paste into Claude, ChatGPT, or Gemini.",
        durationMs: 3000,
      });
    } catch {
      pushToast({ title: "Clipboard copy blocked by browser", tone: "warning" });
    }
  }

  async function handleValidateAndImport(mode: "dry_run" | "commit") {
    if (!bundleText.trim() || clientJsonError) return;
    setBusy(true);
    setServerErrors([]);
    const res = await apiFetch<{ ok: boolean; diffPreview?: DiffPreviewDto; errors?: string[] }>(
      "/api/bridge/import",
      {
        method: "POST",
        body: {
          mode,
          payloadJson: bundleText,
          clientEventId: makeClientEventId("bridge"),
        },
      },
    );
    setBusy(false);

    if (!res.ok || !res.data?.ok) {
      setServerErrors(res.errors.length > 0 ? res.errors : [res.error ?? "Schema validation failed."]);
      setDiffPreview(null);
      return;
    }

    if (mode === "dry_run") {
      setDiffPreview(res.data.diffPreview ?? { added_nodes: [], added_items: [], added_cards: [] });
      pushToast({ title: "Schema valid — ready to import atomically", tone: "success" });
    } else {
      await refreshCatalog();
      setBundleText("");
      setDiffPreview(null);
      pushToast({
        title: "Imported custom drills into your Custom Pack",
        description: "Ready in Practice Hub.",
        tone: "success",
      });
    }
  }

  const hasErrors = Boolean(clientJsonError) || serverErrors.length > 0;
  const lineCount = useMemo(() => (bundleText ? bundleText.split("\n").length : 0), [bundleText]);

  if (authLoading) {
    return <WorkspaceSkeleton label="Loading AI Bridge..." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="type-micro text-[var(--brand-text)]">BRING YOUR OWN LLM</div>
          <h1 className="type-h1 m-0 text-[var(--text-ink)]">{WORKSPACE_COPY["bridge.title"]}</h1>
          <p className="m-0 max-w-2xl text-[13.5px] text-[var(--text-secondary)]">
            {WORKSPACE_COPY["bridge.sub"]}
          </p>
        </div>

        <div className="lg:hidden">
          <SegmentedTabs
            ariaLabel="AI Bridge step"
            value={mobilePane}
            onChange={(v) => setMobilePane(v as "compile" | "validate")}
            tabs={[
              { id: "compile", label: "1. Compile Prompt" },
              { id: "validate", label: "2. Validate JSON" },
            ]}
          />
        </div>
      </div>

      {/* 50/50 Split Pane */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Left: Prompt Compiler */}
        <section
          className={`cadence-card flex flex-col gap-4 p-5 ${
            mobilePane === "validate" ? "hidden lg:flex" : "flex"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="type-micro text-[var(--text-muted)]">1 · PROMPT COMPILER</span>
            <Badge variant="neutral">Strict Zod Schema</Badge>
          </div>

          <form onSubmit={(e) => void handleCompile(e)} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Input
                label="Target skill or uncovered topic"
                placeholder="e.g. Fenwick Tree, Raft leader leases, SQL gaps & islands"
                value={topicQuery}
                onChange={(e) => setTopicQuery(e.target.value)}
              />
            </div>
            <Button variant="secondary" type="submit" loading={busy} className="shrink-0">
              <Sparkles size={14} />
              Compile
            </Button>
          </form>

          {compiled ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11.5px] text-[var(--text-muted)]">
                  {compiled.prompt.length.toLocaleString()} chars · ~{compiled.estimated_tokens} tokens
                </span>
                <Button variant="primary" size="sm" onClick={() => void handleCopyPrompt()}>
                  <Copy size={13} />
                  {WORKSPACE_COPY["bridge.copy"]}
                </Button>
              </div>
              <pre className="m-0 max-h-[340px] overflow-auto rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5 font-mono text-[12px] leading-[1.55] text-[var(--text-secondary)] whitespace-pre-wrap">
                {compiled.prompt}
              </pre>
            </div>
          ) : (
            <div className="rounded-[8px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 text-[13px] text-[var(--text-muted)]">
              Enter any missing topic above to generate a deterministic schema prompt for Claude,
              ChatGPT, or Gemini.
            </div>
          )}
        </section>

        {/* Right: Schema Validator & Atomic Importer */}
        <section
          className={`cadence-card flex flex-col gap-4 p-5 ${
            mobilePane === "compile" ? "hidden lg:flex" : "flex"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="type-micro text-[var(--text-muted)]">2 · SCHEMA VALIDATOR</span>
            <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
              {lineCount} lines
            </span>
          </div>

          <textarea
            rows={14}
            value={bundleText}
            onChange={(e) => {
              setBundleText(e.target.value);
              setDiffPreview(null);
              setServerErrors([]);
            }}
            placeholder='Paste the JSON bundle returned by your LLM here...&#10;{"prompt_id": "...", "nodes": [], "items": []}'
            aria-label="LLM JSON response payload"
            className={`w-full rounded-[6px] border p-3 font-mono text-[12.5px] leading-[1.55] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:outline-none ${
              hasErrors
                ? "border-[var(--status-weak)] bg-[var(--status-weak-soft)]"
                : "border-[var(--border-strong)] bg-[var(--bg-canvas)] focus:border-[var(--brand-fill)]"
            }`}
          />

          {clientJsonError && (
            <div
              role="alert"
              className="rounded-[6px] border border-[var(--status-weak)] bg-[var(--status-weak-soft)] px-3 py-2 font-mono text-[12px] text-[var(--status-weak)]"
            >
              JSON syntax error: {clientJsonError}
            </div>
          )}

          {serverErrors.length > 0 && (
            <div
              role="alert"
              className="rounded-[6px] border border-[var(--status-weak)] bg-[var(--status-weak-soft)] px-3 py-2 space-y-1 font-mono text-[12px] text-[var(--status-weak)]"
            >
              {serverErrors.map((err) => (
                <div key={err}>• {err}</div>
              ))}
            </div>
          )}

          {diffPreview && (
            <div className="flex items-center gap-2 rounded-[6px] border border-[var(--status-confirmed)] bg-[var(--status-confirmed-soft)] px-3 py-2 text-[12.5px] font-medium text-[var(--status-confirmed)]">
              <CheckCircle2 size={14} />
              <span>
                Dry-run passed: +{diffPreview.added_nodes.length} nodes, +
                {diffPreview.added_items.length} drills, +{diffPreview.added_cards.length} CS cards.
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              variant="secondary"
              disabled={!bundleText.trim() || Boolean(clientJsonError)}
              loading={busy}
              onClick={() => void handleValidateAndImport("dry_run")}
            >
              Dry-run validate
            </Button>
            <Button
              variant="primary"
              disabled={!diffPreview || hasErrors}
              loading={busy}
              onClick={() => void handleValidateAndImport("commit")}
            >
              <Upload size={14} />
              {WORKSPACE_COPY["bridge.validate"]}
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
