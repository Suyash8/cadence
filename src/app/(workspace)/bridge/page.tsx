"use client";

import {
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Upload,
  Wrench,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { apiFetch, makeClientEventId } from "../../_components/api-client";
import { WorkspaceSkeleton } from "../../_components/Skeleton";
import { useToast } from "../../_components/ToastProvider";
import { formatBridgeTrigger } from "../../_components/ui-labels";
import { useWorkspace } from "../../_components/WorkspaceContext";

type BridgeTrigger =
  | "LOW_INVENTORY"
  | "MATERIAL_EXHAUSTED"
  | "LEVEL_BELOW_FLOOR"
  | "ANOMALOUS_PROFILE"
  | "UNCOVERED_TOPIC";

interface BridgeOverviewPayload {
  requests: Array<{
    prompt_id: string;
    trigger: BridgeTrigger;
    scope: string;
    status: "open" | "imported" | "dismissed";
    created_at: number;
    expires_at: number;
  }>;
  detectedGaps: Array<{ trigger: BridgeTrigger; scope: string; reason: string }>;
  inventoryHealth: Array<{
    subskill_id: string;
    unseen_count: number;
    status: "LOW_INVENTORY" | "MATERIAL_EXHAUSTED";
  }>;
  flaggedItems: Array<{ itemId: string; reason: string; createdAt: number }>;
}

interface CompilePayload {
  request: { prompt_id: string; trigger: BridgeTrigger; scope: string };
  prompt: string;
  estimated_tokens: number;
  reusedOpenRequest: boolean;
}

interface DiffPreviewDto {
  added_nodes: string[];
  added_edges: Array<{ from_prereq_id: string; to_node_id: string }>;
  added_items: string[];
  added_cards: string[];
  added_plan_hints: Array<{
    id: string;
    subskill_id: string;
    priority_multiplier: number;
    expires_at: number;
    reason: string;
  }>;
}

export default function BridgeHubPage() {
  const { authLoading, skillNameMap, bridgeCache, setBridgeCache, refreshCatalog } = useWorkspace();
  const { pushToast } = useToast();

  const [data, setData] = useState<BridgeOverviewPayload | null>(
    (bridgeCache as BridgeOverviewPayload | null) ?? null,
  );
  const [topicQuery, setTopicQuery] = useState("");
  const [compiled, setCompiled] = useState<CompilePayload | null>(null);
  const [bundleText, setBundleText] = useState("");
  const [diffPreview, setDiffPreview] = useState<{
    sourceText: string;
    diff: DiffPreviewDto;
  } | null>(null);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [showRawPrompt, setShowRawPrompt] = useState(false);
  const [busy, setBusy] = useState(false);

  const refreshBridge = useCallback(async () => {
    const res = await apiFetch<BridgeOverviewPayload>("/api/bridge");
    if (res.ok && res.data) {
      setData(res.data);
      setBridgeCache(res.data);
    }
  }, [setBridgeCache]);

  useEffect(() => {
    void refreshBridge();
  }, [refreshBridge]);

  async function handleGenerate(params: {
    trigger?: BridgeTrigger;
    scope?: string;
    topicQuery?: string;
  }): Promise<void> {
    setBusy(true);
    const res = await apiFetch<CompilePayload>("/api/bridge/compile", {
      method: "POST",
      body: params,
    });
    setBusy(false);
    if (!res.ok || !res.data) {
      pushToast({
        title: "Could not build prompt",
        description: res.error ?? "Please try again.",
        tone: "error",
      });
      return;
    }
    setCompiled(res.data);
    pushToast({
      title: "Prompt ready",
      description: "Copy it into ChatGPT or Claude, then paste the JSON reply in Step 3.",
      tone: "success",
    });
    void refreshBridge();
  }

  async function handleCopyPrompt(): Promise<boolean> {
    if (!compiled) return false;
    try {
      await navigator.clipboard.writeText(compiled.prompt);
      pushToast({ title: "Prompt copied to clipboard", tone: "success" });
      return true;
    } catch {
      pushToast({
        title: "Could not access clipboard",
        description: "Expand the prompt preview below to copy manually.",
        tone: "error",
      });
      setShowRawPrompt(true);
      return false;
    }
  }

  async function handleCopyAndOpen(url: string, name: string): Promise<void> {
    const copied = await handleCopyPrompt();
    if (copied) {
      window.open(url, "_blank", "noopener,noreferrer");
      pushToast({
        title: `Opened ${name}`,
        description: "Paste with Cmd/Ctrl+V, then bring the JSON response back here.",
        tone: "info",
      });
    }
  }

  async function handlePasteClipboard(): Promise<void> {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        pushToast({ title: "Clipboard is empty", tone: "info" });
        return;
      }
      setBundleText(text);
      setImportErrors([]);
      setDiffPreview(null);
      pushToast({ title: "Pasted response from clipboard", tone: "success" });
    } catch {
      pushToast({
        title: "Clipboard permission blocked",
        description: "Paste directly into the box with Cmd/Ctrl+V.",
        tone: "error",
      });
    }
  }

  async function handlePreviewImport(): Promise<void> {
    if (!bundleText.trim()) return;
    setBusy(true);
    setImportErrors([]);
    const res = await apiFetch<{
      ok?: boolean;
      diffPreview?: DiffPreviewDto;
      errors?: string[];
      error?: string;
    }>("/api/bridge/import", {
      method: "POST",
      body: {
        mode: "dry_run",
        bundleJson: bundleText,
      },
    });
    setBusy(false);

    if (!res.ok || !res.data?.diffPreview) {
      setDiffPreview(null);
      setImportErrors(
        res.data?.errors ?? [res.error ?? "Response did not match the expected format."],
      );
      return;
    }
    setDiffPreview({ sourceText: bundleText, diff: res.data.diffPreview });
    pushToast({
      title: "Preview ready",
      description: "Review the additions below and click Import into Workspace.",
      tone: "success",
    });
  }

  async function handleCommitImport(): Promise<void> {
    if (!diffPreview) return;
    setBusy(true);
    const res = await apiFetch<{ ok?: boolean; diffPreview?: DiffPreviewDto }>(
      "/api/bridge/import",
      {
        method: "POST",
        body: {
          mode: "commit",
          bundleJson: diffPreview.sourceText,
          clientEventId: makeClientEventId("bridge-import"),
        },
      },
    );
    setBusy(false);

    if (!res.ok) {
      pushToast({ title: res.error ?? "Import failed", tone: "error" });
      return;
    }
    const total =
      diffPreview.diff.added_items.length +
      diffPreview.diff.added_cards.length +
      diffPreview.diff.added_nodes.length;
    setBundleText("");
    setDiffPreview(null);
    setImportErrors([]);
    pushToast({
      title: `Imported ${total} new item(s) into your workspace`,
      description: "They're private to your account and ready in your practice plan.",
      tone: "reward",
    });
    await Promise.all([refreshBridge(), refreshCatalog()]);
  }

  function handleCustomTopicSubmit(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    if (!topicQuery.trim()) return;
    void handleGenerate({ topicQuery: topicQuery.trim() });
  }

  if (authLoading || !data) {
    return <WorkspaceSkeleton />;
  }

  const openStep2 = Boolean(compiled);
  const canCommit = Boolean(diffPreview && diffPreview.sourceText === bundleText && !busy);

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <ArrowLeftRight size={19} strokeWidth={1.75} className="text-ink" />
          <h1 className="text-2xl font-semibold tracking-tight m-0 text-ink">
            Custom Packs (Bring Your AI)
          </h1>
        </div>
        <p className="text-sm text-muted m-0">
          Use ChatGPT, Claude, or any assistant you already pay for to generate fresh problems and
          flashcards tailored to your exact weak spots — with zero API keys required.
        </p>
      </div>

      {/* Step 1: Pick a Topic or Suggestion */}
      <section className="cadence-card p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <span className="w-6 h-6 rounded-full inline-flex items-center justify-center text-xs font-bold bg-brand text-white">
            1
          </span>
          <h2 className="text-base font-semibold m-0 text-ink">Choose what to generate</h2>
        </div>

        {data.detectedGaps.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {data.detectedGaps.slice(0, 4).map((gap) => (
              <button
                key={`${gap.trigger}-${gap.scope}`}
                type="button"
                disabled={busy}
                onClick={() => void handleGenerate({ trigger: gap.trigger, scope: gap.scope })}
                className="text-left p-3.5 rounded-lg border border-hairline bg-surface hover:border-hairline-strong cursor-pointer transition-colors space-y-1"
              >
                <div className="text-xs font-semibold text-accent">
                  {formatBridgeTrigger(gap.trigger)}
                </div>
                <div className="text-sm font-medium text-ink">
                  {skillNameMap.get(gap.scope) ?? gap.scope}
                </div>
                <div className="text-xs text-muted">{gap.reason}</div>
              </button>
            ))}
          </div>
        )}

        <form onSubmit={handleCustomTopicSubmit} className="flex flex-wrap gap-2">
          <label htmlFor="bridge-topic" className="sr-only">
            Custom topic
          </label>
          <input
            id="bridge-topic"
            type="text"
            value={topicQuery}
            onChange={(e) => setTopicQuery(e.target.value)}
            placeholder="Or enter any topic, e.g. monotonic stacks, MVCC isolation, Raft..."
            className="cadence-input flex-1 min-w-56"
          />
          <button
            type="submit"
            disabled={busy || !topicQuery.trim()}
            className="cadence-btn-primary px-4 py-2 text-sm inline-flex items-center gap-1.5"
          >
            Build Prompt
            <ArrowRight size={14} />
          </button>
        </form>
      </section>

      {/* Step 2: Send to ChatGPT or Claude */}
      <section className={`cadence-card p-5 space-y-4 ${openStep2 ? "opacity-100" : "opacity-70"}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span
              className={`w-6 h-6 rounded-full inline-flex items-center justify-center text-xs font-bold ${
                openStep2 ? "bg-brand text-white" : "bg-subtle text-muted"
              }`}
            >
              2
            </span>
            <h2 className="text-base font-semibold m-0 text-ink">
              Copy &amp; open in your AI assistant
            </h2>
          </div>
          {compiled && (
            <span className="cadence-badge cadence-badge-neutral font-mono-tabular">
              ~{compiled.estimated_tokens} tokens
            </span>
          )}
        </div>

        <p className="text-sm text-muted m-0">
          Your email, name, and account ID are automatically stripped. Only anonymous skill levels
          go into the prompt.
        </p>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!compiled}
            onClick={() => void handleCopyPrompt()}
            className="cadence-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <Copy size={14} strokeWidth={1.75} />
            Copy Prompt
          </button>
          <button
            type="button"
            disabled={!compiled}
            onClick={() => void handleCopyAndOpen("https://chatgpt.com/", "ChatGPT")}
            className="cadence-btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
          >
            Copy &amp; Open in ChatGPT
            <ExternalLink size={13} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            disabled={!compiled}
            onClick={() => void handleCopyAndOpen("https://claude.ai/new", "Claude")}
            className="cadence-btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
          >
            Copy &amp; Open in Claude
            <ExternalLink size={13} strokeWidth={1.75} />
          </button>
        </div>

        {compiled && (
          <div>
            <button
              type="button"
              onClick={() => setShowRawPrompt((v) => !v)}
              className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink bg-transparent border-0 cursor-pointer p-0"
            >
              <Wrench size={12} />
              {showRawPrompt ? "Hide generated prompt" : "Inspect generated prompt"}
              {showRawPrompt ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
            {showRawPrompt && (
              <pre className="mt-2 p-3.5 rounded-lg border border-hairline bg-canvas text-xs font-mono-tabular overflow-x-auto max-h-64 whitespace-pre-wrap text-ink">
                {compiled.prompt}
              </pre>
            )}
          </div>
        )}
      </section>

      {/* Step 3: Paste & Preview Diff Cards */}
      <section className="cadence-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span
              className={`w-6 h-6 rounded-full inline-flex items-center justify-center text-xs font-bold ${
                bundleText.trim() ? "bg-brand text-white" : "bg-subtle text-muted"
              }`}
            >
              3
            </span>
            <h2 className="text-base font-semibold m-0 text-ink">Paste response &amp; import</h2>
          </div>
          <button
            type="button"
            onClick={() => void handlePasteClipboard()}
            className="cadence-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
          >
            <ClipboardPaste size={13} strokeWidth={1.75} />
            Paste from Clipboard
          </button>
        </div>

        <label htmlFor="bridge-json" className="sr-only">
          AI JSON response
        </label>
        <textarea
          id="bridge-json"
          rows={6}
          value={bundleText}
          onChange={(e) => {
            setBundleText(e.target.value);
            setDiffPreview(null);
            setImportErrors([]);
          }}
          placeholder='Paste the JSON block from ChatGPT or Claude here (starts with { "prompt_id": ... })'
          className="cadence-input font-mono-tabular text-xs"
        />

        {importErrors.length > 0 && (
          <div
            role="alert"
            className="p-3.5 rounded-lg border border-weak bg-weak-soft text-weak text-xs space-y-1"
          >
            <div className="font-semibold">Couldn&apos;t validate this response:</div>
            <ul className="m-0 pl-4 space-y-0.5">
              {importErrors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          </div>
        )}

        {diffPreview && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: "New Problems", count: diffPreview.diff.added_items.length },
                { label: "Flashcards", count: diffPreview.diff.added_cards.length },
                { label: "New Topics", count: diffPreview.diff.added_nodes.length },
                { label: "Plan Boosts", count: diffPreview.diff.added_plan_hints.length },
              ].map((card) => (
                <div
                  key={card.label}
                  className="p-3 rounded-lg border border-confirmed bg-confirmed-soft text-center"
                >
                  <div className="text-xl font-bold font-mono-tabular text-confirmed">
                    +{card.count}
                  </div>
                  <div className="text-xs font-medium text-ink">{card.label}</div>
                </div>
              ))}
            </div>

            {(diffPreview.diff.added_items.length > 0 ||
              diffPreview.diff.added_cards.length > 0 ||
              diffPreview.diff.added_nodes.length > 0) && (
              <div className="cadence-surface-panel p-3.5 space-y-2 text-xs">
                <div className="font-semibold text-ink">Validated items ready to import</div>
                <div className="flex flex-wrap gap-1.5">
                  {diffPreview.diff.added_items.map((id) => (
                    <span key={id} className="cadence-badge cadence-badge-brand font-mono-tabular">
                      {id}
                    </span>
                  ))}
                  {diffPreview.diff.added_cards.map((id) => (
                    <span
                      key={id}
                      className="cadence-badge cadence-badge-confirmed font-mono-tabular"
                    >
                      {id}
                    </span>
                  ))}
                  {diffPreview.diff.added_nodes.map((id) => (
                    <span
                      key={id}
                      className="cadence-badge cadence-badge-neutral font-mono-tabular"
                    >
                      {id}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy || !bundleText.trim()}
            onClick={() => void handlePreviewImport()}
            className="cadence-btn-secondary px-4 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <CheckCircle2 size={14} strokeWidth={1.75} />
            Validate &amp; Preview
          </button>
          <button
            type="button"
            disabled={!canCommit}
            onClick={() => void handleCommitImport()}
            className="cadence-btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5"
          >
            <Upload size={14} strokeWidth={1.75} />
            Import into Workspace
          </button>
        </div>
      </section>
    </div>
  );
}
