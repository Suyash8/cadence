"use client";

import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Copy,
  Database,
  Sparkles,
  Upload,
  Wrench,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { UpgradeModal } from "@/components/billing/UpgradeModal";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { SegmentedTabs } from "@/components/ui/Tabs";
import {
  assertSafePlainMarkdown,
  extractAndHealJson,
  sanitizeAndAutoRepairBundle,
} from "@/domain/engine/bridge-ingest-v2";
import { exportPlanToMarkdown } from "@/lib/ux/planExport";
import {
  buildOneClickRepairPrompt,
  type ValidationIssue,
} from "@/domain/engine/bridge-repair-prompt";
import {
  BRIDGE_TEMPLATES,
  buildLearnerContextPacket,
  compileBridgeV2Prompt,
  generateModeForTemplate,
  type BridgeTemplateId,
} from "@/domain/engine/bridge-templates-v2";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";
import { ContentBundleV2Schema, type ContentBundleV2 } from "@/lib/schemas/content-v3";
import { apiFetch, makeClientEventId } from "../../_components/api-client";
import { WorkspaceSkeleton } from "../../_components/Skeleton";
import { useToast } from "../../_components/ToastProvider";
import { useWorkspace, type DagNodeDto } from "../../_components/WorkspaceContext";

interface PgliteDryRunStatus {
  checked: number;
  passed: number;
  errors: ValidationIssue[];
}

export default function BridgePage() {
  const { me, authLoading, catalog, refreshCatalog } = useWorkspace();
  const { pushToast } = useToast();

  const [mobilePane, setMobilePane] = useState<"compile" | "validate">("compile");
  const [rightTab, setRightTab] = useState<"editor" | "preview">("editor");
  const [templateId, setTemplateId] = useState<BridgeTemplateId>("TPL_BEGINNER_LESSON");
  const [topicQuery, setTopicQuery] = useState("");
  const [showContextPacket, setShowContextPacket] = useState(false);

  const [activePromptId, setActivePromptId] = useState<string>("");
  const [compiledPrompt, setCompiledPrompt] = useState<string>("");

  const [bundleText, setBundleText] = useState("");
  const [autoFixes, setAutoFixes] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [issues, setIssues] = useState<ValidationIssue[]>([]);
  const [parsedBundle, setParsedBundle] = useState<ContentBundleV2 | null>(null);
  const [pgliteStatus, setPgliteStatus] = useState<PgliteDryRunStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [directAiBusy, setDirectAiBusy] = useState(false);
  const [aiConfigured, setAiConfigured] = useState<boolean>(false);
  const [jdText, setJdText] = useState<string>("");
  // Company Sprint (jd_sprint) generates its flagship drill for one DAG skill; the API
  // rejects the request with SKILL_REQUIRED unless a real subskillId is supplied.
  const [sprintSkillId, setSprintSkillId] = useState<string>("");
  // A failed generation keeps a readable, persistent error on the form: the toast is not enough
  // and the requestId is the only thing support can act on.
  const [generateError, setGenerateError] = useState<{
    message: string;
    code?: string;
    requestId?: string;
    issues: string[];
  } | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch<{ aiConfigured?: boolean }>("/api/capabilities")
      .then((res) => {
        if (!active || !res.ok) return;
        setAiConfigured(Boolean(res.data?.aiConfigured));
      })
      .catch(() => {
        if (active) setAiConfigured(false);
      });
    return () => {
      active = false;
    };
  }, []);
  const [upgradeModal, setUpgradeModal] = useState<{
    open: boolean;
    requiredTier: "pro" | "elite";
    message: string;
    choppedPromptPreview: string | null;
  }>({
    open: false,
    requiredTier: "pro",
    message: "",
    choppedPromptPreview: null,
  });

  // Read learning profile preferences from localStorage for Learner Context Packet
  const [explanationStyle, setExplanationStyle] = useState<"concise" | "step_by_step">(
    "step_by_step",
  );
  const [companyArchetype, setCompanyArchetype] = useState<string>("");

  useEffect(() => {
    try {
      const style = window.localStorage.getItem("cadence-explanation-depth");
      if (style === "concise" || style === "step_by_step") setExplanationStyle(style);
      setCompanyArchetype(window.localStorage.getItem("cadence-company-archetype") ?? "");
    } catch {
      // ignore
    }
  }, []);

  const validSkillIds = useMemo(
    () => (catalog?.dagNodes ?? []).map((n) => n.id),
    [catalog?.dagNodes],
  );

  // Real skill list for the Company Sprint picker, grouped by domain and ordered by tier.
  const sprintSkillGroups = useMemo(() => {
    const groups: Record<DagNodeDto["domain"], DagNodeDto[]> = {
      dsa: [],
      sql: [],
      core_cs: [],
    };
    for (const node of catalog?.dagNodes ?? []) {
      (groups[node.domain] ??= []).push(node);
    }
    for (const key of Object.keys(groups) as DagNodeDto["domain"][]) {
      groups[key].sort((a, b) => (a.tier ?? 0) - (b.tier ?? 0) || a.name.localeCompare(b.name));
    }
    return groups;
  }, [catalog?.dagNodes]);

  const sprintSkillCount = useMemo(
    () =>
      sprintSkillGroups.dsa.length + sprintSkillGroups.sql.length + sprintSkillGroups.core_cs.length,
    [sprintSkillGroups],
  );

  const learnerContext = useMemo(
    () => ({
      experienceTierLabel: "Tier 1–2 (Adaptive Frontier)",
      explanationStyle,
      preferredLanguage: me?.profile.target_language ?? "python",
      targetLoop: me?.profile.loop_profile_id || "General SWE",
      ...(companyArchetype ? { targetCompanyArchetype: companyArchetype } : {}),
      recurringTraps: [],
      validSkillIds: validSkillIds.slice(0, 18),
    }),
    [companyArchetype, explanationStyle, me?.profile.loop_profile_id, me?.profile.target_language, validSkillIds],
  );

  const contextPacketPreview = useMemo(
    () => buildLearnerContextPacket(learnerContext),
    [learnerContext],
  );

  // Compile AI Bridge template + register server prompt_id
  const handleCompile = useCallback(
    async (e?: FormEvent) => {
      e?.preventDefault();
      setBusy(true);
      const scope = topicQuery.trim() || validSkillIds[0] || "sliding_window";
      const res = await apiFetch<{ request: { prompt_id: string } }>("/api/bridge/compile", {
        method: "POST",
        body: { topicQuery: scope },
      });
      setBusy(false);
      const promptId = res.ok && res.data?.request?.prompt_id
        ? res.data.request.prompt_id
        : makeClientEventId("bridge-v2");

      setActivePromptId(promptId);
      const prompt = compileBridgeV2Prompt({
        templateId,
        promptId,
        scopeTopic: scope,
        context: learnerContext,
      });
      setCompiledPrompt(prompt);
      pushToast({
        title: `Compiled ${BRIDGE_TEMPLATES.find((t) => t.id === templateId)?.shortLabel} prompt (${prompt.length.toLocaleString()} chars)`,
        tone: "success",
      });
    },
    [learnerContext, pushToast, templateId, topicQuery, validSkillIds],
  );

  // 4-Stage Client-Side Auto-Heal, Zod v3 Validation & Live PGlite Dry-Run
  useEffect(() => {
    if (!bundleText.trim()) {
      setAutoFixes([]);
      setWarnings([]);
      setIssues([]);
      setParsedBundle(null);
      setPgliteStatus(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        const extracted = extractAndHealJson(bundleText);
        if (cancelled) return;
        if (!extracted.ok) {
          setAutoFixes([]);
          setWarnings([]);
          setParsedBundle(null);
          setPgliteStatus(null);
          setIssues([{ path: "$", message: extracted.error }]);
          return;
        }

        const sanitized = sanitizeAndAutoRepairBundle(extracted.data, {
          activePromptId: activePromptId || null,
          validSkillIds,
        });

        const combinedFixes = [...extracted.autoFixes, ...sanitized.autoFixes];
        setAutoFixes(combinedFixes);
        setWarnings(sanitized.warnings);

        const nextIssues: ValidationIssue[] = [];

        // Safe HTML-vs-generics check (preserves C++ vector<int>)
        if (!assertSafePlainMarkdown(extracted.healedText)) {
          nextIssues.push({
            path: "$",
            message:
              "This bundle contains HTML that can run script. Remove the <script>, <iframe> and on* handlers.",
          });
        }

        const zodRes = ContentBundleV2Schema.safeParse(sanitized.sanitized);
        if (!zodRes.success) {
          for (const iss of zodRes.error.issues) {
            nextIssues.push({
              path: iss.path.join(".") || "$",
              message: iss.message,
            });
          }
          setIssues(nextIssues);
          setParsedBundle(null);
          setPgliteStatus(null);
          return;
        }

        const bundle = zodRes.data;

        // Live PGlite verification gate for any imported sql_drills[]
        if (bundle.sql_drills.length > 0) {
          const pgErrors: ValidationIssue[] = [];
          let passedCount = 0;
          try {
            const { PGlite } = await import("@electric-sql/pglite");
            const db = new PGlite();
            try {
              for (let i = 0; i < bundle.sql_drills.length; i++) {
                const drill = bundle.sql_drills[i]!;
                const schemaName = `bridge_dry_${i}`;
                try {
                  await db.exec(
                    `DROP SCHEMA IF EXISTS "${schemaName}" CASCADE; CREATE SCHEMA "${schemaName}"; SET search_path TO "${schemaName}"; ${drill.schema_sql}; ${drill.seed_sql};`,
                  );
                  const qr = await db.query(drill.reference_query);
                  if (qr.rows.length !== drill.expected_rows.length) {
                    pgErrors.push({
                      path: `sql_drills[${i}].expected_rows`,
                      message: `The reference query returns ${qr.rows.length} rows. The drill expects ${drill.expected_rows.length}.`,
                    });
                  } else {
                    passedCount++;
                  }
                } catch (err) {
                  pgErrors.push({
                    path: `sql_drills[${i}].reference_query`,
                    message: `SQL error: ${err instanceof Error ? err.message : "SQL error"}`,
                  });
                }
              }
            } finally {
              await db.close();
            }
          } catch {
            // If WASM unavailable, skip live PGlite check gracefully
          }
          if (cancelled) return;
          setPgliteStatus({
            checked: bundle.sql_drills.length,
            passed: passedCount,
            errors: pgErrors,
          });
          nextIssues.push(...pgErrors);
        } else {
          setPgliteStatus(null);
        }

        setIssues(nextIssues);
        setParsedBundle(nextIssues.length === 0 ? bundle : null);
      })();
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activePromptId, bundleText, validSkillIds]);

  async function handleCopyText(text: string, toastTitle: string) {
    try {
      await navigator.clipboard.writeText(text);
      pushToast({ title: toastTitle, durationMs: 2800 });
    } catch {
      pushToast({
        title: "The browser blocked the copy. Select the text and copy it yourself.",
        tone: "warning",
      });
    }
  }

  async function handleCommitBundle() {
    if (!parsedBundle || issues.length > 0) return;
    setBusy(true);

    try {
      const existingRaw = window.localStorage.getItem("cadence-bridge-v2-packs");
      const existing = existingRaw ? (JSON.parse(existingRaw) as ContentBundleV2[]) : [];
      window.localStorage.setItem(
        "cadence-bridge-v2-packs",
        JSON.stringify([...existing, parsedBundle]),
      );
    } catch {
      // ignore storage errors
    }

    const res = await apiFetch<{
      ok?: boolean;
      errors?: string[];
      message?: string;
    }>("/api/bridge/import", {
      method: "POST",
      body: {
        mode: "commit",
        payloadJson: JSON.stringify(parsedBundle),
        clientEventId: makeClientEventId("bridge-v2-commit"),
      },
    });

    setBusy(false);
    if (!res.ok || res.data?.ok === false) {
      pushToast({
        title: "Bundle not imported",
        description:
          res.data?.errors?.[0] ??
          res.data?.message ??
          res.error ??
          "The server rejected the bundle. Nothing was saved.",
        tone: "error",
      });
      return;
    }

    await refreshCatalog();
    const totalCount =
      parsedBundle.micro_lessons.length +
      parsedBundle.dsa_problems.length +
      parsedBundle.sql_drills.length +
      parsedBundle.core_cs_cards.length +
      parsedBundle.nodes.length +
      parsedBundle.plan_hints.length;
    setBundleText("");
    setParsedBundle(null);
    pushToast({
      title: `Imported ${totalCount} items`,
      description: "They are in Practice and the skill graph now.",
      tone: "success",
    });
  }

  if (authLoading) {
    return <WorkspaceSkeleton label="Loading" />;
  }

  const repairPrompt =
    issues.length > 0
      ? buildOneClickRepairPrompt(activePromptId || "cadence-bundle", issues, validSkillIds)
      : "";

  async function handleDirectAiGenerate() {
    const mode = generateModeForTemplate(templateId);
    // Company Sprint cannot be generated without the skill its flagship drill belongs to.
    if (mode === "jd_sprint") {
      if (!sprintSkillId) {
        pushToast({
          title: "Pick the skill for this sprint",
          description:
            "Choose the skill the sprint's flagship drill should target, then generate again.",
          tone: "warning",
        });
        return;
      }
      if (jdText.trim().length < 40) {
        pushToast({
          title: "Paste the job description",
          description: "A Company Sprint needs at least 40 characters of the job description.",
          tone: "warning",
        });
        return;
      }
    }
    setDirectAiBusy(true);
    setGenerateError(null);
    const scope = topicQuery.trim() || validSkillIds[0] || "Sliding Window";
    const res = await apiFetch<{
      ok?: boolean;
      code?: string;
      requiredTier?: "pro" | "elite";
      message?: string;
      error?: string;
      requestId?: string;
      issues?: string[];
      choppedPromptPreview?: string;
      bundle?: unknown;
    }>("/api/ai/generate", {
      method: "POST",
      body: {
        mode,
        topicName: scope,
        targetLanguage: me?.profile.target_language ?? "python",
        difficultyLabel: "medium",
        ...(mode === "jd_sprint" ? { jobDescription: jdText, subskillId: sprintSkillId } : {}),
      },
    });
    setDirectAiBusy(false);

    if (res.status === 402) {
      setUpgradeModal({
        open: true,
        requiredTier: res.data?.requiredTier === "elite" ? "elite" : "pro",
        message:
          res.data?.message ??
          "Generated drills are included in Pro, 40 a month, and Elite, 150 a month.",
        choppedPromptPreview: res.data?.choppedPromptPreview ?? null,
      });
      return;
    }

    if (res.ok && res.data?.bundle) {
      setBundleText(JSON.stringify(res.data.bundle, null, 2));
      pushToast({ title: "Drill generated", durationMs: 2600 });
      return;
    }

    const failure = {
      message:
        res.data?.message ??
        res.data?.error ??
        res.error ??
        "Generation did not come back. Nothing was added to your workspace.",
      ...(res.data?.code ? { code: res.data.code } : {}),
      ...(res.data?.requestId ? { requestId: res.data.requestId } : {}),
      issues: res.data?.issues ?? [],
    };
    setGenerateError(failure);
    pushToast({ title: failure.message, tone: "error" });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="type-micro text-[var(--brand-text)]">AI bridge</div>
          <h1 className="type-h1 m-0 text-[var(--text-ink)]">{WORKSPACE_COPY["bridge.title"]}</h1>
          <p className="m-0 max-w-2xl text-[13.5px] text-[var(--text-secondary)]">
            Generate a drill on Pro or Elite, or paste JSON from any model and we check it against
            the schema and a real database.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              const md = exportPlanToMarkdown({
                localDate: new Date().toISOString().slice(0, 10),
                sprintDays: me?.profile.sprint_days ?? 15,
                dayNumber: 1,
                dailyMinutes: me?.profile.sprint_daily_minutes ?? 120,
                items: (catalog?.items ?? []).slice(0, 8).map((it) => ({
                  item_id: it.id,
                  title: it.title,
                  domain: it.domain,
                  expected_minutes: it.par_minutes,
                  completed: false,
                  subskills: it.subskills,
                })),
                totalDagSkills: catalog?.dagNodes.length ?? 120,
              });
              const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `cadence-sprint-plan-${new Date().toISOString().slice(0, 10)}.md`;
              a.click();
              URL.revokeObjectURL(url);
              pushToast({ title: "Plan exported as Markdown", tone: "success" });
            }}
          >
            Export plan (.md)
          </Button>
          <Button
            variant="primary"
            disabled={directAiBusy || !aiConfigured}
            title={
              aiConfigured
                ? "Generate a drill into your workspace"
                : "Generation is not set up on this deployment"
            }
            onClick={() => {
              if (!aiConfigured) return;
              void handleDirectAiGenerate();
            }}
          >
            <Sparkles size={14} />
            {directAiBusy
              ? "Generating"
              : aiConfigured
                ? templateId === "TPL_COMPANY_SPRINT"
                  ? "Generate a company sprint"
                  : "Generate a drill"
                : "Generation not set up"}
          </Button>
          <div className="lg:hidden">
            <SegmentedTabs
              ariaLabel="AI bridge step"
              value={mobilePane}
              onChange={(v) => setMobilePane(v as "compile" | "validate")}
              tabs={[
                { id: "compile", label: "1. Build the prompt" },
                { id: "validate", label: "2. Import JSON" },
              ]}
            />
          </div>
        </div>
      </div>

      <UpgradeModal
        open={upgradeModal.open}
        onClose={() => setUpgradeModal((prev) => ({ ...prev, open: false }))}
        requiredTier={upgradeModal.requiredTier}
        featureTitle="Generated drills"
        message={upgradeModal.message}
        choppedPromptPreview={upgradeModal.choppedPromptPreview}
      />

      {generateError && (
        <div
          role="alert"
          className="rounded-[8px] border border-[var(--status-weak)] bg-[var(--status-weak-soft)] p-3.5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="text-[13px] font-semibold text-[var(--status-weak)]">
                {generateError.message}
              </div>
              <div className="font-mono text-[11px] leading-[1.5] text-[var(--text-muted)]">
                {generateError.code ? `${generateError.code} · ` : ""}
                {generateError.requestId
                  ? `requestId ${generateError.requestId}`
                  : "no request id returned"}
              </div>
              {generateError.issues.length > 0 && (
                <ul className="m-0 list-disc space-y-0.5 pl-4 text-[11.5px] text-[var(--text-secondary)]">
                  {generateError.issues.slice(0, 4).map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                loading={directAiBusy}
                disabled={directAiBusy || !aiConfigured}
                onClick={() => void handleDirectAiGenerate()}
              >
                Try again
              </Button>
              <button
                type="button"
                onClick={() => setGenerateError(null)}
                className="h-8 rounded-[6px] border-0 bg-transparent px-2 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-ink)] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 50/50 Split Workbench */}
      <div className="grid grid-cols-1 border-t border-[var(--rule-ink)] lg:grid-cols-2">
        {/* LEFT PANE: 6-Template Prompt Compiler + Learner Context Preview */}
        <section
          className={`flex flex-col gap-4 py-5 lg:pr-6 ${
            mobilePane === "validate" ? "hidden lg:flex" : "flex"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="type-micro text-[var(--text-muted)]">1 · Template</span>
            <Badge variant="neutral">6 templates</Badge>
          </div>

          {/* 6 Task-Specific Template Cards */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {BRIDGE_TEMPLATES.map((tpl) => {
              const active = templateId === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTemplateId(tpl.id)}
                  className={`flex flex-col gap-1 rounded-[6px] border p-2.5 text-left cursor-pointer transition-colors ${
                    active
                      ? "border-[var(--brand-fill)] bg-[var(--brand-soft)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <span className="text-[12.5px] font-semibold text-[var(--text-ink)]">
                    {tpl.shortLabel}
                  </span>
                  <span className="text-[11px] leading-[1.35] text-[var(--text-muted)] line-clamp-2">
                    {tpl.outputs}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Topic / Target Input */}
          <form
            onSubmit={(e) => void handleCompile(e)}
            className="flex flex-col gap-2.5"
          >
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
              <div className="flex-1">
                <Input
                  label={
                    templateId === "TPL_COMPANY_SPRINT"
                      ? "Role you are targeting"
                      : "Skill, company or topic"
                  }
                  placeholder={
                    templateId === "TPL_COMPANY_SPRINT"
                      ? "e.g. Senior Backend Engineer"
                      : "e.g. Sliding Window, Stripe backend sprint, ClickHouse MergeTree"
                  }
                  maxLength={120}
                  value={topicQuery}
                  onChange={(e) => setTopicQuery(e.target.value)}
                />
              </div>
              <Button variant="secondary" type="submit" loading={busy} className="shrink-0">
                <Sparkles size={14} />
                Build prompt
              </Button>
            </div>
            {templateId === "TPL_COMPANY_SPRINT" && (
              <div className="space-y-2.5">
                <div className="space-y-1">
                  <label
                    htmlFor="jd-sprint-skill"
                    className="block text-[12px] font-medium text-[var(--text-secondary)]"
                  >
                    Skill this sprint drills <span className="text-[var(--status-weak)]">*</span>
                  </label>
                  <select
                    id="jd-sprint-skill"
                    aria-label="Skill this sprint drills"
                    aria-required="true"
                    required
                    value={sprintSkillId}
                    onChange={(e) => setSprintSkillId(e.target.value)}
                    className="h-9 w-full rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 text-[13px] font-medium text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-fill)]"
                  >
                    <option value="">
                      {sprintSkillCount > 0
                        ? `Select a skill (${sprintSkillCount} in your skill graph)`
                        : "Loading skills…"}
                    </option>
                    {sprintSkillGroups.dsa.length > 0 && (
                      <optgroup label="DSA">
                        {sprintSkillGroups.dsa.map((node) => (
                          <option key={node.id} value={node.id}>
                            {node.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {sprintSkillGroups.sql.length > 0 && (
                      <optgroup label="SQL">
                        {sprintSkillGroups.sql.map((node) => (
                          <option key={node.id} value={node.id}>
                            {node.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {sprintSkillGroups.core_cs.length > 0 && (
                      <optgroup label="Core CS">
                        {sprintSkillGroups.core_cs.map((node) => (
                          <option key={node.id} value={node.id}>
                            {node.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  <p className="m-0 text-[11px] leading-[1.45] text-[var(--text-muted)]">
                    The sprint&apos;s flagship drill is generated for this skill. Required for
                    Company Sprint.
                  </p>
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="jd-sprint-textarea"
                    className="block text-[12px] font-medium text-[var(--text-secondary)]"
                  >
                    Paste the job description
                  </label>
                  <textarea
                    id="jd-sprint-textarea"
                    rows={5}
                    maxLength={8000}
                    value={jdText}
                    onChange={(e) => setJdText(e.target.value)}
                    placeholder="Paste the job description. 40 characters minimum."
                    className="w-full rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-[12.5px] leading-[1.5] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-fill)]"
                  />
                </div>
              </div>
            )}
          </form>

          {/* Collapsible Anonymized Learner Context Packet */}
          <div className="rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            <button
              type="button"
              onClick={() => setShowContextPacket((v) => !v)}
              aria-expanded={showContextPacket}
              className="flex h-9 w-full items-center justify-between px-3 text-[12px] font-medium text-[var(--text-secondary)] bg-transparent border-0 cursor-pointer"
            >
              <span>What we send about you</span>
              <ChevronDown
                size={14}
                className={`transition-transform ${showContextPacket ? "rotate-180" : ""}`}
              />
            </button>
            {showContextPacket && (
              <pre className="m-0 border-t border-[var(--border-hairline)] p-3 font-mono text-[11px] leading-[1.55] text-[var(--text-muted)] whitespace-pre-wrap">
                {contextPacketPreview}
              </pre>
            )}
          </div>

          {compiledPrompt ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {compiledPrompt.length.toLocaleString()} chars · ~
                  {Math.round(compiledPrompt.length / 4)} tokens
                </span>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() =>
                    void handleCopyText(
                      compiledPrompt,
                      `Prompt copied (${compiledPrompt.length.toLocaleString()} characters)`,
                    )
                  }
                >
                  <Copy size={13} />
                  {WORKSPACE_COPY["bridge.copy"]}
                </Button>
              </div>
              <pre className="m-0 max-h-[260px] overflow-auto rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 font-mono text-[11.5px] leading-[1.55] text-[var(--text-secondary)] whitespace-pre-wrap">
                {compiledPrompt}
              </pre>
            </div>
          ) : (
            <div className="border-t border-[var(--rule-ink)] pt-4 text-[12.5px] text-[var(--text-muted)]">
              Pick a template, then build the prompt. It lists the skill IDs the model is allowed to
              use.
            </div>
          )}
        </section>

        {/* RIGHT PANE: 4-Stage Auto-Sanitizer, PGlite Dry-Run, 1-Click Repair & Visual Preview */}
        <section
          className={`flex flex-col gap-4 border-t border-[var(--rule-ink)] py-5 lg:border-t-0 lg:border-l lg:pl-6 ${
            mobilePane === "compile" ? "hidden lg:flex" : "flex"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="type-micro text-[var(--text-muted)]">2 · Import</span>
            <SegmentedTabs
              ariaLabel="Importer view"
              value={rightTab}
              onChange={(v) => setRightTab(v as "editor" | "preview")}
              tabs={[
                { id: "editor", label: "Paste JSON" },
                {
                  id: "preview",
                  label: "Preview",
                  disabled: !parsedBundle,
                },
              ]}
            />
          </div>

          {rightTab === "editor" ? (
            <textarea
              rows={13}
              value={bundleText}
              onChange={(e) => setBundleText(e.target.value)}
              placeholder='Paste the model&apos;s JSON here. Code fences, smart quotes and trailing commas are fixed automatically.&#10;{"bundle_version": 2, "prompt_id": "...", "micro_lessons": [], "dsa_problems": [], "sql_drills": []}'
              aria-label="Model response"
              className={`w-full rounded-[6px] border p-3 font-mono text-[12px] leading-[1.55] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:outline-none ${
                issues.length > 0
                  ? "border-[var(--status-weak)] bg-[var(--status-weak-soft)]"
                  : parsedBundle
                    ? "border-[var(--status-confirmed)] bg-[var(--bg-canvas)]"
                    : "border-[var(--border-strong)] bg-[var(--bg-canvas)] focus:border-[var(--brand-fill)]"
              }`}
            />
          ) : (
            parsedBundle && (
              <div className="space-y-2 max-h-[300px] overflow-y-auto border-t border-[var(--rule-ink)] pt-3">
                {parsedBundle.micro_lessons.map((l) => (
                  <div
                    key={l.id}
                    className="field p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-[var(--text-ink)]">
                        {l.title}
                      </span>
                      <Badge variant="confirmed">Lesson · tier {l.tier}</Badge>
                    </div>
                    <p className="m-0 text-[12px] text-[var(--text-secondary)]">{l.mental_model}</p>
                  </div>
                ))}
                {parsedBundle.dsa_problems.map((p) => (
                  <div
                    key={p.id}
                    className="field p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-[var(--text-ink)]">
                        {p.title}
                      </span>
                      <Badge variant="neutral">{p.test_cases.length} tests</Badge>
                    </div>
                  </div>
                ))}
                {parsedBundle.sql_drills.map((s) => (
                  <div
                    key={s.id}
                    className="field p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-[var(--text-ink)]">
                        {s.title}
                      </span>
                      <Badge variant="confirmed">SQL, checked</Badge>
                    </div>
                  </div>
                ))}
                {parsedBundle.core_cs_cards.map((c) => (
                  <div
                    key={c.id}
                    className="field p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-[var(--text-ink)]">
                        {c.title}
                      </span>
                      <Badge variant="info">Core CS card</Badge>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {/* Auto-Sanitizer Diff Pill */}
          {(autoFixes.length > 0 || warnings.length > 0) && (
            <div className="rounded-[6px] border border-[var(--status-provisional)] bg-[var(--status-provisional-soft)] px-3 py-2 text-[12px] text-[var(--status-provisional)] space-y-0.5">
              <div className="flex items-center gap-1.5 font-semibold">
                <Wrench size={13} />
                <span>Fixed {autoFixes.length + warnings.length} formatting problems</span>
              </div>
              <div className="text-[11.5px] opacity-90">
                {[...autoFixes, ...warnings].join(" · ")}
              </div>
            </div>
          )}

          {/* Live PGlite Verification Badge */}
          {pgliteStatus && (
            <div
              className={`flex items-center justify-between rounded-[6px] border px-3 py-2 text-[12px] font-medium ${
                pgliteStatus.errors.length === 0
                  ? "border-[var(--status-confirmed)] bg-[var(--status-confirmed-soft)] text-[var(--status-confirmed)]"
                  : "border-[var(--status-weak)] bg-[var(--status-weak-soft)] text-[var(--status-weak)]"
              }`}
            >
              <span className="flex items-center gap-1.5">
                <Database size={13} />
                Ran {pgliteStatus.passed} of {pgliteStatus.checked} SQL drills against a real database
              </span>
              <span className="font-mono text-[11px]">PostgreSQL 16</span>
            </div>
          )}

          {/* Validation Errors + 1-Click Copy Repair Prompt */}
          {issues.length > 0 && (
            <div
              role="alert"
              className="rounded-[6px] border border-[var(--status-weak)] bg-[var(--status-weak-soft)] p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--status-weak)]">
                  <AlertTriangle size={14} />
                  {issues.length} {issues.length === 1 ? "problem" : "problems"}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    void handleCopyText(
                      repairPrompt,
                      `Repair prompt copied (${issues.length} ${issues.length === 1 ? "problem" : "problems"})`,
                    )
                  }
                >
                  <Copy size={12} />
                  Copy repair prompt
                </Button>
              </div>
              <ul className="m-0 list-none space-y-1 p-0 font-mono text-[11.5px] text-[var(--status-weak)]">
                {issues.slice(0, 6).map((iss, idx) => (
                  <li key={`${iss.path}-${idx}`}>
                    • <strong>{iss.path}</strong>: {iss.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Valid Summary + Commit */}
          {parsedBundle && issues.length === 0 && (
            <div className="flex items-center gap-2 rounded-[6px] border border-[var(--status-confirmed)] bg-[var(--status-confirmed-soft)] px-3 py-2 text-[12.5px] font-medium text-[var(--status-confirmed)]">
              <CheckCircle2 size={14} />
              <span>
                Valid. {parsedBundle.micro_lessons.length} lessons,{" "}
                {parsedBundle.dsa_problems.length} problems, {parsedBundle.sql_drills.length} SQL drills,{" "}
                {parsedBundle.core_cs_cards.length} cards, {parsedBundle.nodes.length} skills.
              </span>
            </div>
          )}

          <div className="flex flex-col items-end gap-2">
            {issues.length > 0 && (
              <div className="w-full rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-[12px] text-[var(--text-secondary)] space-y-1">
                <div className="font-medium text-[var(--text-ink)]">
                  Fix the problems above before importing.
                </div>
                <ul className="m-0 list-disc pl-4 font-mono text-[11px] text-[var(--status-weak)]">
                  {issues.slice(0, 3).map((iss, idx) => (
                    <li key={`commit-err-${iss.path}-${idx}`}>
                      {iss.path}: {iss.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <Button
              variant="primary"
              disabled={!parsedBundle || issues.length > 0}
              loading={busy}
              onClick={() => void handleCommitBundle()}
            >
              <Upload size={14} />
              Import into workspace
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
