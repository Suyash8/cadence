"use client";

import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  FastForward,
  Lock,
  Play,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { UpgradeModal } from "@/components/billing/UpgradeModal";
import { CoreCsScenarioPanel } from "@/components/studio/CoreCsScenarioPanel";
import { FsrsBar } from "@/components/studio/FsrsBar";
import { HintLadder, type HintItem } from "@/components/studio/HintLadder";
import { MicroLessonStepper } from "@/components/studio/MicroLessonStepper";
import { PatternPlaybookView } from "@/components/studio/PatternPlaybookView";
import { PeakEndModal } from "@/components/studio/PeakEndModal";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { Kbd } from "@/components/ui/Kbd";
import { Modal } from "@/components/ui/Modal";
import { HairlineProgress } from "@/components/ui/Progress";
import { SimpleMarkdown } from "@/components/ui/SimpleMarkdown";
import { SegmentedTabs, UnderlineTabs } from "@/components/ui/Tabs";
import {
  createPedagogyBanditArms,
  selectPedagogyArm,
  updateLinUcbArm,
} from "@/domain/engine/pedagogy-bandit";
import { classifyStruggleMicroMl } from "@/domain/engine/wheel-spinning-ml";
import { getMicroLessonForSkill } from "@/lib/content/microLessonsSeed";
import { getPrimarySourcesForSkill } from "@/lib/content/readingMap";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";
import {
  consumeStarterWasmRunIfLimited,
  runPythonInWasm,
  runPythonJudgeInWasm,
  type WasmJudgeResponse,
} from "@/lib/sandbox/wasm-client";
import { buildDatedPlanSummary } from "@/lib/ux/datedPlanSummary";
import { deriveConsoleState, type ConsoleState } from "@/lib/ux/console-state";
import { computeFsrsPreviews, type FsrsGrade } from "@/lib/ux/fsrsPreview";
import { advanceQueue, resolveDeepLinkedItem } from "@/lib/ux/queueNavigator";
import { apiFetch, makeClientEventId } from "../../_components/api-client";
import { CodeEditor, type EditorLanguage } from "../../_components/CodeEditor";
import { getPatternPlaybook } from "../../_components/pattern-playbooks";
import { StudioSkeleton } from "../../_components/Skeleton";
import { SqlDrillRunner, warmBrowserPglite } from "../../_components/SqlDrillRunner";
import { useToast } from "../../_components/ToastProvider";
import { explainPlanItemReason, formatNextReview } from "../../_components/ui-labels";
import { useWorkspace } from "../../_components/WorkspaceContext";

interface AttemptFeedbackPayload {
  duplicate: boolean;
  feedback?: {
    skillDeltas: Array<{
      subskillId: string;
      eloBefore: number;
      eloAfter: number;
      masteryBefore: number;
      masteryAfter: number;
      stateBefore: string;
      stateAfter: string;
      newlyConfirmed: boolean;
    }>;
    nextReviewDays: number | null;
  };
}

function getStarterCode(lang: EditorLanguage, title: string, entryFn?: string): string {
  const fnName = entryFn?.trim() || "solve";
  switch (lang) {
    case "cpp":
      return `// ${title}\n#include <bits/stdc++.h>\nusing namespace std;\n\nclass Solution {\npublic:\n    // Implement ${fnName}\n};\n`;
    case "java":
      return `// ${title}\nclass Solution {\n    // Implement ${fnName}\n}\n`;
    case "go":
      return `// ${title}\npackage main\n\nfunc ${fnName}() {\n\t// Write your solution\n}\n`;
    default:
      return `# ${title}\ndef ${fnName}(*args):\n    # Write your solution\n    pass\n`;
  }
}

function TodayStudioInner() {
  const searchParams = useSearchParams();
  const requestedItemId = searchParams.get("item") ?? searchParams.get("drill");
  const requestedSkillId = searchParams.get("skill");

  const {
    me,
    authLoading,
    catalog,
    catalogItemMap,
    skillNameMap,
    planToday,
    planLoading,
    refreshCatalog,
    refreshPlan,
    optimisticCompletePlanItem,
    optimisticFlagItem,
  } = useWorkspace();
  const { pushToast } = useToast();

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [queueMenuOpen, setQueueMenuOpen] = useState(false);
  const [leftTab, setLeftTab] = useState<"playbook" | "problem" | "hints" | "notes">("playbook");
  const [mobilePane, setMobilePane] = useState<"problem" | "code" | "output">("problem");
  const [splitPct, setSplitPct] = useState<number>(42);
  const [customLang, setCustomLang] = useState<EditorLanguage | null>(null);
  const [availableLangs, setAvailableLangs] = useState<EditorLanguage[]>(["python"]);
  const [sandboxConfigured, setSandboxConfigured] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    apiFetch<{ configured?: boolean; reachable?: boolean; availableLanguages?: EditorLanguage[] }>("/api/execute")
      .then((res) => {
        if (!active || !res.ok || !res.data) return;
        const ready = Boolean(res.data.configured && res.data.reachable);
        setSandboxConfigured(ready);
        const langs = Array.isArray(res.data.availableLanguages) ? res.data.availableLanguages : [];
        setAvailableLangs(langs.length > 0 ? langs : ["python"]);
      })
      .catch(() => {
        if (active) setSandboxConfigured(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Code buffer + 400ms localStorage autosave
  const [codeBuffer, setCodeBuffer] = useState("");
  const [notesBuffer, setNotesBuffer] = useState("");
  const [savedIndicator, setSavedIndicator] = useState(false);
  const [hasRunOnce, setHasRunOnce] = useState(false);
  const [hintsUnlockedCount, setHintsUnlockedCount] = useState(0);
  const [runOutput, setRunOutput] = useState<
    ConsoleState & {
      latencyMs: number;
      judgeResult: WasmJudgeResponse | null;
      isSubmitRun: boolean;
    }
  >({
    ...deriveConsoleState({
      sandboxConfigured: true,
      hasJudgeSpec: false,
      submitAttempted: false,
      httpStatus: null,
      serverCode: null,
      verdict: null,
    }),
    latencyMs: 0,
    judgeResult: null,
    isSubmitRun: false,
  });
  const [selectedCaseIdx, setSelectedCaseIdx] = useState(0);
  const sessionStartMasteryRef = useRef<number | null>(null);
  useEffect(() => {
    if (sessionStartMasteryRef.current === null && typeof planToday?.summary?.overallMasteryPct === "number") {
      sessionStartMasteryRef.current = planToday.summary.overallMasteryPct;
    }
  }, [planToday?.summary?.overallMasteryPct]);
  const [showFsrs, setShowFsrs] = useState(false);
  const [busy, setBusy] = useState(false);
  const [autopsyBusy, setAutopsyBusy] = useState(false);
  const [autopsySaving, setAutopsySaving] = useState(false);
  const [autopsyDrawerOpen, setAutopsyDrawerOpen] = useState(false);
  const [autopsyResult, setAutopsyResult] = useState<{
    bundle: {
      bundle_version: 2;
      prompt_id: string;
      dsa_problems: Array<{
        id: string;
        title: string;
        statement_md: string;
        constraints: string[];
      }>;
    };
    hints: string[];
    complexityTarget: { time: string; space: string };
  } | null>(null);

  // Strict Mode, Micro-Lesson & Guided Skeleton state (Deltas 01, 03, 07)
  const [strictMode, setStrictMode] = useState(false);
  const [strictConfirmOpen, setStrictConfirmOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [peakEndOpen, setPeakEndOpen] = useState(false);
  const [sessionSummary, setSessionSummary] = useState<{
    done: number;
    misses: number;
    skipped: number;
    completed: boolean;
  }>({ done: 0, misses: 0, skipped: 0, completed: false });
  const [pullingBonus, setPullingBonus] = useState(false);
  const [showLessonMode, setShowLessonMode] = useState(false);
  const [skeletonMode, setSkeletonMode] = useState<"skeleton" | "blank">("blank");
  const [consecutiveMisses, setConsecutiveMisses] = useState(0);

  // Elapsed timer + real keystroke idle tracking (BUG-11)
  const [elapsedSec, setElapsedSec] = useState(0);
  const [idlePauseSecMax, setIdlePauseSecMax] = useState(0);
  const lastKeystrokeAtRef = useRef<number>(Date.now());
  const [dailyLimitModal, setDailyLimitModal] = useState<{ open: boolean; message: string }>({
    open: false,
    message: "",
  });

  useEffect(() => {
    const now = Date.now();
    const gapSec = Math.max(0, Math.round((now - lastKeystrokeAtRef.current) / 1000));
    if (gapSec > 5) {
      setIdlePauseSecMax((prev) => Math.max(prev, Math.min(300, gapSec)));
    }
    lastKeystrokeAtRef.current = now;
  }, [codeBuffer]);

  // Engine v3: Real-time Beck-Gong wheel-spinning micro-ML + persisted 4-Arm LinUCB pedagogy bandit
  const banditArmsRef = useRef(createPedagogyBanditArms());
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("cadence-bandit-arms-v1");
      if (saved) {
        const parsed = JSON.parse(saved) as Array<{ AInv: number[]; b: number[] }>;
        if (Array.isArray(parsed) && parsed.length === 4) {
          banditArmsRef.current = parsed.map((arm) => ({
            AInv: new Float32Array(arm.AInv),
            b: new Float32Array(arm.b),
          }));
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const activeParSec = Math.max(
    180,
    ((selectedItemId ? catalogItemMap.get(selectedItemId)?.par_minutes : undefined) ?? 15) * 60,
  );

  const struggleAssessment = useMemo(() => {
    return classifyStruggleMicroMl({
      elapsedSec,
      parCompetentSec: activeParSec,
      idlePauseSecMax,
      consecutiveSameErrorRuns: consecutiveMisses,
      astEditOscillationScore: consecutiveMisses >= 2 ? 0.65 : 0.1,
      testPassRatioSlope: runOutput.status === "passed" ? 0.5 : 0,
      hintHoverCount: hintsUnlockedCount,
    });
  }, [
    activeParSec,
    consecutiveMisses,
    elapsedSec,
    hintsUnlockedCount,
    idlePauseSecMax,
    runOutput.status,
  ]);

  const activeMasteryNorm = Math.min(1, Math.max(0, (planToday?.summary?.overallMasteryPct ?? 50) / 100));
  const activeDiffNorm = Math.min(
    1,
    Math.max(0, (((selectedItemId ? catalogItemMap.get(selectedItemId)?.difficulty_elo : undefined) ?? 1300) - 900) / 1100),
  );
  const pedagogySelection = useMemo(() => {
    const fatigue = Math.min(1, elapsedSec / 2700);
    return selectPedagogyArm(banditArmsRef.current, [1, activeMasteryNorm, activeDiffNorm, fatigue], 0.65);
  }, [activeDiffNorm, activeMasteryNorm, elapsedSec]);

  const queueMenuRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);

  // Restore saved split percentage
  useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem("cadence-studio-split"));
      if (Number.isFinite(saved) && saved >= 30 && saved <= 55) {
        setSplitPct(saved);
      }
    } catch {
      // ignore
    }
  }, []);

  // Pre-warm PGlite worker if queue has any SQL drill
  useEffect(() => {
    const hasSql = (planToday?.plan?.items ?? []).some(
      (i) => catalogItemMap.get(i.item_id)?.domain === "sql",
    );
    if (hasSql) void warmBrowserPglite();
  }, [catalogItemMap, planToday?.plan?.items]);

  // Select initial or deep-linked item deterministically
  useEffect(() => {
    const items = planToday?.plan?.items ?? [];
    if (requestedItemId || requestedSkillId) {
      if (requestedSkillId && !catalog) return;
      const resolved = resolveDeepLinkedItem({
        requestedItemId,
        requestedSkillId,
        planItems: items,
        catalogItems: catalog?.items ?? [],
        coreCsCards: catalog?.coreCsCards ?? [],
        sqlDrills: catalog?.sqlDrills ?? [],
      });
      if (resolved) setSelectedItemId(resolved);
      return;
    }
    if (items.length === 0) return;
    setSelectedItemId((prev) => {
      if (prev && items.some((i) => i.item_id === prev)) return prev;
      return items.find((i) => !i.completed)?.item_id ?? items[0]?.item_id ?? null;
    });
  }, [catalog, planToday?.plan?.items, requestedItemId, requestedSkillId]);

  const plan = planToday?.plan ?? null;
  const planItems = useMemo(() => plan?.items ?? [], [plan]);
  const completedCount = planItems.filter((i) => i.completed).length;
  const totalCount = planItems.length;

  const activeCatalogItem = selectedItemId ? catalogItemMap.get(selectedItemId) : undefined;
  const activeCoreCsCard = useMemo(
    () =>
      selectedItemId ? (catalog?.coreCsCards.find((c) => c.id === selectedItemId) ?? null) : null,
    [catalog?.coreCsCards, selectedItemId],
  );
  const activeSqlDrill = useMemo(
    () =>
      selectedItemId ? (catalog?.sqlDrills.find((d) => d.id === selectedItemId) ?? null) : null,
    [catalog?.sqlDrills, selectedItemId],
  );
  const activePlanItem = useMemo(
    () => planItems.find((i) => i.item_id === selectedItemId) ?? null,
    [planItems, selectedItemId],
  );

  const rawEditorLang: EditorLanguage =
    customLang ??
    (activeCatalogItem?.domain === "sql" ? "sql" : (me?.profile.target_language ?? "python"));
  const editorLang: EditorLanguage =
    rawEditorLang === "sql" || availableLangs.includes(rawEditorLang) ? rawEditorLang : "python";

  const primarySkillId = activeCatalogItem?.subskills[0] ?? activePlanItem?.subskills[0] ?? "";
  const primarySkillName = skillNameMap.get(primarySkillId) ?? "Core Skill";
  const activeMicroLesson = useMemo(
    () =>
      getMicroLessonForSkill(
        primarySkillId || "sliding_window",
        primarySkillName,
        activeCatalogItem?.domain ?? "dsa",
      ),
    [activeCatalogItem?.domain, primarySkillId, primarySkillName],
  );
  const plateauReading = useMemo(
    () => getPrimarySourcesForSkill(primarySkillId, activeCatalogItem?.domain ?? "dsa")[0] ?? null,
    [activeCatalogItem?.domain, primarySkillId],
  );
  const playbook = useMemo(
    () => getPatternPlaybook(primarySkillId),
    [primarySkillId],
  );

  const hintsList = useMemo<HintItem[]>(() => {
    const itemHints = activeCatalogItem?.hints;
    if (itemHints && itemHints.length > 0) {
      return itemHints.map((body, idx) => ({
        tier: Math.min(3, idx + 1) as 1 | 2 | 3,
        title: `Hint ${idx + 1}`,
        body_md: body,
      }));
    }
    return [
      {
        tier: 1,
        title: "Intuition nudge",
        body_md: playbook.whenToUse,
      },
      {
        tier: 2,
        title: "Invariant & data structure",
        body_md: playbook.invariant,
      },
      {
        tier: 3,
        title: "Walkthrough & complexity",
        body_md: `Target ${playbook.complexity}. Watch for: ${playbook.traps[0] ?? "boundary inputs"}.`,
      },
    ];
  }, [activeCatalogItem?.hints, playbook]);

  const activeFsrsCard = selectedItemId ? planToday?.cards?.[selectedItemId] ?? null : null;
  const fsrsOptions = useMemo(
    () =>
      computeFsrsPreviews({
        stability: activeFsrsCard && activeFsrsCard.stability > 0 ? activeFsrsCard.stability : 0.5,
        difficulty: activeFsrsCard && activeFsrsCard.difficulty > 0 ? activeFsrsCard.difficulty : 5.0,
        reps: activeFsrsCard?.reps ?? 0,
        lapses: activeFsrsCard?.lapses ?? 0,
      }),
    [activeFsrsCard],
  );

  const earliestNextReviewIso = useMemo(() => {
    const cards = planToday?.cards;
    if (!cards) return null;
    const now = Date.now();
    let earliest: number | null = null;
    for (const c of Object.values(cards)) {
      if (typeof c.due_ms === "number" && c.due_ms > now) {
        if (earliest === null || c.due_ms < earliest) earliest = c.due_ms;
      }
    }
    return earliest !== null ? new Date(earliest).toISOString() : null;
  }, [planToday?.cards]);

  // Load saved localStorage code & notes whenever item/lang changes
  useEffect(() => {
    if (!selectedItemId) return;
    setHasRunOnce(false);
    setHintsUnlockedCount(0);
    setRunOutput({
      status: "idle",
      judged: false,
      badgeLabel: null,
      message: "",
      showFixPrompt: false,
      latencyMs: 0,
      judgeResult: null,
      isSubmitRun: false,
    });
    setShowFsrs(false);
    setShowLessonMode(false);
    setConsecutiveMisses(0);
    setElapsedSec(0);

    const defaultStarter =
      activeCatalogItem?.starter_code?.[editorLang] ??
      getStarterCode(
        editorLang,
        activeCatalogItem?.title ?? "Algorithm Drill",
        activeCatalogItem?.judge_spec?.entry_fn,
      );
    try {
      const savedCode = window.localStorage.getItem(`cadence-code:${selectedItemId}:${editorLang}`);
      setCodeBuffer(savedCode ?? defaultStarter);
      setNotesBuffer(window.localStorage.getItem(`cadence-notes:${selectedItemId}`) ?? "");
    } catch {
      setCodeBuffer(defaultStarter);
    }
  }, [
    activeCatalogItem?.judge_spec?.entry_fn,
    activeCatalogItem?.starter_code,
    activeCatalogItem?.title,
    editorLang,
    selectedItemId,
  ]);

  // 400ms debounced autosave for code & notes
  useEffect(() => {
    if (!selectedItemId) return;
    const t = setTimeout(() => {
      try {
        window.localStorage.setItem(`cadence-code:${selectedItemId}:${editorLang}`, codeBuffer);
        window.localStorage.setItem(`cadence-notes:${selectedItemId}`, notesBuffer);
        setSavedIndicator(true);
      } catch {
        // ignore
      }
    }, 400);
    return () => clearTimeout(t);
  }, [codeBuffer, editorLang, notesBuffer, selectedItemId]);

  // Session timer — pauses automatically when tab is hidden
  useEffect(() => {
    const id = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [selectedItemId]);

  // Close queue switcher on outside click
  useEffect(() => {
    if (!queueMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (queueMenuRef.current && !queueMenuRef.current.contains(e.target as Node)) {
        setQueueMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [queueMenuOpen]);

  // DSA Cmd+Enter Run & Cmd+Shift+Enter Submit (BUG-13 Pyodide WASM + BUG-14 /api/execute)
  const handleRunLocalCheck = useCallback(async (): Promise<boolean> => {
    setHasRunOnce(true);
    setMobilePane("output");
    const nonEmptyLines = codeBuffer
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#") && !l.startsWith("//")).length;
    if (nonEmptyLines < 2) {
      setConsecutiveMisses((c) => c + 1);
      setRunOutput({
        status: "needs_review",
        judged: false,
        badgeLabel: "Needs input",
        message: "Buffer is still at starter template. Write your core invariant before running.",
        showFixPrompt: false,
        latencyMs: 12,
        judgeResult: null,
        isSubmitRun: false,
      });
      return false;
    }

    const tier = catalog?.entitlementTier ?? "starter";
    if (editorLang === "python") {
      if (!consumeStarterWasmRunIfLimited(tier).allowed) {
        setDailyLimitModal({
          open: true,
          message:
            "Starter accounts include 15 browser WASM Python runs/day. Upgrade to Pro for unlimited browser runs.",
        });
        return false;
      }
      const publicCases = (activeCatalogItem?.test_cases ?? []).filter(
        (tc) => Array.isArray(tc.args),
      );
      if (activeCatalogItem?.judge_spec && publicCases.length > 0) {
        setRunOutput({
          status: "idle",
          judged: false,
          badgeLabel: null,
          message: `Running ${publicCases.length} public test cases in Python WASM...`,
          showFixPrompt: false,
          latencyMs: 0,
          judgeResult: null,
          isSubmitRun: false,
        });
        const jRes = await runPythonJudgeInWasm(
          codeBuffer,
          activeCatalogItem.judge_spec,
          publicCases.map((tc) => ({
            id: tc.name,
            args: tc.args ?? [],
            expected: tc.expected,
            visibility: tc.visibility ?? "public",
          })),
          3000,
        );
        const firstFailIdx = jRes.cases.findIndex((c) => !c.passed);
        setSelectedCaseIdx(firstFailIdx >= 0 ? firstFailIdx : 0);
        if (jRes.verdict === "PASS") {
          setConsecutiveMisses(0);
          setRunOutput({
            status: "passed",
            judged: false,
            badgeLabel: "Self-check passed",
            message: `Self-checked (not verified): Passed ${jRes.passedCount}/${jRes.totalCount} public test cases in browser WASM.${sandboxConfigured ? " Press Submit (⌘⇧↵) for server-side verification." : ""}`,
            showFixPrompt: false,
            latencyMs: jRes.elapsedMs,
            judgeResult: jRes,
            isSubmitRun: false,
          });
        } else {
          setConsecutiveMisses((c) => c + 1);
          setRunOutput({
            status: "needs_review",
            judged: false,
            badgeLabel: "Self-check failed",
            message: `Self-checked (not verified) · ${jRes.verdict}: ${jRes.passedCount}/${jRes.totalCount} public test cases passed.`,
            showFixPrompt: false,
            latencyMs: jRes.elapsedMs,
            judgeResult: jRes,
            isSubmitRun: false,
          });
        }
        return jRes.verdict === "PASS";
      }

      setRunOutput({
        status: "idle",
        judged: false,
        badgeLabel: null,
        message: "Running Python in browser WASM (3.0s limit)...",
        showFixPrompt: false,
        latencyMs: 0,
        judgeResult: null,
        isSubmitRun: false,
      });
      const wasmRes = await runPythonInWasm(codeBuffer, 3000);
      if (wasmRes.ok) {
        setConsecutiveMisses(0);
        setRunOutput({
          status: "passed",
          judged: false,
          badgeLabel: "Self-check passed",
          message: wasmRes.stdout
            ? `WASM stdout:\n${wasmRes.stdout}`
            : `Python WASM executed cleanly (${nonEmptyLines} lines).${sandboxConfigured ? " Press Submit (⌘⇧↵) to grade recall." : ""}`,
          showFixPrompt: false,
          latencyMs: wasmRes.elapsedMs,
          judgeResult: null,
          isSubmitRun: false,
        });
      } else {
        setConsecutiveMisses((c) => c + 1);
        setRunOutput({
          status: "needs_review",
          judged: false,
          badgeLabel: "Self-check failed",
          message: wasmRes.stderr || "Python execution error.",
          showFixPrompt: false,
          latencyMs: wasmRes.elapsedMs,
          judgeResult: null,
          isSubmitRun: false,
        });
      }
      return wasmRes.ok;
    }

    // Remote C++ / Java / Go execution via /api/execute
    const t0 = performance.now();
    setRunOutput({
      status: "idle",
      judged: false,
      badgeLabel: null,
      message: `Compiling & running ${editorLang.toUpperCase()} in remote sandbox...`,
      showFixPrompt: false,
      latencyMs: 0,
      judgeResult: null,
      isSubmitRun: false,
    });
    const execRes = await apiFetch<{
      ok?: boolean;
      stdout?: string;
      stderr?: string;
      message?: string;
    }>("/api/execute", {
      method: "POST",
      body: { language: editorLang, code: codeBuffer, stdin: "" },
    });
    const elapsedMs = Math.round(performance.now() - t0);
    if (execRes.status === 402) {
      setDailyLimitModal({
        open: true,
        message:
          execRes.data?.message ??
          "Remote C++, Java, and Go execution is included in Cadence Pro (50/day) and Elite (250/day).",
      });
      setRunOutput({
        ...deriveConsoleState({
          sandboxConfigured,
          hasJudgeSpec: Boolean(activeCatalogItem?.judge_spec),
          submitAttempted: false,
          httpStatus: 402,
          serverCode: null,
          verdict: null,
          message: "Remote compiled-language sandbox requires Cadence Pro or Elite.",
        }),
        latencyMs: elapsedMs,
        judgeResult: null,
        isSubmitRun: false,
      });
      return false;
    }
    if (execRes.ok && execRes.data?.ok) {
      setConsecutiveMisses(0);
      setRunOutput({
        status: "passed",
        judged: false,
        badgeLabel: "Self-check passed",
        message: execRes.data.stdout || `${editorLang.toUpperCase()} executed cleanly.`,
        showFixPrompt: false,
        latencyMs: elapsedMs,
        judgeResult: null,
        isSubmitRun: false,
      });
      return true;
    } else {
      setConsecutiveMisses((c) => c + 1);
      setRunOutput({
        status: "unavailable",
        judged: false,
        badgeLabel: "Not graded",
        message: execRes.data?.stderr ?? execRes.error ?? "Sandbox execution failed.",
        showFixPrompt: false,
        latencyMs: elapsedMs,
        judgeResult: null,
        isSubmitRun: false,
      });
      return false;
    }
  }, [activeCatalogItem, catalog?.entitlementTier, codeBuffer, editorLang, sandboxConfigured]);

  const handleSubmitDsa = useCallback(async () => {
    setHasRunOnce(true);
    setMobilePane("output");

    if (!sandboxConfigured) {
      setShowFsrs(false);
      setRunOutput({
        ...deriveConsoleState({
          sandboxConfigured: false,
          hasJudgeSpec: true,
          submitAttempted: true,
          httpStatus: null,
          serverCode: null,
          verdict: null,
        }),
        latencyMs: 0,
        judgeResult: null,
        isSubmitRun: true,
      });
      return;
    }

    const nonEmptyLines = codeBuffer
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#") && !l.startsWith("//")).length;
    if (nonEmptyLines < 2) {
      setShowFsrs(false);
      setConsecutiveMisses((c) => c + 1);
      setRunOutput({
        status: "needs_review",
        judged: false,
        badgeLabel: "Needs input",
        message: "Write your solution before submitting.",
        showFixPrompt: false,
        latencyMs: 0,
        judgeResult: null,
        isSubmitRun: true,
      });
      return;
    }

    if (activeCatalogItem?.judge_spec && selectedItemId) {
      setShowFsrs(false);
      setRunOutput({
        status: "idle",
        judged: false,
        badgeLabel: null,
        message: "Running server-side verification (public + hidden test cases)...",
        showFixPrompt: false,
        latencyMs: 0,
        judgeResult: null,
        isSubmitRun: true,
      });
      const submitRes = await apiFetch<{
        verdict?: "PASS" | "WA" | "TLE" | "RE" | "CE";
        code?: string;
        passedCases?: number;
        totalCases?: number;
        runtimeMs?: number;
        failureSummary?: string | null;
        message?: string;
        error?: string;
      }>("/api/judge/submit", {
        method: "POST",
        body: {
          itemId: selectedItemId,
          language: editorLang,
          code: codeBuffer,
          hintsUsed: Math.min(2, hintsUnlockedCount),
        },
      });

      if (!submitRes.ok || !submitRes.data?.verdict) {
        if (submitRes.status === 402) {
          setDailyLimitModal({
            open: true,
            message:
              submitRes.data?.message ??
              "Upgrade to unlock full automated judging for this tier.",
          });
        }
        setShowFsrs(false);
        setRunOutput({
          ...deriveConsoleState({
            sandboxConfigured,
            hasJudgeSpec: true,
            submitAttempted: true,
            httpStatus: submitRes.status || 500,
            serverCode: submitRes.data?.code ?? null,
            verdict: null,
            message:
              submitRes.data?.message ??
              submitRes.data?.error ??
              submitRes.error ??
              "Server-side verification failed. Please retry.",
          }),
          latencyMs: 0,
          judgeResult: null,
          isSubmitRun: true,
        });
        return;
      }

      const { verdict, passedCases = 0, totalCases = 0, runtimeMs = 0, failureSummary } =
        submitRes.data;

      if (verdict === "PASS") {
        setConsecutiveMisses(0);
        setShowFsrs(true);
        setRunOutput({
          ...deriveConsoleState({
            sandboxConfigured,
            hasJudgeSpec: true,
            submitAttempted: true,
            httpStatus: submitRes.status,
            serverCode: null,
            verdict,
            message: `Verified on server: All ${passedCases}/${totalCases} test cases passed (${runtimeMs}ms). Grade your recall (1–4) to lock your next FSRS-6 interval.`,
          }),
          latencyMs: runtimeMs,
          judgeResult: null,
          isSubmitRun: true,
        });
      } else {
        setConsecutiveMisses((c) => c + 1);
        setShowFsrs(false);
        setRunOutput({
          ...deriveConsoleState({
            sandboxConfigured,
            hasJudgeSpec: true,
            submitAttempted: true,
            httpStatus: submitRes.status,
            serverCode: null,
            verdict,
            message: `Server verdict ${verdict}: ${passedCases}/${totalCases} test cases passed.${failureSummary ? ` ${failureSummary}` : ""}`,
          }),
          latencyMs: runtimeMs,
          judgeResult: null,
          isSubmitRun: true,
        });
      }
      return;
    }

    // Fallback for items without judge_spec: run local/remote check
    const remoteOk = await handleRunLocalCheck();
    setShowFsrs(remoteOk);
  }, [activeCatalogItem, codeBuffer, editorLang, handleRunLocalCheck, hintsUnlockedCount, sandboxConfigured, selectedItemId]);

  useEffect(() => {
    if (activeSqlDrill || activeCoreCsCard) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === "Enter") {
        e.preventDefault();
        handleSubmitDsa();
      } else if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        handleRunLocalCheck();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeCoreCsCard, activeSqlDrill, handleRunLocalCheck, handleSubmitDsa]);

  // Split pane drag handler
  function startResize(e: React.MouseEvent) {
    e.preventDefault();
    draggingRef.current = true;
    const onMove = (mv: MouseEvent) => {
      if (!draggingRef.current || !splitContainerRef.current) return;
      const rect = splitContainerRef.current.getBoundingClientRect();
      const nextPct = Math.min(55, Math.max(30, ((mv.clientX - rect.left) / rect.width) * 100));
      setSplitPct(nextPct);
    };
    const onUp = () => {
      draggingRef.current = false;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      try {
        window.localStorage.setItem("cadence-studio-split", String(Math.round(splitPct)));
      } catch {
        // ignore
      }
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  const handleRunAutopsy = useCallback(async () => {
    if (autopsyBusy) return;
    setAutopsyBusy(true);
    const res = await apiFetch<{
      ok?: boolean;
      code?: string;
      message?: string;
      error?: string;
      hints?: string[];
      complexity_target?: { time: string; space: string };
      bundle?: {
        bundle_version: 2;
        prompt_id: string;
        dsa_problems: Array<{
          id: string;
          title: string;
          statement_md: string;
          constraints: string[];
        }>;
      };
    }>("/api/ai/generate", {
      method: "POST",
      body: {
        mode: "mistake_autopsy",
        topicName: primarySkillName,
        subskillId: primarySkillId,
        targetLanguage: editorLang === "sql" ? "python" : editorLang,
        difficultyLabel:
          (activeCatalogItem as { difficulty_label?: "easy" | "medium" | "hard" } | undefined)
            ?.difficulty_label ?? "medium",
        userCode: codeBuffer,
      },
    });
    setAutopsyBusy(false);

    if (res.status === 402) {
      setDailyLimitModal({
        open: true,
        message:
          res.data?.message ??
          "AI Mistake Autopsy is included in Cadence Pro (40/mo) and Elite (150/mo).",
      });
      return;
    }

    if (res.status === 400 && res.data?.code === "SKILL_REQUIRED") {
      pushToast({
        title: "Skill required",
        description: `Could not match "${primarySkillName}" to a DAG skill.`,
        tone: "error",
      });
      return;
    }

    if (!res.ok || !res.data?.bundle?.dsa_problems?.[0]) {
      pushToast({
        title: "Mistake autopsy unavailable",
        description: res.data?.message ?? res.data?.error ?? res.error ?? "Please retry.",
        tone: "error",
      });
      return;
    }

    setAutopsyResult({
      bundle: res.data.bundle,
      hints: res.data.hints ?? [],
      complexityTarget: res.data.complexity_target ?? { time: "O(n)", space: "O(n)" },
    });
    setAutopsyDrawerOpen(true);
  }, [activeCatalogItem, autopsyBusy, codeBuffer, editorLang, primarySkillId, primarySkillName, pushToast]);

  const handleAddAutopsyToPractice = useCallback(async () => {
    if (!autopsyResult || autopsySaving) return;
    setAutopsySaving(true);
    const res = await apiFetch<{ ok?: boolean; errors?: string[]; message?: string }>(
      "/api/bridge/import",
      {
        method: "POST",
        body: {
          mode: "commit",
          payloadJson: JSON.stringify(autopsyResult.bundle),
          clientEventId: makeClientEventId("autopsy-commit"),
        },
      },
    );
    setAutopsySaving(false);
    if (!res.ok || res.data?.ok === false) {
      pushToast({
        title: "Could not add drill to Practice",
        description: res.data?.errors?.[0] ?? res.data?.message ?? res.error ?? "Please retry.",
        tone: "error",
      });
      return;
    }
    await refreshCatalog();
    setAutopsyDrawerOpen(false);
    pushToast({ title: "Added to Practice", tone: "success" });
  }, [autopsyResult, autopsySaving, pushToast, refreshCatalog]);

  const handleCommitFsrs = useCallback(
    async (grade: FsrsGrade) => {
      if (!selectedItemId || busy) return;
      setBusy(true);
      const solved = grade >= 2;

      // For Core CS flashcards, record a server-side unverified recall submission first (T3)
      if (activeCoreCsCard) {
        await apiFetch("/api/judge/submit", {
          method: "POST",
          body: {
            itemId: selectedItemId,
            language: "core_cs",
            code: "self-recall",
            hintsUsed: Math.min(2, hintsUnlockedCount),
            selfReportedPassed: solved,
          },
        });
      } else if (!solved && !runOutput.isSubmitRun && sandboxConfigured) {
        // Logging a DSA miss without a prior submit: submit current buffer server-side when a sandbox exists
        await apiFetch("/api/judge/submit", {
          method: "POST",
          body: {
            itemId: selectedItemId,
            language: editorLang,
            code: codeBuffer || "# incomplete",
            hintsUsed: Math.min(2, hintsUnlockedCount),
          },
        });
      }

      // Optimistic queue progress update
      if (solved) optimisticCompletePlanItem(selectedItemId);

      const res = await apiFetch<
        AttemptFeedbackPayload & {
          message?: string;
          recorded?: "miss" | "verified-pass" | "unverified-pass";
          evidenceTier?: string;
        }
      >("/api/attempts", {
        method: "POST",
        body: {
          clientEventId: makeClientEventId("studio"),
          itemId: selectedItemId,
          elapsedMinutes: Math.max(1, Math.round(elapsedSec / 60)),
          tacticArm: `linucb_arm_${pedagogySelection.armIndex}`,
          failureTags: solved ? [] : ["wrong_pattern"],
        },
      });
      setBusy(false);

      if (res.status === 402) {
        setDailyLimitModal({
          open: true,
          message:
            res.data?.message ??
            "Starter accounts include 3 logged drills per UTC day. Upgrade to Pro for unlimited daily drills.",
        });
        return;
      }

      // BUG-11: Update & persist 4-Arm LinUCB pedagogy bandit on drill submission
      const reward = solved ? Math.max(0.2, 1 - hintsUnlockedCount * 0.25) : 0;
      const arm = banditArmsRef.current[pedagogySelection.armIndex];
      if (arm) {
        const fatigue = Math.min(1, elapsedSec / 2700);
        updateLinUcbArm(arm, [1, activeMasteryNorm, activeDiffNorm, fatigue], reward);
        try {
          window.localStorage.setItem(
            "cadence-bandit-arms-v1",
            JSON.stringify(
              banditArmsRef.current.map((a) => ({
                AInv: Array.from(a.AInv),
                b: Array.from(a.b),
              })),
            ),
          );
        } catch {
          // ignore
        }
      }

      if (!res.ok) {
        pushToast({
          title: "Attempt not saved",
          description: res.error ?? "The server could not record your attempt. Please retry rating.",
          tone: "error",
        });
        return;
      }

      const nextReviewDays = res.data?.feedback?.nextReviewDays;
      const nextText = nextReviewDays ? formatNextReview(nextReviewDays) : "Interval updated";
      const gradeLabel = grade === 1 ? "Again" : grade === 2 ? "Hard" : grade === 3 ? "Good" : "Easy";
      if (res.data?.recorded === "miss") {
        pushToast({
          title: "Recorded as a miss · not server-verified",
          description: nextText ?? "Interval updated",
          tone: "neutral",
        });
      } else {
        pushToast({
          title: `Rated ${gradeLabel} · ${nextText}`,
          tone: solved ? "success" : "neutral",
        });
      }

      setSessionSummary((prev) => ({
        ...prev,
        done: prev.done + (solved ? 1 : 0),
        misses: prev.misses + (solved ? 0 : 1),
      }));

      const adv = advanceQueue(planItems, selectedItemId, grade);
      await refreshPlan();
      if (adv.sessionComplete) {
        setSessionSummary((prev) => ({ ...prev, completed: true }));
        setPeakEndOpen(true);
      } else if (adv.nextItemId) {
        setSelectedItemId(adv.nextItemId);
      }
    },
    [
      activeCoreCsCard,
      activeDiffNorm,
      activeMasteryNorm,
      busy,
      codeBuffer,
      editorLang,
      elapsedSec,
      hintsUnlockedCount,
      optimisticCompletePlanItem,
      pedagogySelection.armIndex,
      planItems,
      pushToast,
      refreshPlan,
      runOutput.isSubmitRun,
      sandboxConfigured,
      selectedItemId,
    ],
  );

  const handleSkipDrill = useCallback(() => {
    const adv = advanceQueue(planItems, selectedItemId, "skip");
    setSessionSummary((prev) => ({ ...prev, skipped: prev.skipped + 1 }));
    if (adv.nextItemId && adv.nextItemId !== selectedItemId) {
      setSelectedItemId(adv.nextItemId);
      pushToast({ title: "Skipped for now · moved to next item in queue", tone: "info" });
    } else {
      pushToast({ title: "This is the last remaining item in today's queue", tone: "info" });
    }
  }, [planItems, pushToast, selectedItemId]);

  async function handlePullBonusDrill() {
    setPullingBonus(true);
    const res = await apiFetch("/api/plan/pull-forward", { method: "POST", body: {} });
    setPullingBonus(false);
    setPeakEndOpen(false);
    if (res.ok) {
      pushToast({ title: "Pulled 1 bonus drill into Today's Queue", tone: "success" });
      await refreshPlan();
    } else {
      pushToast({
        title: "No bonus drill available right now",
        description: res.error ?? undefined,
        tone: "info",
      });
    }
  }

  const plannedSubskillCount = useMemo(() => {
    const s = new Set<string>();
    for (const p of planToday?.plans ?? []) {
      for (const it of p.items) {
        for (const sub of it.subskills) s.add(sub);
      }
    }
    for (const it of planItems) {
      for (const sub of it.subskills) s.add(sub);
    }
    return s.size || Math.min(23, planToday?.summary?.totalSkills ?? 120);
  }, [planItems, planToday?.plans, planToday?.summary?.totalSkills]);

  const datedPlan = useMemo(
    () =>
      buildDatedPlanSummary({
        sprintDays: planToday?.summary?.sprintDays ?? me?.profile.sprint_days ?? 15,
        dayNumber: planToday?.summary?.dayNumber ?? 1,
        dailyMinutes: me?.profile.sprint_daily_minutes ?? 120,
        plannedSkillsCount: plannedSubskillCount,
        totalDagSkills: planToday?.summary?.totalSkills ?? 120,
      }),
    [
      me?.profile.sprint_daily_minutes,
      me?.profile.sprint_days,
      planToday?.summary?.dayNumber,
      planToday?.summary?.sprintDays,
      planToday?.summary?.totalSkills,
      plannedSubskillCount,
    ],
  );

  if (authLoading || (planLoading && !planToday)) {
    return <StudioSkeleton />;
  }

  const mm = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
  const ss = String(elapsedSec % 60).padStart(2, "0");
  const progressRatio = totalCount > 0 ? completedCount / totalCount : 0;
  const displayTitle = strictMode
    ? `${activeCatalogItem?.domain?.toUpperCase() ?? "DSA"} Problem (Strict Mode)`
    : (activeCatalogItem?.title ?? activeCoreCsCard?.prompt.slice(0, 64) ?? "Today's Focus Studio");

  return (
    <div className="flex h-[calc(100vh-48px)] md:h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-ink)] overflow-hidden">
      {/* 48px Top Studio Bar + 2px Progress Hairline */}
      <header className="shrink-0 bg-[var(--bg-surface)] border-b border-[var(--border-hairline)] z-[var(--z-sticky)]">
        <div className="flex h-12 items-center justify-between gap-3 px-4">
          {/* Left: Queue Switcher + Skill Link */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="relative" ref={queueMenuRef}>
              <button
                type="button"
                onClick={() => setQueueMenuOpen((o) => !o)}
                aria-expanded={queueMenuOpen}
                className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 font-mono text-[12px] font-semibold tabular-nums text-[var(--text-ink)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <span>
                  Queue · {totalCount === 0 ? 0 : Math.min(completedCount + 1, totalCount)} of{" "}
                  {totalCount}
                </span>
                <ChevronDown size={13} className="text-[var(--text-muted)]" />
              </button>

              {queueMenuOpen && (
                <div
                  role="menu"
                  className="absolute left-0 top-full z-[var(--z-popover)] mt-1 w-[300px] rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-1.5 shadow-[var(--shadow-popover)]"
                >
                  {planItems.length === 0 ? (
                    <div className="px-3 py-4 text-[12.5px] text-[var(--text-muted)]">
                      Queue cleared for today.
                    </div>
                  ) : (
                    planItems.map((it, idx) => {
                      const meta = catalogItemMap.get(it.item_id);
                      const isSel = it.item_id === selectedItemId;
                      return (
                        <button
                          key={it.item_id}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setSelectedItemId(it.item_id);
                            setQueueMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-left text-[12.5px] border-0 cursor-pointer ${
                            isSel
                              ? "bg-[var(--bg-hover)] text-[var(--text-ink)] font-semibold"
                              : "bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            {it.completed ? (
                              <CheckCircle2
                                size={14}
                                className="shrink-0 text-[var(--status-confirmed)]"
                              />
                            ) : (
                              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                                {(it.position ?? idx) + 1}.
                              </span>
                            )}
                            <span
                              className={`truncate ${
                                it.completed ? "line-through text-[var(--text-muted)]" : ""
                              }`}
                            >
                              {meta?.title ?? it.item_id}
                            </span>
                          </span>
                          <span className="font-mono text-[10.5px] text-[var(--text-muted)] shrink-0">
                            {it.expected_minutes}m
                          </span>
                        </button>
                      );
                    })
                  )}
                  <div className="mt-1 border-t border-[var(--border-hairline)] pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setQueueMenuOpen(false);
                        void handlePullBonusDrill();
                      }}
                      className="flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-[12px] font-medium text-[var(--brand-text)] hover:bg-[var(--brand-soft)] bg-transparent border-0 cursor-pointer"
                    >
                      <FastForward size={13} />
                      Pull 1 bonus drill forward
                    </button>
                  </div>
                </div>
              )}
            </div>

            {!strictMode && primarySkillId && (
              <Link
                href={`/roadmap?skill=${encodeURIComponent(primarySkillId)}`}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-ink)] no-underline truncate max-w-[200px]"
              >
                {primarySkillName}
              </Link>
            )}
          </div>

          {/* Center: Ambient / Strict Timer */}
          <div
            className={`hidden md:flex items-center gap-2 font-mono text-[12px] tabular-nums transition-opacity ${
              strictMode
                ? "text-[var(--brand-text)] font-semibold opacity-100"
                : "text-[var(--text-muted)] opacity-55 hover:opacity-100"
            }`}
          >
            <span>
              {mm}:{ss}
            </span>
            {strictMode && <Badge variant="bottleneck">Strict</Badge>}
            {!strictMode &&
              (struggleAssessment.state === "WHEEL_SPINNING" ||
                struggleAssessment.state === "FRUSTRATION_RISK") && (
                <Badge
                  variant="provisional"
                  title="Adaptive pacing suggestion based on recent attempts"
                >
                  {struggleAssessment.intervention === "INJECT_PREREQ_BRIDGE"
                    ? "Switch to Micro-Lesson"
                    : "Worked Trace Ready"}
                </Badge>
              )}
          </div>

          {/* Right: I don't know / Skip + Micro-Lesson Toggle + Strict Mode Switch */}
          <div className="flex items-center gap-2">
            {selectedItemId && !sessionSummary.completed && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCommitFsrs(1)}
                  className="hidden sm:inline-flex h-7 items-center gap-1 rounded-[6px] border border-[var(--border-hairline)] bg-transparent px-2 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)] cursor-pointer"
                >
                  I don&apos;t know
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSkipDrill}
                  className="hidden sm:inline-flex h-7 items-center gap-1 rounded-[6px] border border-[var(--border-hairline)] bg-transparent px-2 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-ink)] cursor-pointer"
                >
                  Skip
                </button>
              </>
            )}
            {!strictMode && !activeCoreCsCard && (
              <Button
                variant={showLessonMode ? "secondary" : "ghost"}
                size="sm"
                onClick={() => setShowLessonMode((v) => !v)}
              >
                <BookOpen size={13} />
                <span className="hidden sm:inline">
                  {showLessonMode ? "Back to Drill" : "Micro-Lesson"}
                </span>
              </Button>
            )}
            <button
              type="button"
              role="switch"
              aria-checked={strictMode}
              aria-label="Strict Mode"
              onClick={() => {
                if (strictMode) {
                  setStrictMode(false);
                } else {
                  setStrictConfirmOpen(true);
                }
              }}
              className={`inline-flex h-7 items-center gap-1.5 rounded-[6px] border px-2.5 text-[12px] font-medium cursor-pointer transition-colors ${
                strictMode
                  ? "border-[var(--brand-fill)] bg-[var(--brand-soft)] text-[var(--brand-text)]"
                  : "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-ink)]"
              }`}
            >
              {strictMode ? <Lock size={12} /> : <ShieldAlert size={12} />}
              <span>Strict Mode</span>
            </button>
          </div>
        </div>
        <HairlineProgress
          ratio={progressRatio}
          label={`Today's queue progress: ${completedCount} of ${totalCount} completed`}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-1.5 text-[12px] text-[var(--text-secondary)]">
          <span className="font-medium text-[var(--text-ink)]">{datedPlan.headline}</span>
          <Link
            href="/roadmap"
            className="text-[11.5px] text-[var(--text-muted)] hover:text-[var(--brand-text)] no-underline"
          >
            View full 120-skill map →
          </Link>
        </div>
        {sessionSummary.completed && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-[13px]">
            <div className="flex flex-wrap items-center gap-3">
              <Badge variant="confirmed">Session Complete</Badge>
              <span className="text-[var(--text-ink)] font-medium">
                {sessionSummary.done} drills done · {sessionSummary.misses} misses
                {sessionSummary.skipped > 0 ? ` · ${sessionSummary.skipped} skipped` : ""}
              </span>
              <span className="text-[var(--text-secondary)]">
                Tomorrow&apos;s queue has been updated with your FSRS-6 review intervals
                {sessionSummary.misses > 0 ? " and missed-skill reinforcement." : "."}
              </span>
            </div>
            <Button variant="secondary" size="sm" onClick={() => void handlePullBonusDrill()}>
              Pull 1 bonus drill
            </Button>
          </div>
        )}
      </header>

      {/* BODY: Micro-Lesson (Delta 01), Route R05 (SQL), Route R06 (Core CS), or Route R04 (DSA IDE) */}
      {showLessonMode && !strictMode ? (
        <MicroLessonStepper
          lesson={activeMicroLesson}
          onStartDrill={() => {
            setShowLessonMode(false);
            if (activeMicroLesson.guided_skeleton_python && editorLang === "python") {
              setSkeletonMode("skeleton");
              setCodeBuffer(activeMicroLesson.guided_skeleton_python);
            }
          }}
        />
      ) : activeSqlDrill ? (
        <div className="flex-1 min-h-0">
          <SqlDrillRunner
            drill={activeSqlDrill}
            fsrsCard={activeFsrsCard}
            onAttemptLogged={() => {
              optimisticCompletePlanItem(activeSqlDrill.id);
              void refreshPlan();
            }}
            onFlagged={(id) => {
              optimisticFlagItem(id);
              pushToast({ title: "Drill flagged for review", tone: "info" });
            }}
          />
        </div>
      ) : activeCoreCsCard ? (
        <CoreCsScenarioPanel
          card={activeCoreCsCard}
          skillName={primarySkillName}
          fsrsOptions={fsrsOptions}
          busy={busy}
          onRate={(g) => void handleCommitFsrs(g)}
        />
      ) : (
        /* Route R04: Focus Studio — DSA IDE Mode (42/58 Resizable Split Pane) */
        <div className="flex flex-1 min-h-0 flex-col">
          {/* Mobile 3-Segment Switcher (<1024px) */}
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 lg:hidden">
            <SegmentedTabs
              ariaLabel="Studio pane"
              value={mobilePane}
              onChange={(v) => setMobilePane(v as "problem" | "code" | "output")}
              tabs={[
                { id: "problem", label: "Problem" },
                { id: "code", label: "Code" },
                { id: "output", label: "Output" },
              ]}
            />
            <Button variant="primary" size="sm" onClick={handleSubmitDsa}>
              Submit
            </Button>
          </div>

          <div ref={splitContainerRef} className="flex flex-1 min-h-0 overflow-hidden">
            {/* LEFT PANE (42% desktop) */}
            <section
              aria-label="Problem and Playbook"
              className={`flex flex-col min-h-0 border-r border-[var(--border-hairline)] bg-[var(--bg-canvas)] ${
                mobilePane === "problem" ? "flex w-full lg:w-auto" : "hidden lg:flex"
              }`}
              style={{ width: undefined, flexBasis: `${splitPct}%`, flexShrink: 0 }}
            >
              <UnderlineTabs
                ariaLabel="Problem tabs"
                value={strictMode && (leftTab === "playbook" || leftTab === "hints") ? "problem" : leftTab}
                onChange={(v) => setLeftTab(v as "playbook" | "problem" | "hints" | "notes")}
                tabs={[
                  {
                    id: "playbook",
                    label: WORKSPACE_COPY["studio.tab.playbook"],
                    disabled: strictMode,
                    lockedTitle: "Locked in Strict Mode",
                  },
                  { id: "problem", label: WORKSPACE_COPY["studio.tab.problem"] },
                  {
                    id: "hints",
                    label: WORKSPACE_COPY["studio.tab.hints"],
                    badge: `${hintsUnlockedCount}/3`,
                    disabled: strictMode,
                    lockedTitle: "Locked in Strict Mode",
                  },
                  { id: "notes", label: WORKSPACE_COPY["studio.tab.notes"] },
                ]}
              />

              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h1 className="type-h2 m-0 text-[var(--text-ink)]">{displayTitle}</h1>
                    {!strictMode && activeCatalogItem?.url && (
                      <a
                        href={activeCatalogItem.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--brand-text)] no-underline hover:underline"
                      >
                        Open prompt
                        <ExternalLink size={12} />
                      </a>
                    )}
                  </div>
                  {activePlanItem && (
                    <p className="m-0 text-[12.5px] text-[var(--text-muted)]">
                      {explainPlanItemReason({
                        badge: activePlanItem.badge,
                        skillName: primarySkillName,
                      })}
                    </p>
                  )}
                </div>

                {leftTab === "playbook" && !strictMode && (
                  <PatternPlaybookView playbook={playbook} strictMode={strictMode} />
                )}

                {(leftTab === "problem" || (strictMode && (leftTab === "playbook" || leftTab === "hints"))) && (
                  <div className="space-y-4">
                    {activeCatalogItem?.locked ? (
                      <div className="rounded-[8px] border border-[var(--brand-border)] bg-[var(--brand-soft)] p-5 space-y-3">
                        <div className="flex items-center gap-2">
                          <Lock size={14} className="text-[var(--brand-text)]" />
                          <span className="type-micro text-[var(--brand-text)]">
                            {(activeCatalogItem.requiredTier ?? "pro").toUpperCase()} TIER REQUIRED
                          </span>
                        </div>
                        <p className="m-0 text-[13.5px] leading-[1.6] text-[var(--text-ink)]">
                          <strong>{displayTitle}</strong> is part of the{" "}
                          {activeCatalogItem.requiredTier === "elite" ? "Cadence Elite" : "Cadence Pro"}{" "}
                          curriculum. Upgrade to unlock the full problem statement and automated judging.
                        </p>
                        <Link
                          href={`/pricing?plan=${activeCatalogItem.requiredTier ?? "pro"}`}
                          className="cadence-btn-primary inline-flex h-8 items-center gap-1.5 px-3 text-[12.5px] no-underline"
                        >
                          View {activeCatalogItem.requiredTier === "elite" ? "Elite" : "Pro"} plans
                        </Link>
                      </div>
                    ) : (
                      <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3 text-[13.5px] leading-[1.6] text-[var(--text-secondary)]">
                        {activeCatalogItem?.statement_md ? (
                          <SimpleMarkdown markdown={activeCatalogItem.statement_md} />
                        ) : (
                          <p className="m-0">
                            Implement an optimal solution for{" "}
                            <strong className="text-[var(--text-ink)]">{displayTitle}</strong>. Focus
                            on state invariants, boundary inputs, and clean complexity before coding.
                          </p>
                        )}
                        {activeCatalogItem?.judge_spec?.entry_fn && (
                          <div className="rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 font-mono text-[12px] text-[var(--text-ink)]">
                            Required entry function:{" "}
                            <span className="text-[var(--brand-text)]">
                              {activeCatalogItem.judge_spec.entry_fn}
                            </span>
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2 pt-1">
                          <Badge variant="neutral">
                            Target time: {activeCatalogItem?.par_minutes ?? 20} min
                          </Badge>
                          {!strictMode && (
                            <Badge variant="neutral">Target: {playbook.complexity}</Badge>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {leftTab === "hints" && !strictMode && (
                  <HintLadder
                    hints={hintsList}
                    strictMode={strictMode}
                    hasRunOnce={hasRunOnce}
                    onUnlock={(tier) => setHintsUnlockedCount((c) => Math.max(c, tier))}
                  />
                )}

                {leftTab === "notes" && (
                  <div className="space-y-2">
                    <label
                      htmlFor="studio-notes"
                      className="block type-micro text-[var(--text-muted)]"
                    >
                      PERSONAL INVARIANT NOTES
                    </label>
                    <textarea
                      id="studio-notes"
                      rows={10}
                      value={notesBuffer}
                      onChange={(e) => setNotesBuffer(e.target.value)}
                      placeholder={WORKSPACE_COPY["empty.notes"]}
                      className="w-full rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3 text-[13.5px] leading-[1.6] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-fill)]"
                    />
                  </div>
                )}
              </div>
            </section>

            {/* 6px Resizable Divider Handle */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize studio panes"
              onMouseDown={startResize}
              className="hidden lg:flex w-1.5 shrink-0 cursor-col-resize items-center justify-center bg-transparent hover:bg-[var(--brand-soft)] group"
            >
              <span className="h-8 w-[2px] rounded-full bg-[var(--border-hairline)] group-hover:bg-[var(--brand-fill)]" />
            </div>

            {/* RIGHT PANE (58% desktop): CodeMirror IDE + Resizable Test Console + FSRS Bar */}
            <section
              aria-label="Code editor and test console"
              className={`flex flex-1 min-w-0 min-h-0 flex-col bg-[var(--bg-canvas)] ${
                mobilePane === "problem" ? "hidden lg:flex" : "flex"
              }`}
            >
              {/* 40px Editor Chrome Toolbar */}
              <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3">
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Programming language"
                    value={editorLang}
                    onChange={(e) => setCustomLang(e.target.value as EditorLanguage)}
                    className="h-7 rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 text-[12px] font-medium text-[var(--text-ink)] cursor-pointer"
                  >
                    {availableLangs.includes("python") && <option value="python">Python 3</option>}
                    {availableLangs.includes("cpp") && <option value="cpp">C++</option>}
                    {availableLangs.includes("java") && <option value="java">Java</option>}
                    {availableLangs.includes("go") && <option value="go">Go</option>}
                  </select>
                  {!strictMode && activeMicroLesson.guided_skeleton_python && editorLang === "python" && (
                    <SegmentedTabs
                      ariaLabel="Starter scaffolding mode"
                      value={skeletonMode}
                      onChange={(next) => {
                        const modeVal = next as "skeleton" | "blank";
                        setSkeletonMode(modeVal);
                        setCodeBuffer(
                          modeVal === "skeleton"
                            ? (activeMicroLesson.guided_skeleton_python ?? "")
                            : getStarterCode(editorLang, activeCatalogItem?.title ?? "Algorithm Drill"),
                        );
                      }}
                      tabs={[
                        { id: "skeleton", label: "Skeleton" },
                        { id: "blank", label: "Blank" },
                      ]}
                      className="h-7"
                    />
                  )}
                  {savedIndicator && (
                    <span className="hidden sm:inline font-mono text-[11px] text-[var(--text-muted)]">
                      Saved locally
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <Button variant="ghost" size="sm" onClick={() => setResetConfirmOpen(true)}>
                    <RotateCcw size={12} />
                    <span className="hidden sm:inline">Reset</span>
                  </Button>
                  <Button variant="secondary" size="sm" onClick={handleRunLocalCheck}>
                    <Play size={12} />
                    Run
                    <Kbd>⌘↵</Kbd>
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!sandboxConfigured || Boolean(activeCatalogItem?.locked)}
                    title={
                      activeCatalogItem?.locked
                        ? "Upgrade to unlock this tier"
                        : !sandboxConfigured
                          ? "This deployment has no code sandbox, so submitted code cannot be run or graded. Use Run for a browser self-check, or record the attempt as a miss."
                          : "Submit to server-side judge"
                    }
                    onClick={() => void handleSubmitDsa()}
                  >
                    {sandboxConfigured ? "Submit" : "Verified judging unavailable"}
                    {sandboxConfigured && (
                      <Kbd className="bg-white/15 border-white/25 text-white">⌘⇧↵</Kbd>
                    )}
                  </Button>
                </div>
              </div>

              {/* CodeMirror Viewport */}
              <div
                className={`flex-1 min-h-0 overflow-auto ${
                  mobilePane === "output" ? "hidden lg:block" : "block"
                }`}
              >
                <CodeEditor
                  value={codeBuffer}
                  onChange={(next) => {
                    setCodeBuffer(next);
                    setSavedIndicator(false);
                  }}
                  onRun={() => void handleRunLocalCheck()}
                  onSubmit={() => void handleSubmitDsa()}
                  language={editorLang}
                  showToolbar={false}
                  minHeight={320}
                />
              </div>

              {/* Console Output Panel */}
              <div
                className={`shrink-0 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] ${
                  mobilePane === "code" ? "hidden lg:block" : "block"
                }`}
              >
                <div className="flex h-9 items-center justify-between px-3 border-b border-[var(--border-subtle)]">
                  <span className="type-micro text-[var(--text-muted)]">TEST CONSOLE</span>
                  {runOutput.status !== "idle" && runOutput.badgeLabel && (
                    <Badge
                      variant={
                        runOutput.status === "passed"
                          ? "confirmed"
                          : runOutput.status === "unavailable"
                            ? "neutral"
                            : "provisional"
                      }
                    >
                      {runOutput.judgeResult
                        ? `${runOutput.judgeResult.verdict} · ${runOutput.judgeResult.passedCount}/${runOutput.judgeResult.totalCount}`
                        : runOutput.badgeLabel}
                      {runOutput.judged ? ` · ${runOutput.latencyMs}ms` : ""}
                    </Badge>
                  )}
                </div>
                <div
                  role="status"
                  aria-live="polite"
                  className="px-4 py-3 font-mono text-[12px] text-[var(--text-secondary)] space-y-2.5 max-h-[260px] overflow-y-auto"
                >
                  <div>
                    {runOutput.message ||
                      "Press ⌘↵ to run public test cases or ⌘⇧↵ to submit against the full test suite."}
                  </div>
                  {runOutput.judgeResult && runOutput.judgeResult.cases.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        {runOutput.judgeResult.cases.map((tc, idx) => (
                          <button
                            key={tc.id}
                            type="button"
                            onClick={() => setSelectedCaseIdx(idx)}
                            className={`inline-flex items-center gap-1 rounded-[5px] border px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                              idx === selectedCaseIdx
                                ? "border-[var(--brand-fill)] bg-[var(--bg-elevated)] text-[var(--text-ink)]"
                                : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                            }`}
                          >
                            <span
                              className={`inline-block h-1.5 w-1.5 rounded-full ${
                                tc.passed ? "bg-[var(--status-confirmed)]" : "bg-[var(--status-weak)]"
                              }`}
                            />
                            {tc.id.startsWith("hidden_") ? `Hidden #${idx + 1}` : `Case ${idx + 1}`}
                          </button>
                        ))}
                      </div>
                      {(() => {
                        const activeCase =
                          runOutput.judgeResult?.cases[selectedCaseIdx] ??
                          runOutput.judgeResult?.cases[0];
                        if (!activeCase) return null;
                        return (
                          <div className="rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 space-y-1.5 text-[11.5px]">
                            <div className="flex items-center justify-between text-[var(--text-muted)]">
                              <span>
                                {activeCase.id.startsWith("hidden_")
                                  ? "Hidden test case"
                                  : activeCase.id}
                              </span>
                              <span
                                className={
                                  activeCase.passed
                                    ? "text-[var(--status-confirmed)] font-semibold"
                                    : "text-[var(--status-weak)] font-semibold"
                                }
                              >
                                {activeCase.passed ? "PASS" : activeCase.error ? "ERROR" : "WRONG ANSWER"} ·{" "}
                                {activeCase.ms}ms
                              </span>
                            </div>
                            {!activeCase.id.startsWith("hidden_") ? (
                              <>
                                <div>
                                  <span className="text-[var(--text-muted)]">Input: </span>
                                  <span className="text-[var(--text-ink)]">
                                    {JSON.stringify(activeCase.args)}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-[var(--text-muted)]">Expected: </span>
                                  <span className="text-[var(--status-confirmed)]">
                                    {JSON.stringify(activeCase.expected)}
                                  </span>
                                </div>
                                {!activeCase.error && (
                                  <div>
                                    <span className="text-[var(--text-muted)]">Actual: </span>
                                    <span
                                      className={
                                        activeCase.passed
                                          ? "text-[var(--text-ink)]"
                                          : "text-[var(--status-weak)]"
                                      }
                                    >
                                      {JSON.stringify(activeCase.actual)}
                                    </span>
                                  </div>
                                )}
                              </>
                            ) : (
                              <div className="text-[var(--text-muted)]">
                                {activeCase.passed
                                  ? "Hidden edge case passed."
                                  : "Hidden edge case failed — check boundary conditions, duplicates, and negative/empty inputs."}
                              </div>
                            )}
                            {activeCase.error && (
                              <pre className="m-0 whitespace-pre-wrap text-[var(--status-weak)]">
                                {activeCase.error}
                              </pre>
                            )}
                            {activeCase.stdout && (
                              <pre className="m-0 whitespace-pre-wrap text-[var(--text-muted)]">
                                stdout: {activeCase.stdout}
                              </pre>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  )}
                  {runOutput.judgeResult?.error && (
                    <pre className="m-0 whitespace-pre-wrap rounded-[6px] border border-[var(--status-weak)] bg-[var(--status-weak-soft)] p-2.5 text-[11.5px] text-[var(--status-weak)]">
                      {runOutput.judgeResult.error}
                    </pre>
                  )}
                  {runOutput.showFixPrompt && !showFsrs && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 font-sans">
                      <span className="text-[12px] text-[var(--text-muted)]">
                        Fix the failing case and resubmit, or record this attempt as a miss.
                      </span>
                      <div className="flex items-center gap-2">
                        {runOutput.judged && (
                          <Button
                            variant="secondary"
                            size="sm"
                            loading={autopsyBusy}
                            disabled={autopsyBusy}
                            onClick={() => void handleRunAutopsy()}
                          >
                            Run mistake autopsy
                          </Button>
                        )}
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={busy}
                          onClick={() => void handleCommitFsrs(1)}
                        >
                          Log miss (Again)
                        </Button>
                      </div>
                    </div>
                  )}
                  {runOutput.status === "unavailable" && !showFsrs && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 font-sans">
                      <span className="text-[12px] text-[var(--text-muted)]">
                        Your code was not run. Nothing was graded.
                      </span>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void handleRunLocalCheck()}
                        >
                          Run self-check (⌘↵)
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={busy}
                          onClick={() => void handleCommitFsrs(1)}
                        >
                          Record as a miss
                        </Button>
                      </div>
                    </div>
                  )}
                  {consecutiveMisses >= 2 && plateauReading && !strictMode && (
                    <div className="flex items-center justify-between gap-2 rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 py-2 font-sans text-[12px] text-[var(--text-secondary)]">
                      <span>
                        Still tripping on <strong className="text-[var(--text-ink)]">{primarySkillName}</strong>? Read{" "}
                        {plateauReading.authority} ({plateauReading.citation} · {plateauReading.minutes}m).
                      </span>
                      <a
                        href={plateauReading.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 font-medium text-[var(--brand-text)] no-underline hover:underline"
                      >
                        Go Deeper
                        <ExternalLink size={11} />
                      </a>
                    </div>
                  )}
                </div>

                {showFsrs && (
                  <div className="space-y-1.5">
                    <FsrsBar
                      options={fsrsOptions}
                      disabled={busy}
                      onRate={(g) => void handleCommitFsrs(g)}
                    />
                    <p className="m-0 text-[11px] text-[var(--text-muted)]">
                      Intervals are computed from this item&apos;s FSRS card (capped at 180d). A decayed skill returns to Confirmed only through a clean, timed solve.
                    </p>
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Strict Mode Confirmation Modal */}
      <Modal
        open={strictConfirmOpen}
        onClose={() => setStrictConfirmOpen(false)}
        title="Start Strict Mode for this drill?"
        description={WORKSPACE_COPY["confirm.strictMode"]}
        footer={
          <>
            <Button variant="secondary" onClick={() => setStrictConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setStrictMode(true);
                setLeftTab("problem");
                setStrictConfirmOpen(false);
                pushToast({ title: "Strict Mode active — Playbook and Hints locked" });
              }}
            >
              Lock &amp; start
            </Button>
          </>
        }
      />

      {/* Reset Starter Confirmation Modal */}
      <Modal
        open={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        title="Reset editor to starter template?"
        description="Your current code buffer will be replaced with the starter template (⌘Z still works)."
        footer={
          <>
            <Button variant="secondary" onClick={() => setResetConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setCodeBuffer(
                  getStarterCode(editorLang, activeCatalogItem?.title ?? "Algorithm Drill"),
                );
                setResetConfirmOpen(false);
              }}
            >
              Reset code
            </Button>
          </>
        }
      />

      {/* Daily Drill Limit Upgrade Modal (Starter 3/day cap) */}
      <UpgradeModal
        open={dailyLimitModal.open}
        onClose={() => setDailyLimitModal((prev) => ({ ...prev, open: false }))}
        requiredTier="pro"
        featureTitle="Daily Starter Drill Limit Reached"
        message={dailyLimitModal.message}
      />

      {/* Peak-End Queue Cleared Modal */}
      <PeakEndModal
        open={peakEndOpen}
        onClose={() => setPeakEndOpen(false)}
        masteryBefore={sessionStartMasteryRef.current ?? planToday?.summary?.overallMasteryPct ?? 0}
        masteryAfter={planToday?.summary?.overallMasteryPct ?? 0}
        reinforcedCount={Math.max(1, completedCount)}
        nextReviewIso={earliestNextReviewIso}
        onPullBonus={() => void handlePullBonusDrill()}
        pulling={pullingBonus}
      />

      {/* AI Mistake Autopsy Drawer */}
      <Drawer
        open={autopsyDrawerOpen}
        onClose={() => setAutopsyDrawerOpen(false)}
        title={autopsyResult?.bundle.dsa_problems[0]?.title ?? "Mistake Autopsy"}
        subtitle="Targeted follow-up drill"
        width={420}
        modal
        footer={
          <Button
            variant="primary"
            className="w-full"
            loading={autopsySaving}
            disabled={!autopsyResult || autopsySaving}
            onClick={() => void handleAddAutopsyToPractice()}
          >
            Add to Practice
          </Button>
        }
      >
        {autopsyResult?.bundle.dsa_problems[0] && (
          <div className="space-y-4 text-[13px] leading-[1.6] text-[var(--text-secondary)]">
            <SimpleMarkdown markdown={autopsyResult.bundle.dsa_problems[0].statement_md} />
            <div className="rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 font-mono text-[12px] space-y-1">
              <div className="type-micro text-[var(--text-muted)]">Complexity target</div>
              <div>Time: {autopsyResult.complexityTarget.time}</div>
              <div>Space: {autopsyResult.complexityTarget.space}</div>
            </div>
            {autopsyResult.hints.length > 0 && (
              <div className="space-y-2">
                <div className="type-micro text-[var(--text-muted)]">Hints</div>
                <ol className="m-0 list-decimal space-y-1.5 pl-4">
                  {autopsyResult.hints.map((hint, idx) => (
                    <li key={`autopsy-hint-${idx}`}>{hint}</li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}

export default function TodayPage() {
  return (
    <Suspense fallback={<StudioSkeleton />}>
      <TodayStudioInner />
    </Suspense>
  );
}
