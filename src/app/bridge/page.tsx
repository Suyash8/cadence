"use client";

import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { apiFetch, makeClientEventId } from "../_components/api-client";
import { AppShell } from "../_components/AppShell";
import { CopyButton } from "../_components/CopyButton";

type BridgeTrigger =
  | "LOW_INVENTORY"
  | "MATERIAL_EXHAUSTED"
  | "LEVEL_BELOW_FLOOR"
  | "ANOMALOUS_PROFILE"
  | "UNCOVERED_TOPIC";

interface BridgeRequestDto {
  prompt_id: string;
  trigger: BridgeTrigger;
  scope: string;
  status: "open" | "imported" | "dismissed";
  created_at: number;
  expires_at: number;
  dismissed_at: number | null;
}

interface DetectedGapDto {
  trigger: BridgeTrigger;
  scope: string;
  reason: string;
}

interface InventoryHealthDto {
  subskill_id: string;
  unseen_count: number;
  status: "LOW_INVENTORY" | "MATERIAL_EXHAUSTED";
  detected_at: number;
}

interface BridgeOverviewPayload {
  requests: BridgeRequestDto[];
  detectedGaps: DetectedGapDto[];
  inventoryHealth: InventoryHealthDto[];
  flaggedItems: Array<{ itemId: string; reason: string; createdAt: number }>;
}

interface CompilePromptPayload {
  request: BridgeRequestDto;
  prompt: string;
  estimated_tokens: number;
  reusedOpenRequest: boolean;
}

interface BundleDiffPreviewDto {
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

interface DryRunPayload {
  ok: true;
  diffPreview: BundleDiffPreviewDto;
}

interface CommitBundlePayload {
  ok: true;
  duplicate: boolean;
  diffPreview: BundleDiffPreviewDto;
}

interface CatalogBridgeItemsPayload {
  items: Array<{ id: string; title: string; domain: string }>;
}

function formatEpochDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export default function BridgeHubPage() {
  const [data, setData] = useState<BridgeOverviewPayload | null>(null);
  const [catalogItems, setCatalogItems] = useState<Array<{ id: string; title: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Prompt Compiler state
  const [topicQuery, setTopicQuery] = useState("");
  const [manualTrigger, setManualTrigger] = useState<BridgeTrigger>("UNCOVERED_TOPIC");
  const [manualScope, setManualScope] = useState("");
  const [compiled, setCompiled] = useState<CompilePromptPayload | null>(null);

  // Bundle Importer state
  const [bundleJsonText, setBundleJsonText] = useState("");
  const [dryRunPreview, setDryRunPreview] = useState<{
    sourceText: string;
    diff: BundleDiffPreviewDto;
  } | null>(null);
  const [importErrors, setImportErrors] = useState<string[]>([]);

  // Flag item form state
  const [flagItemId, setFlagItemId] = useState("");
  const [flagReason, setFlagReason] = useState("");

  const refreshBridge = useCallback(async (): Promise<void> => {
    const [bridgeRes, catRes] = await Promise.all([
      apiFetch<BridgeOverviewPayload>("/api/bridge"),
      apiFetch<CatalogBridgeItemsPayload>("/api/catalog"),
    ]);
    if (bridgeRes.ok && bridgeRes.data) {
      setData(bridgeRes.data);
    } else {
      setError(bridgeRes.error ?? "Failed to load Prompt-Bridge status.");
    }
    if (catRes.ok && catRes.data) {
      const items = catRes.data.items.map((it) => ({ id: it.id, title: it.title }));
      setCatalogItems(items);
      if (items[0]) {
        setFlagItemId((prev) => prev || items[0]!.id);
      }
    }
  }, []);

  useEffect(() => {
    void refreshBridge();
  }, [refreshBridge]);

  async function handleCompile(params: {
    trigger?: BridgeTrigger;
    scope?: string;
    topicQuery?: string;
  }): Promise<void> {
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    const res = await apiFetch<CompilePromptPayload>("/api/bridge/compile", {
      method: "POST",
      body: params,
    });
    setBusy(false);

    if (!res.ok || !res.data) {
      setError(res.error ?? "Failed to compile Prompt-Bridge request.");
      return;
    }

    setCompiled(res.data);
    setStatusMessage(
      `${res.data.reusedOpenRequest ? "Reused open" : "Created"} prompt request ${res.data.request.prompt_id} (~${res.data.estimated_tokens} tokens).`,
    );
    await refreshBridge();
  }

  async function handleCompileFormSubmit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    const payload: { trigger?: BridgeTrigger; scope?: string; topicQuery?: string } = {};
    if (topicQuery.trim()) {
      payload.topicQuery = topicQuery.trim();
    } else {
      payload.trigger = manualTrigger;
      if (manualScope.trim()) {
        payload.scope = manualScope.trim();
      }
    }
    await handleCompile(payload);
  }

  async function handleDismiss(promptId: string): Promise<void> {
    setBusy(true);
    setError(null);
    const res = await apiFetch("/api/bridge", {
      method: "POST",
      body: { action: "dismiss", promptId },
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error ?? "Failed to dismiss bridge request.");
      return;
    }
    setStatusMessage(`Dismissed request ${promptId} (7-day cooldown started).`);
    await refreshBridge();
  }

  async function handleDryRun(): Promise<void> {
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    setImportErrors([]);
    setDryRunPreview(null);

    const res = await apiFetch<DryRunPayload>("/api/bridge/import", {
      method: "POST",
      body: { mode: "dry_run", payloadJson: bundleJsonText },
    });
    setBusy(false);

    if (!res.ok || !res.data) {
      setImportErrors(
        res.errors.length > 0 ? res.errors : [res.error ?? "Bundle validation failed."],
      );
      return;
    }

    setDryRunPreview({
      sourceText: bundleJsonText,
      diff: res.data.diffPreview,
    });
    setStatusMessage("Dry-run validation passed. Inspect diff preview and confirm commit.");
  }

  async function handleCommitImport(): Promise<void> {
    if (!dryRunPreview || dryRunPreview.sourceText !== bundleJsonText) return;
    setBusy(true);
    setError(null);
    setStatusMessage(null);
    setImportErrors([]);

    const res = await apiFetch<CommitBundlePayload>("/api/bridge/import", {
      method: "POST",
      body: {
        mode: "commit",
        payloadJson: bundleJsonText,
        clientEventId: makeClientEventId("bridge-import"),
      },
    });
    setBusy(false);

    if (!res.ok || !res.data) {
      setImportErrors(
        res.errors.length > 0 ? res.errors : [res.error ?? "Failed to commit content bundle."],
      );
      return;
    }

    const d = res.data.diffPreview;
    setDryRunPreview(null);
    setBundleJsonText("");
    setStatusMessage(
      `Committed content bundle: +${d.added_nodes.length} nodes (UNVERIFIED), +${d.added_edges.length} edges, +${d.added_items.length} items, +${d.added_cards.length} cards, +${d.added_plan_hints.length} hints.`,
    );
    await refreshBridge();
  }

  function handleFileUpload(e: ChangeEvent<HTMLInputElement>): void {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setBundleJsonText(reader.result);
        setDryRunPreview(null);
        setImportErrors([]);
      }
    };
    reader.readAsText(file);
  }

  async function handleFlagSubmit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!flagItemId.trim() || !flagReason.trim()) return;
    setBusy(true);
    setError(null);
    const res = await apiFetch("/api/content/flag", {
      method: "POST",
      body: { itemId: flagItemId.trim(), reason: flagReason.trim() },
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error ?? "Failed to flag item.");
      return;
    }
    setFlagReason("");
    setStatusMessage(`Flagged item ${flagItemId.trim()} and excluded it from IRT/practice banks.`);
    await refreshBridge();
  }

  const canConfirmCommit = Boolean(
    dryRunPreview && dryRunPreview.sourceText === bundleJsonText && !busy,
  );

  return (
    <AppShell>
      {() => (
        <div className="space-y-6">
          <div>
            <h1 className="text-xl font-semibold m-0">Content & Prompt-Bridge Hub</h1>
            <p className="text-xs mt-0.5 mb-0" style={{ color: "var(--text-muted)" }}>
              Zero backend LLM calls. Export anonymized telemetry + JSON Schema to any external AI,
              preview validated diffs, commit into isolated per-user tables, and review flagged
              items.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="cadence-card p-3 text-xs"
              style={{ color: "var(--status-weak)" }}
            >
              {error}
            </div>
          )}
          {statusMessage && (
            <div
              role="status"
              aria-live="polite"
              className="cadence-card p-3 text-xs"
              style={{ color: "var(--status-confirmed)" }}
            >
              {statusMessage}
            </div>
          )}

          {!data ? (
            <div className="cadence-card p-4 text-sm" style={{ color: "var(--text-muted)" }}>
              Loading Prompt-Bridge status & inventory health...
            </div>
          ) : (
            <>
              {/* Inventory Health & Detected Gaps */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <section className="cadence-card p-4 space-y-3">
                  <h2 id="inv-health-caption" className="text-sm font-semibold m-0">
                    7-Day Plan Inventory Health ({data.inventoryHealth.length} alerts)
                  </h2>
                  {data.inventoryHealth.length === 0 ? (
                    <p className="text-xs m-0" style={{ color: "var(--status-confirmed)" }}>
                      HEALTHY — All sub-skills scheduled within 7 days have &gt;= 2 unseen items.
                    </p>
                  ) : (
                    <div
                      tabIndex={0}
                      role="region"
                      aria-labelledby="inv-health-caption"
                      className="cadence-table-wrap border rounded max-h-60"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr
                            className="border-b"
                            style={{
                              borderColor: "var(--border-subtle)",
                              color: "var(--text-muted)",
                            }}
                          >
                            <th scope="col" className="py-1.5 px-2.5">
                              Sub-Skill
                            </th>
                            <th scope="col" className="py-1.5 px-2.5">
                              Unseen
                            </th>
                            <th scope="col" className="py-1.5 px-2.5">
                              Status
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.inventoryHealth.map((row) => (
                            <tr
                              key={row.subskill_id}
                              className="border-b last:border-b-0"
                              style={{ borderColor: "var(--border-subtle)" }}
                            >
                              <th scope="row" className="py-1.5 px-2.5 font-mono-tabular">
                                {row.subskill_id}
                              </th>
                              <td className="py-1.5 px-2.5 font-mono-tabular">
                                {row.unseen_count}
                              </td>
                              <td
                                className="py-1.5 px-2.5 font-mono-tabular font-semibold"
                                style={{
                                  color:
                                    row.status === "MATERIAL_EXHAUSTED"
                                      ? "var(--status-weak)"
                                      : "var(--status-provisional)",
                                }}
                              >
                                {row.status}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                <section className="cadence-card p-4 space-y-3">
                  <h2 className="text-sm font-semibold m-0">
                    Deterministic Bridge Triggers ({data.detectedGaps.length})
                  </h2>
                  {data.detectedGaps.length === 0 ? (
                    <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
                      No active inventory, floor, or profile anomalies detected right now.
                    </p>
                  ) : (
                    <ul className="space-y-2 list-none m-0 p-0 text-xs max-h-60 overflow-y-auto">
                      {data.detectedGaps.map((gap) => (
                        <li
                          key={`${gap.trigger}:${gap.scope}`}
                          className="p-2.5 rounded border flex flex-wrap items-center justify-between gap-2"
                          style={{
                            backgroundColor: "var(--bg-canvas)",
                            borderColor: "var(--border-subtle)",
                          }}
                        >
                          <div>
                            <div className="font-mono-tabular font-semibold">
                              {gap.trigger} · {gap.scope}
                            </div>
                            <div style={{ color: "var(--text-muted)" }}>{gap.reason}</div>
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleCompile({ trigger: gap.trigger, scope: gap.scope })
                            }
                            className="px-2.5 py-1 rounded font-semibold cursor-pointer"
                            style={{
                              backgroundColor: "var(--brand-fill)",
                              color: "var(--brand-fill-ink)",
                            }}
                          >
                            Compile Prompt
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              {/* Prompt Compiler */}
              <section className="cadence-card p-4 space-y-4">
                <div>
                  <h2 className="text-sm font-semibold m-0">Prompt Compiler (Zero PII)</h2>
                  <p className="text-xs mt-0.5 mb-0" style={{ color: "var(--text-muted)" }}>
                    Request an uncovered topic or select a trigger manually to emit a copyable
                    prompt with an active one-time `prompt_id` nonce and Zod-derived JSON Schema.
                  </p>
                </div>

                <form
                  onSubmit={handleCompileFormSubmit}
                  className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs items-end"
                >
                  <div className="md:col-span-5">
                    <label htmlFor="bridge-topic-query" className="block mb-1 font-medium">
                      Uncovered Topic Request (optional)
                    </label>
                    <input
                      id="bridge-topic-query"
                      type="text"
                      data-cadence-search="true"
                      placeholder="e.g. segment trees, raft consensus (/)..."
                      value={topicQuery}
                      onChange={(e) => setTopicQuery(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    />
                  </div>

                  <div className="md:col-span-3">
                    <label htmlFor="bridge-trigger" className="block mb-1 font-medium">
                      Trigger (if no topic)
                    </label>
                    <select
                      id="bridge-trigger"
                      value={manualTrigger}
                      disabled={Boolean(topicQuery.trim())}
                      onChange={(e) => setManualTrigger(e.target.value as BridgeTrigger)}
                      className="w-full px-2.5 py-1.5 rounded border font-mono-tabular"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <option value="UNCOVERED_TOPIC">UNCOVERED_TOPIC</option>
                      <option value="LOW_INVENTORY">LOW_INVENTORY</option>
                      <option value="MATERIAL_EXHAUSTED">MATERIAL_EXHAUSTED</option>
                      <option value="LEVEL_BELOW_FLOOR">LEVEL_BELOW_FLOOR</option>
                      <option value="ANOMALOUS_PROFILE">ANOMALOUS_PROFILE</option>
                    </select>
                  </div>

                  <div className="md:col-span-2">
                    <label htmlFor="bridge-scope" className="block mb-1 font-medium">
                      Scope (optional)
                    </label>
                    <input
                      id="bridge-scope"
                      type="text"
                      disabled={Boolean(topicQuery.trim())}
                      placeholder="e.g. dp.knapsack"
                      value={manualScope}
                      onChange={(e) => setManualScope(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded border font-mono-tabular"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-subtle)",
                      }}
                    />
                  </div>

                  <div className="md:col-span-2">
                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full px-3 py-1.5 rounded font-semibold cursor-pointer"
                      style={{
                        backgroundColor: "var(--brand-fill)",
                        color: "var(--brand-fill-ink)",
                      }}
                    >
                      Compile Prompt
                    </button>
                  </div>
                </form>

                {compiled && (
                  <div
                    className="p-3 rounded border space-y-2 text-xs"
                    style={{
                      backgroundColor: "var(--bg-canvas)",
                      borderColor: "var(--border-subtle)",
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-mono-tabular">
                        <strong>prompt_id:</strong> {compiled.request.prompt_id} ·{" "}
                        {compiled.request.trigger} ({compiled.request.scope}) · ~
                        {compiled.estimated_tokens} tokens
                      </div>
                      <CopyButton
                        text={compiled.prompt}
                        label="Copy Compiled Prompt"
                        ariaLabel="Copy compiled Prompt-Bridge prompt to clipboard"
                      />
                    </div>
                    <pre
                      className="m-0 p-2.5 rounded border overflow-x-auto max-h-72 font-mono-tabular text-[11px] whitespace-pre-wrap"
                      style={{
                        backgroundColor: "var(--bg-surface)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      {compiled.prompt}
                    </pre>
                  </div>
                )}
              </section>

              {/* Importer with Dry-Run Diff Preview */}
              <section className="cadence-card p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold m-0">
                      Content Bundle Importer & Dry-Run Diff Preview
                    </h2>
                    <p className="text-xs mt-0.5 mb-0" style={{ color: "var(--text-muted)" }}>
                      Validates Zod schema, prompt_id nonce, DAG acyclicity, HTTPS host allowlist,
                      caps (&lt;=40 items, &lt;=10 nodes, &lt;=100KB), and blocks skill-state
                      mutations.
                    </p>
                  </div>
                  <label
                    className="text-xs cursor-pointer px-2.5 py-1 rounded border"
                    style={{ borderColor: "var(--border-subtle)" }}
                  >
                    <span>Load .json File</span>
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={handleFileUpload}
                      className="sr-only"
                    />
                  </label>
                </div>

                <textarea
                  rows={8}
                  aria-label="Content bundle JSON payload"
                  placeholder='Paste validated CadenceContentBundle JSON here (matching an open "prompt_id")...'
                  value={bundleJsonText}
                  onChange={(e) => {
                    setBundleJsonText(e.target.value);
                    setDryRunPreview(null);
                    setImportErrors([]);
                  }}
                  className="w-full p-2.5 rounded border font-mono-tabular text-xs"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-ink)",
                  }}
                />

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    disabled={busy || !bundleJsonText.trim()}
                    onClick={() => void handleDryRun()}
                    className="px-3.5 py-1.5 rounded border font-semibold cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-ink)",
                    }}
                  >
                    Validate & Dry-Run Diff Preview
                  </button>

                  <button
                    type="button"
                    disabled={!canConfirmCommit}
                    onClick={() => void handleCommitImport()}
                    className="px-3.5 py-1.5 rounded font-semibold cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: "var(--brand-fill)",
                      color: "var(--brand-fill-ink)",
                    }}
                  >
                    Confirm & Commit Bundle
                  </button>
                </div>

                {importErrors.length > 0 && (
                  <div
                    role="alert"
                    className="p-3 rounded border space-y-1 text-xs"
                    style={{
                      backgroundColor: "var(--bg-canvas)",
                      borderColor: "var(--status-weak)",
                      color: "var(--status-weak)",
                    }}
                  >
                    <div className="font-semibold">Validation Errors ({importErrors.length}):</div>
                    <ul className="m-0 pl-4 font-mono-tabular">
                      {importErrors.map((err, i) => (
                        <li key={i}>{err}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {dryRunPreview && (
                  <div
                    className="p-3 rounded border space-y-2 text-xs"
                    style={{
                      backgroundColor: "var(--bg-canvas)",
                      borderColor: "var(--status-confirmed)",
                    }}
                  >
                    <div
                      className="font-semibold font-mono-tabular"
                      style={{ color: "var(--status-confirmed)" }}
                    >
                      DRY-RUN DIFF PREVIEW (Valid — Ready to Commit)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 font-mono-tabular">
                      <div>
                        <div className="font-semibold">
                          Added Nodes ({dryRunPreview.diff.added_nodes.length})
                        </div>
                        {dryRunPreview.diff.added_nodes.length === 0 ? (
                          <span style={{ color: "var(--text-muted)" }}>None</span>
                        ) : (
                          <ul className="m-0 pl-4">
                            {dryRunPreview.diff.added_nodes.map((id) => (
                              <li key={id}>{id} (starts UNVERIFIED)</li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div>
                        <div className="font-semibold">
                          Added Edges ({dryRunPreview.diff.added_edges.length})
                        </div>
                        {dryRunPreview.diff.added_edges.length === 0 ? (
                          <span style={{ color: "var(--text-muted)" }}>None</span>
                        ) : (
                          <ul className="m-0 pl-4">
                            {dryRunPreview.diff.added_edges.map((ed, idx) => (
                              <li key={idx}>
                                {ed.from_prereq_id} -&gt; {ed.to_node_id}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div>
                        <div className="font-semibold">
                          Added Items / Cards ({dryRunPreview.diff.added_items.length} items,{" "}
                          {dryRunPreview.diff.added_cards.length} cards)
                        </div>
                        {dryRunPreview.diff.added_items.length +
                          dryRunPreview.diff.added_cards.length ===
                        0 ? (
                          <span style={{ color: "var(--text-muted)" }}>None</span>
                        ) : (
                          <ul className="m-0 pl-4">
                            {dryRunPreview.diff.added_items.map((id) => (
                              <li key={id}>item: {id}</li>
                            ))}
                            {dryRunPreview.diff.added_cards.map((id) => (
                              <li key={id}>card: {id}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>

                    {dryRunPreview.diff.added_plan_hints.length > 0 && (
                      <div className="font-mono-tabular">
                        <div className="font-semibold">
                          Plan Hints ({dryRunPreview.diff.added_plan_hints.length})
                        </div>
                        <ul className="m-0 pl-4">
                          {dryRunPreview.diff.added_plan_hints.map((h) => (
                            <li key={h.id}>
                              {h.subskill_id}: x{h.priority_multiplier} until{" "}
                              {formatEpochDate(h.expires_at)} ({h.reason})
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Bridge Requests History & Flagged Items Queue */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <section className="cadence-card p-4 space-y-3">
                  <h2 id="requests-caption" className="text-sm font-semibold m-0">
                    Bridge Requests ({data.requests.length})
                  </h2>
                  {data.requests.length === 0 ? (
                    <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
                      No bridge requests compiled yet.
                    </p>
                  ) : (
                    <div
                      tabIndex={0}
                      role="region"
                      aria-labelledby="requests-caption"
                      className="cadence-table-wrap border rounded max-h-64"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr
                            className="border-b"
                            style={{
                              borderColor: "var(--border-subtle)",
                              color: "var(--text-muted)",
                            }}
                          >
                            <th scope="col" className="py-1.5 px-2.5">
                              Prompt ID
                            </th>
                            <th scope="col" className="py-1.5 px-2.5">
                              Trigger / Scope
                            </th>
                            <th scope="col" className="py-1.5 px-2.5">
                              Status
                            </th>
                            <th scope="col" className="py-1.5 px-2.5">
                              Action
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.requests.map((r) => (
                            <tr
                              key={r.prompt_id}
                              className="border-b last:border-b-0"
                              style={{ borderColor: "var(--border-subtle)" }}
                            >
                              <th scope="row" className="py-1.5 px-2.5 font-mono-tabular">
                                {r.prompt_id}
                              </th>
                              <td className="py-1.5 px-2.5 font-mono-tabular">
                                {r.trigger} · {r.scope}
                              </td>
                              <td
                                className="py-1.5 px-2.5 font-mono-tabular font-semibold uppercase"
                                style={{
                                  color:
                                    r.status === "imported"
                                      ? "var(--status-confirmed)"
                                      : r.status === "open"
                                        ? "var(--status-provisional)"
                                        : "var(--text-muted)",
                                }}
                              >
                                {r.status}
                              </td>
                              <td className="py-1.5 px-2.5">
                                {r.status === "open" ? (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleDismiss(r.prompt_id)}
                                    className="px-2 py-0.5 text-[11px] rounded border cursor-pointer"
                                    style={{ borderColor: "var(--border-subtle)" }}
                                  >
                                    Dismiss
                                  </button>
                                ) : (
                                  <span style={{ color: "var(--text-muted)" }}>—</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                <section className="cadence-card p-4 space-y-3">
                  <h2 className="text-sm font-semibold m-0">
                    Answer-Key Safety & Flagged Items ({data.flaggedItems.length})
                  </h2>

                  <form onSubmit={handleFlagSubmit} className="space-y-2 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label htmlFor="flag-item-select" className="block mb-1 font-medium">
                          Item ID
                        </label>
                        <select
                          id="flag-item-select"
                          value={flagItemId}
                          onChange={(e) => setFlagItemId(e.target.value)}
                          className="w-full px-2 py-1.5 rounded border font-mono-tabular"
                          style={{
                            backgroundColor: "var(--bg-canvas)",
                            borderColor: "var(--border-subtle)",
                          }}
                        >
                          {catalogItems.slice(0, 120).map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.id} — {it.title}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="flag-reason-input" className="block mb-1 font-medium">
                          Reason
                        </label>
                        <input
                          id="flag-reason-input"
                          type="text"
                          placeholder="e.g. broken URL or wrong key"
                          value={flagReason}
                          onChange={(e) => setFlagReason(e.target.value)}
                          className="w-full px-2 py-1.5 rounded border"
                          style={{
                            backgroundColor: "var(--bg-canvas)",
                            borderColor: "var(--border-subtle)",
                          }}
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={busy || !flagItemId || !flagReason.trim()}
                      className="px-3 py-1 rounded border font-medium cursor-pointer"
                      style={{
                        borderColor: "var(--status-weak)",
                        color: "var(--status-weak)",
                      }}
                    >
                      Flag & Exclude Item
                    </button>
                  </form>

                  {data.flaggedItems.length === 0 ? (
                    <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
                      No flagged items in queue.
                    </p>
                  ) : (
                    <ul className="space-y-1.5 list-none m-0 p-0 text-xs font-mono-tabular max-h-40 overflow-y-auto">
                      {data.flaggedItems.map((f) => (
                        <li
                          key={f.itemId}
                          className="p-2 rounded border"
                          style={{
                            backgroundColor: "var(--bg-canvas)",
                            borderColor: "var(--border-subtle)",
                          }}
                        >
                          <strong>{f.itemId}</strong> — {f.reason} ({formatEpochDate(f.createdAt)})
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </>
          )}
        </div>
      )}
    </AppShell>
  );
}
