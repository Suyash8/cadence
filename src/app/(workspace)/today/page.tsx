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
  Stethoscope,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { UpgradeModal } from "@/components/billing/UpgradeModal";
import { DrillPassCard } from "@/components/studio/DrillPassCard";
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
import { MasteryRing } from "@/components/ui/Progress";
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
import { Card } from "@/components/ui/Card";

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

interface AutopsyTarget {
  skillId: string;
  skillName: string;
  topic: string;
  userCode?: string;
  difficultyLabel?: "easy" | "medium" | "hard";
}

interface AutopsyMiss extends AutopsyTarget {
  itemId: string;
  itemTitle: string;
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
  const requestedAutopsy = searchParams.get("autopsy") === "1";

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
  // One graded attempt per drill per visit: the miss/rate controls stay disabled once the
  // server has recorded this item, so a second click cannot log the same review twice.
  const [recordedItemId, setRecordedItemId] = useState<string | null>(null);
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
      verifiedPass?: { passedCases: number; totalCases: number; runtimeMs: number };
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
  // Entry point state: the most recent miss (so an autopsy can be run from any surface
  // after grading a card "Again"), plus the picker that makes the feature discoverable.
  const [autopsyMiss, setAutopsyMiss] = useState<AutopsyMiss | null>(null);
  const [autopsyMissDismissed, setAutopsyMissDismissed] = useState(false);
  const [autopsyPickerOpen, setAutopsyPickerOpen] = useState(false);
  // /practice and other surfaces link here with ?autopsy=1 so the autopsy is reachable from
  // anywhere a learner realises they got something wrong.
  useEffect(() => {
    if (requestedAutopsy) setAutopsyPickerOpen(true);
  }, [requestedAutopsy]);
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

  // Select initial or deep-linked item deterministically. A deep link selects once per
  // link, so a plan refresh after an attempt cannot drag the queue back to it.
  const deepLinkResolvedRef = useRef<string | null>(null);
  useEffect(() => {
    const items = planToday?.plan?.items ?? [];
    if (requestedItemId || requestedSkillId) {
      if (requestedSkillId && !catalog) return;
      const linkKey = `${requestedItemId ?? ""}|${requestedSkillId ?? ""}`;
      if (deepLinkResolvedRef.current === linkKey) return;
      const resolved = resolveDeepLinkedItem({
        requestedItemId,
        requestedSkillId,
        planItems: items,
        catalogItems: catalog?.items ?? [],
        coreCsCards: catalog?.coreCsCards ?? [],
        sqlDrills: catalog?.sqlDrills ?? [],
      });
      if (resolved) {
        deepLinkResolvedRef.current = linkKey;
        setSelectedItemId(resolved);
      }
      return;
    }
    if (items.length === 0) return;
    setSelectedItemId((prev) => {
      if (prev && items.some((i) => i.item_id === prev)) return prev;
      return items.find((i) => !i.completed)?.item_id ?? items[0]?.item_id ?? null;
    });
  }, [catalog, planToday?.plan?.items, requestedItemId, requestedSkillId]);

  useEffect(() => {
    setRecordedItemId(null);
  }, [selectedItemId]);

  const plan = planToday?.plan ?? null;
  const planItems = useMemo(() => plan?.items ?? [], [plan]);
  const completedCount = planItems.filter((i) => i.completed).length;
  const totalCount = planItems.length;
  // The counter names the card on screen, so it moves with the queue instead of sitting on
  // completed+1 while a skip or a miss shows a different drill.
  const queuePosition = useMemo(() => {
    const idx = selectedItemId
      ? planItems.findIndex((i) => i.item_id === selectedItemId)
      : -1;
    if (idx >= 0) return idx + 1;
    return Math.min(completedCount + 1, Math.max(1, totalCount));
  }, [completedCount, planItems, selectedItemId, totalCount]);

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
  // Only link out when the problem has an external original. Problems written in this repo
  // carry platform "cadence" and point at our own deployment, so they get no link: there is
  // no "original" to open, and from a local build the link would jump to production.
  const externalOriginalUrl = useMemo(() => {
    const item = activeCatalogItem as { url?: string | null; platform?: string } | undefined;
    const raw = item?.url?.trim();
    if (!raw) return null;
    if (item?.platform === "cadence") return null;
    try {
      const host = new URL(raw).host;
      if (host === "cadence-liart-phi.vercel.app") return null;
      if (typeof window !== "undefined" && host === window.location.host) return null;
    } catch {
      return null;
    }
    return raw;
  }, [activeCatalogItem]);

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
        title: "A nudge",
        body_md: playbook.whenToUse,
      },
      {
        tier: 2,
        title: "The invariant and the data structure",
        body_md: playbook.invariant,
      },
      {
        tier: 3,
        title: "Full walkthrough and complexity",
        body_md: `Aim for ${playbook.complexity}. Watch for ${playbook.traps[0] ?? "boundary inputs"}.`,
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
        activeCatalogItem?.title ?? "Drill",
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
        message: "The editor still has the starter code. Write your solution, then run.",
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
            "Starter includes 15 browser runs a day. Pro removes the cap.",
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
          message: `Running ${publicCases.length} public tests in your browser...`,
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
            badgeLabel: "Passed in browser",
            message: `Self-checked, not verified. ${jRes.passedCount} of ${jRes.totalCount} public tests passed in your browser.${sandboxConfigured ? " Submit (⌘⇧↵) to run the hidden tests on our server." : ""}`,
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
            badgeLabel: "Failed in browser",
            message: `Self-checked, not verified. ${jRes.passedCount} of ${jRes.totalCount} public tests passed.`,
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
        message: "Running Python in your browser (3-second limit)...",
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
          badgeLabel: "Passed in browser",
          message: wasmRes.stdout
            ? `stdout:\n${wasmRes.stdout}`
            : `Python ran. ${nonEmptyLines} lines.${sandboxConfigured ? " Submit (⌘⇧↵) to run the hidden tests." : ""}`,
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
          badgeLabel: "Failed in browser",
          message: wasmRes.stderr || "Python stopped with an error.",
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
      message: `Compiling and running ${editorLang.toUpperCase()} on our server...`,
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
          "C++, Java and Go run on our servers. Pro includes 50 runs a day, Elite 250.",
      });
      setRunOutput({
        ...deriveConsoleState({
          sandboxConfigured,
          hasJudgeSpec: Boolean(activeCatalogItem?.judge_spec),
          submitAttempted: false,
          httpStatus: 402,
          serverCode: null,
          verdict: null,
          message: "C++, Java and Go run on our servers. Pro and Elite include them.",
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
        badgeLabel: "Passed in browser",
        message: execRes.data.stdout || `${editorLang.toUpperCase()} ran.`,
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
        message: execRes.data?.stderr ?? execRes.error ?? "The sandbox did not return a result. Try again.",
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
        message: "The editor is empty. Write a solution first.",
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
        message: "Running the hidden tests on our server...",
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
              "Server judging is included in Pro and Elite.",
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
              "The judge did not respond. Try again.",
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
            message: `${passedCases} of ${totalCases} tests passed on our server in ${runtimeMs} ms. Rate the recall (1 to 4) to set your next review.`,
          }),
          latencyMs: runtimeMs,
          judgeResult: null,
          isSubmitRun: true,
          verifiedPass: { passedCases, totalCases, runtimeMs },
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
            message: `${passedCases} of ${totalCases} tests passed.${failureSummary ? ` ${failureSummary}` : ""}`,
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

  const handleRunAutopsy = useCallback(
    async (target?: AutopsyTarget) => {
      if (autopsyBusy) return;
      const skillId = (target?.skillId ?? primarySkillId).trim();
      const skillName = target?.skillName ?? primarySkillName;
      const topicSource = (target?.topic ?? skillName).trim();
      const topicName = (topicSource.length >= 2 ? topicSource : skillName).slice(0, 120);
      const userCode = target ? (target.userCode ?? "") : codeBuffer;

      if (!skillId) {
        pushToast({
          title: "Skill required",
          description: "Choose the skill this drill belongs to.",
          tone: "error",
        });
        return;
      }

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
          topicName,
          subskillId: skillId,
          targetLanguage: editorLang === "sql" ? "python" : editorLang,
          difficultyLabel:
            target?.difficultyLabel ??
            (activeCatalogItem as { difficulty_label?: "easy" | "medium" | "hard" } | undefined)
              ?.difficulty_label ??
            "medium",
          ...(userCode ? { userCode } : {}),
        },
      });
      setAutopsyBusy(false);

      if (res.status === 402) {
        setDailyLimitModal({
          open: true,
          message:
            res.data?.message ??
            "Mistake autopsies are included in Pro, 40 a month, and Elite, 150 a month.",
        });
        return;
      }

      if (res.status === 400 && res.data?.code === "SKILL_REQUIRED") {
        pushToast({
          title: "Skill required",
          description: "Choose the skill this drill belongs to.",
          tone: "error",
        });
        return;
      }

      if (!res.ok || !res.data?.bundle?.dsa_problems?.[0]) {
        pushToast({
          title: "The autopsy did not come back. Try again.",
          description: res.data?.message ?? res.data?.error ?? res.error ?? undefined,
          tone: "error",
        });
        return;
      }

      setAutopsyResult({
        bundle: res.data.bundle,
        hints: res.data.hints ?? [],
        complexityTarget: res.data.complexity_target ?? { time: "O(n)", space: "O(n)" },
      });
      setAutopsyPickerOpen(false);
      setAutopsyDrawerOpen(true);
    },
    [activeCatalogItem, autopsyBusy, codeBuffer, editorLang, primarySkillId, primarySkillName, pushToast],
  );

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
        title: "Could not add the drill to Practice",
        description: res.data?.errors?.[0] ?? res.data?.message ?? res.error ?? "Try again.",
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
      if (!selectedItemId || busy || recordedItemId === selectedItemId) return;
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
            "Starter includes 3 drills a day, resetting at 00:00 UTC. Pro removes the cap.",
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
          description: res.error ?? "The server did not record this attempt. Rate it again.",
          tone: "error",
        });
        return;
      }

      const nextReviewDays = res.data?.feedback?.nextReviewDays;
      const nextText = nextReviewDays ? formatNextReview(nextReviewDays) : "Review scheduled";
      const gradeLabel = grade === 1 ? "Again" : grade === 2 ? "Hard" : grade === 3 ? "Good" : "Easy";
      setRecordedItemId(selectedItemId);

      if (res.data?.recorded === "miss") {
        pushToast({
          title: "Recorded as a miss. Not server-verified.",
          description: nextText ?? "Review scheduled",
          tone: "neutral",
        });
      } else {
        pushToast({
          title: `Rated ${gradeLabel}. ${nextText}`,
          tone: solved ? "success" : "neutral",
        });
      }

      setSessionSummary((prev) => ({
        ...prev,
        done: prev.done + (solved ? 1 : 0),
        misses: prev.misses + (solved ? 0 : 1),
      }));

      // A recorded miss keeps a door to the AI Mistake Autopsy visible, even after the
      // queue advances to the next item.
      if (!solved) {
        const missSkillId = (activeCoreCsCard?.subskill_id ?? primarySkillId ?? "").trim();
        const missTitle =
          activeCatalogItem?.title ??
          (activeCoreCsCard ? `Recall card: ${activeCoreCsCard.prompt.slice(0, 60)}` : "this item");
        // The miss kind travels with the topic: the autopsy prompt must reason from the
        // recorded miss, not from a submission the learner never made.
        const missTopic = activeCoreCsCard
          ? `Recall gap: ${activeCoreCsCard.prompt}`
          : (activeCatalogItem?.title ?? primarySkillName ?? missTitle);
        setAutopsyMiss({
          itemId: selectedItemId ?? "",
          itemTitle: missTitle,
          skillId: missSkillId,
          skillName: skillNameMap.get(missSkillId) ?? primarySkillName,
          topic: missTopic.slice(0, 120),
          ...(activeCoreCsCard ? {} : { userCode: codeBuffer }),
          difficultyLabel:
            (activeCatalogItem as { difficulty_label?: "easy" | "medium" | "hard" } | undefined)
              ?.difficulty_label ?? "medium",
        });
        setAutopsyMissDismissed(false);
      }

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
      activeCatalogItem,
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
      primarySkillId,
      primarySkillName,
      pushToast,
      recordedItemId,
      refreshPlan,
      runOutput.isSubmitRun,
      sandboxConfigured,
      selectedItemId,
      skillNameMap,
    ],
  );

  const handleSkipDrill = useCallback(() => {
    const adv = advanceQueue(planItems, selectedItemId, "skip");
    setSessionSummary((prev) => ({ ...prev, skipped: prev.skipped + 1 }));
    if (adv.nextItemId && adv.nextItemId !== selectedItemId) {
      setSelectedItemId(adv.nextItemId);
      pushToast({ title: "Skipped. It stays in today's queue.", tone: "info" });
    } else {
      pushToast({ title: "That was the last drill in today's queue.", tone: "info" });
    }
  }, [planItems, pushToast, selectedItemId]);

  async function handlePullBonusDrill() {
    setPullingBonus(true);
    const res = await apiFetch("/api/plan/pull-forward", { method: "POST", body: {} });
    setPullingBonus(false);
    setPeakEndOpen(false);
    if (res.ok) {
      pushToast({ title: "Added one drill to today's queue.", tone: "success" });
      await refreshPlan();
    } else {
      pushToast({
        title: "No spare drill to add right now.",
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

  // Skills with a recorded miss, newest first: the discoverable list behind "Mistake Autopsy".
  const recentMissSkills = useMemo(() => {
    const entries = Object.entries(planToday?.recentFailuresBySkill ?? {});
    return entries
      .map(([skillId, meta]) => ({
        skillId,
        skillName: skillNameMap.get(skillId) ?? skillId,
        tag: meta.tag,
        daysAgo: meta.daysAgo,
      }))
      .sort((a, b) => a.daysAgo - b.daysAgo)
      .slice(0, 6);
  }, [planToday?.recentFailuresBySkill, skillNameMap]);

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

  const nextItemId = planItems.find((item) => !item.completed)?.item_id ?? null;
  const mm = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
  const ss = String(elapsedSec % 60).padStart(2, "0");
  const progressRatio = totalCount > 0 ? completedCount / totalCount : 0;
  const displayTitle = strictMode
    ? `${activeCatalogItem?.domain?.toUpperCase() ?? "DSA"} problem, strict mode`
    : (activeCatalogItem?.title ?? activeCoreCsCard?.prompt.slice(0, 64) ?? "Today's queue");

  return (
    <div className="flex l-viewport-rail md:h-screen flex-col bg-ground text-ink overflow-hidden">
      {/* 48px Top Studio Bar + 2px Progress Hairline */}
      <header className="shrink-0 bg-ground border-b border-line z-sticky">
        <div className="flex h-10 items-center justify-between gap-3 px-4">
          {/* Left: Queue Switcher + Skill Link */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="relative" ref={queueMenuRef}>
              <button
                type="button"
                onClick={() => setQueueMenuOpen((o) => !o)}
                aria-expanded={queueMenuOpen}
                className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-line-strong bg-card px-2.5 font-mono text-caption font-semibold tabular-nums text-ink hover:bg-sunk cursor-pointer"
              >
                <span>
                  Queue {totalCount === 0 ? 0 : queuePosition} of {totalCount}
                </span>
                <ChevronDown size={13} className="text-ink-muted" />
              </button>

              {queueMenuOpen && (
                <div
                  role="menu"
                  className="absolute left-0 top-full z-popover mt-1 w-75 rounded-sm border border-line bg-card p-1.5 shadow-lift-1"
                >
                  {planItems.length === 0 ? (
                    <div className="px-3 py-4 text-caption text-ink-muted">
                      Nothing left in today&apos;s queue.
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
                          className={`flex w-full items-center justify-between gap-2 rounded-sm px-2.5 py-2 text-left text-caption border-0 cursor-pointer ${
                            isSel
                              ? "bg-sunk text-ink font-semibold"
                              : "bg-transparent text-ink-soft hover:bg-sunk"
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            {it.completed ? (
                              <CheckCircle2
                                size={14}
                                className="shrink-0 text-action-text"
                              />
                            ) : (
                              <span className="font-mono text-micro text-ink-muted">
                                {(it.position ?? idx) + 1}.
                              </span>
                            )}
                            <span
                              className={`truncate ${
                                it.completed ? "line-through text-ink-muted" : ""
                              }`}
                            >
                              {meta?.title ?? it.item_id}
                            </span>
                          </span>
                          <span className="font-mono text-micro text-ink-muted shrink-0">
                            {it.expected_minutes}m
                          </span>
                        </button>
                      );
                    })
                  )}
                  <div className="mt-1 border-t border-line pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setQueueMenuOpen(false);
                        void handlePullBonusDrill();
                      }}
                      className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-caption font-medium text-action-text hover:bg-action-soft bg-transparent border-0 cursor-pointer"
                    >
                      <FastForward size={13} />
                      Add a bonus drill
                    </button>
                  </div>
                </div>
              )}
            </div>

            {!strictMode && primarySkillId && (
              <Link
                href={`/roadmap?skill=${encodeURIComponent(primarySkillId)}`}
                className="hidden sm:inline-flex min-w-0 max-w-50 items-center gap-1.5 rounded-sm border border-line bg-sunk px-2 py-0.5 text-micro font-medium text-ink-soft no-underline hover:text-ink"
              >
                <span className="truncate">{primarySkillName}</span>
              </Link>
            )}
          </div>

          {/* Center: Ambient / Strict Timer */}
          <div
            className={`hidden md:flex items-center gap-2 font-mono text-caption tabular-nums transition-opacity ${
              strictMode
                ? "text-action-text font-semibold opacity-100"
                : "text-ink-muted opacity-55 hover:opacity-100"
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
                  title="Suggestion based on your last few attempts"
                >
                  {struggleAssessment.intervention === "INJECT_PREREQ_BRIDGE"
                    ? "Open the lesson"
                    : "Worked example ready"}
                </Badge>
              )}
          </div>

          {/* Right: I don't know / Skip + Micro-Lesson Toggle + Strict Mode Switch */}
          <div className="flex items-center gap-2">
            {selectedItemId && !sessionSummary.completed && (
              <>
                <button
                  type="button"
                  disabled={busy || recordedItemId === selectedItemId}
                  onClick={() => void handleCommitFsrs(1)}
                  title={
                    recordedItemId === selectedItemId
                      ? "This drill is already recorded for this visit"
                      : "Records this item as a miss and offers an AI Mistake Autopsy"
                  }
                  className="inline-flex h-7 items-center gap-1 rounded-sm border border-line bg-transparent px-2 text-micro font-medium text-ink-soft hover:bg-sunk hover:text-ink cursor-pointer"
                >
                  {activeCoreCsCard ? "Record a miss" : "I don't know"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSkipDrill}
                  className="hidden sm:inline-flex h-7 items-center gap-1 rounded-sm border border-line bg-transparent px-2 text-micro font-medium text-ink-soft hover:bg-sunk hover:text-ink cursor-pointer"
                >
                  Skip
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setAutopsyPickerOpen(true)}
              title="Turn something you missed into a targeted fix drill"
              className="inline-flex h-7 items-center gap-1 rounded-sm border border-line bg-transparent px-2 text-micro font-medium text-ink-soft hover:bg-sunk hover:text-ink cursor-pointer"
            >
              <Stethoscope size={12} />
              <span className="hidden sm:inline">Mistake Autopsy</span>
            </button>
            {!strictMode && !activeCoreCsCard && (
              <Button
                variant={showLessonMode ? "secondary" : "ghost"}
                size="sm"
                onClick={() => setShowLessonMode((v) => !v)}
              >
                <BookOpen size={13} />
                <span className="hidden sm:inline">
                  {showLessonMode ? "Back to the drill" : "Lesson"}
                </span>
              </Button>
            )}
            <button
              type="button"
              role="switch"
              aria-checked={strictMode}
              aria-label="Strict mode"
              onClick={() => {
                if (strictMode) {
                  setStrictMode(false);
                } else {
                  setStrictConfirmOpen(true);
                }
              }}
              className={`inline-flex h-7 items-center gap-1.5 rounded-sm border px-2.5 text-caption font-medium cursor-pointer transition-colors ${
                strictMode
                  ? "border-action bg-action-soft text-action-text"
                  : "border-line-strong bg-card text-ink-soft hover:text-ink"
              }`}
            >
              {strictMode ? <Lock size={12} /> : <ShieldAlert size={12} />}
              <span>Strict mode</span>
            </button>
          </div>
        </div>
        <div className="border-b border-line bg-ground px-4 py-2">
          <Card variant="plain" dense className="cd-today-mission">
            <MasteryRing
              valuePct={progressRatio * 100}
              size={52}
              strokeWidth={6}
              label={`Today's mission: ${completedCount} of ${totalCount} done`}
            >
              <span className="font-mono-tabular text-micro font-extrabold text-ink">
                {completedCount}/{totalCount}
              </span>
            </MasteryRing>
            <div className="cd-today-mission__copy">
              <div className="flex items-center gap-1.5 text-micro font-extrabold text-action-text">
                <span className="cd-badge__dot" aria-hidden="true" />
                <span>
                  Daily mission · {Math.max(totalCount - completedCount, 0)}{" "}
                  {totalCount - completedCount === 1 ? "drill" : "drills"} remaining
                </span>
              </div>
              <h2 className="m-0 text-h3 text-ink">{datedPlan.headline}</h2>
            </div>
            <div className="cd-today-mission__actions">
              <Link
                href="/roadmap"
                className="text-caption text-ink-muted no-underline hover:text-action-text"
              >
                Open the full skill graph
              </Link>
              {nextItemId && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setSelectedItemId(nextItemId)}
                >
                  Continue
                </Button>
              )}
            </div>
          </Card>
        </div>
        {sessionSummary.completed && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-sunk px-4 py-3 text-caption">
            <div className="flex flex-wrap items-center gap-3">
              <Badge variant="confirmed">Session complete</Badge>
              <span className="text-ink font-medium">
                {sessionSummary.done} drills done · {sessionSummary.misses} misses
                {sessionSummary.skipped > 0 ? ` · ${sessionSummary.skipped} skipped` : ""}
              </span>
              <span className="text-ink-soft">
                Tomorrow&apos;s queue is built from these results.
              </span>
            </div>
            <Button variant="secondary" size="sm" onClick={() => void handlePullBonusDrill()}>
              Add a bonus drill
            </Button>
          </div>
        )}
        {autopsyMiss && !autopsyMissDismissed && !autopsyDrawerOpen && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-action-soft px-4 py-2">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption">
              <span className="inline-flex items-center gap-1.5 font-semibold text-action-text">
                <Stethoscope size={13} /> Miss recorded
              </span>
              <span className="max-w-70 truncate font-medium text-ink">
                {autopsyMiss.itemTitle}
              </span>
              <span className="text-ink-soft">
                · {autopsyMiss.skillName}. Want to know why it slipped?
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                loading={autopsyBusy}
                disabled={autopsyBusy}
                onClick={() => void handleRunAutopsy(autopsyMiss)}
              >
                Run AI Mistake Autopsy
              </Button>
              <button
                type="button"
                onClick={() => setAutopsyMissDismissed(true)}
                className="h-7 rounded-sm border-0 bg-transparent px-2 text-micro font-medium text-ink-soft hover:text-ink cursor-pointer"
              >
                Dismiss
              </button>
            </div>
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
              pushToast({ title: "Flagged. We will look at it.", tone: "info" });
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
          <div className="flex items-center justify-between border-b border-line bg-sunk px-3 py-2 lg:hidden">
            <SegmentedTabs
              ariaLabel="Editor panes"
              value={mobilePane}
              onChange={(v) => setMobilePane(v as "problem" | "code" | "output")}
              tabs={[
                { id: "problem", label: "Problem" },
                { id: "code", label: "Code" },
                { id: "output", label: "Output" },
              ]}
            />
            <Button variant="primary" size="sm" onClick={handleSubmitDsa}>
              Run hidden tests
            </Button>
          </div>

          <div ref={splitContainerRef} className="flex flex-1 min-h-0 overflow-hidden">
            {/* LEFT PANE (42% desktop) */}
            <section
              aria-label="Problem and playbook"
              className={`flex flex-col min-h-0 border-r border-line bg-ground ${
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
                    lockedTitle: "Locked in strict mode",
                  },
                  { id: "problem", label: WORKSPACE_COPY["studio.tab.problem"] },
                  {
                    id: "hints",
                    label: WORKSPACE_COPY["studio.tab.hints"],
                    badge: `${hintsUnlockedCount}/3`,
                    disabled: strictMode,
                    lockedTitle: "Locked in strict mode",
                  },
                  { id: "notes", label: WORKSPACE_COPY["studio.tab.notes"] },
                ]}
              />

              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h1 className="type-h2 m-0 text-ink">{displayTitle}</h1>
                    {!strictMode && externalOriginalUrl && (
                      <a
                        href={externalOriginalUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-caption font-medium text-action-text no-underline hover:underline"
                      >
                        Open the original
                        <ExternalLink size={12} />
                      </a>
                    )}
                  </div>
                  {activePlanItem && (
                    <p className="m-0 text-caption text-ink-muted">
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
                      <div className="border-l-2 border-action pl-4 py-1 space-y-2.5">
                        <div className="flex items-center gap-2">
                          <Lock size={13} className="text-action-text" />
                          <span className="type-micro text-action-text">
                            Needs {activeCatalogItem.requiredTier === "elite" ? "Elite" : "Pro"} ·{" "}
                            {activeCatalogItem.requiredTier === "elite"
                              ? "tier_5_staff_curriculum"
                              : "tier_1_to_4_curriculum"}
                          </span>
                        </div>
                        <p className="m-0 text-body leading-normal text-ink">
                          <strong>{displayTitle}</strong> is in the{" "}
                          {activeCatalogItem.requiredTier === "elite" ? "Elite" : "Pro"} set.
                          Upgrading shows the full statement and runs the hidden tests.
                        </p>
                        <Button asChild variant="primary" size="sm">
                          <Link href={`/pricing?plan=${activeCatalogItem.requiredTier ?? "pro"}`}>
                            See plans
                          </Link>
                        </Button>
                      </div>
                    ) : (
                      <div className="plate p-4 space-y-3 text-body leading-normal text-ink-soft">
                        {activeCatalogItem?.statement_md ? (
                          <SimpleMarkdown markdown={activeCatalogItem.statement_md} />
                        ) : (
                          <p className="m-0">
                            Solve <strong className="text-ink">{displayTitle}</strong>
                            . Check the edge cases and the time limit before you run it.
                          </p>
                        )}
                        {activeCatalogItem?.judge_spec?.entry_fn && (
                          <div className="field px-3 py-1.5 font-mono text-caption text-ink">
                            Function to implement:{" "}
                            <span className="text-ink font-semibold">
                              {activeCatalogItem.judge_spec.entry_fn}
                            </span>
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2 pt-1">
                          <Badge variant="neutral">
                            {activeCatalogItem?.par_minutes ?? 20} min target
                          </Badge>
                          {!strictMode && (
                            <Badge variant="neutral" className="cd-badge--wrap">
                              {playbook.complexity} expected
                            </Badge>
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
                      className="block type-micro text-ink-muted"
                    >
                      Notes
                    </label>
                    <textarea
                      id="studio-notes"
                      rows={10}
                      value={notesBuffer}
                      onChange={(e) => setNotesBuffer(e.target.value)}
                      placeholder={WORKSPACE_COPY["empty.notes"]}
                      className="w-full rounded-sm border border-line-strong bg-card p-3 text-body leading-normal text-ink placeholder:text-ink-muted focus:outline-none focus:border-action"
                    />
                  </div>
                )}
              </div>
            </section>

            {/* 6px Resizable Divider Handle */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize panes"
              onMouseDown={startResize}
              className="hidden lg:flex w-1.5 shrink-0 cursor-col-resize items-center justify-center bg-transparent hover:bg-action-soft group"
            >
              <span className="h-8 w-0.5 rounded-full bg-line group-hover:bg-action" />
            </div>

            {/* RIGHT PANE (58% desktop): CodeMirror IDE + Resizable Test Console + FSRS Bar */}
            <section
              aria-label="Editor and test output"
              className={`flex flex-1 min-w-0 min-h-0 flex-col bg-ground ${
                mobilePane === "problem" ? "hidden lg:flex" : "flex"
              }`}
            >
              {/* 40px Editor Chrome Toolbar */}
              <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-line bg-sunk px-3">
                <div className="flex min-w-0 items-center gap-2">
                  <select
                    aria-label="Language"
                    value={editorLang}
                    onChange={(e) => setCustomLang(e.target.value as EditorLanguage)}
                    className="h-7 shrink-0 rounded-sm border border-line-strong bg-card px-2 text-caption font-medium text-ink cursor-pointer"
                  >
                    {availableLangs.includes("python") && <option value="python">Python 3</option>}
                    {availableLangs.includes("cpp") && <option value="cpp">C++</option>}
                    {availableLangs.includes("java") && <option value="java">Java</option>}
                    {availableLangs.includes("go") && <option value="go">Go</option>}
                  </select>
                  {!strictMode && activeMicroLesson.guided_skeleton_python && editorLang === "python" && (
                    <SegmentedTabs
                      ariaLabel="Starter code"
                      value={skeletonMode}
                      onChange={(next) => {
                        const modeVal = next as "skeleton" | "blank";
                        setSkeletonMode(modeVal);
                        setCodeBuffer(
                          modeVal === "skeleton"
                            ? (activeMicroLesson.guided_skeleton_python ?? "")
                            : getStarterCode(editorLang, activeCatalogItem?.title ?? "Drill"),
                        );
                      }}
                      tabs={[
                        { id: "skeleton", label: "Starter code" },
                        { id: "blank", label: "Empty file" },
                      ]}
                      className="h-7"
                    />
                  )}
                  {savedIndicator && (
                    <span className="hidden min-w-0 truncate whitespace-nowrap font-mono text-micro text-ink-muted sm:inline">
                      Saved in this browser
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
                        ? "This problem is in a paid tier"
                        : !sandboxConfigured
                          ? "No code sandbox is configured here, so submissions cannot be graded. Use Run for a browser check, or log the attempt as a miss."
                          : "Run the hidden tests on our server"
                    }
                    onClick={() => void handleSubmitDsa()}
                  >
                    {sandboxConfigured ? "Run hidden tests" : "Judging not set up"}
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
                className={`shrink-0 border-t border-line bg-sunk ${
                  mobilePane === "code" ? "hidden lg:block" : "block"
                }`}
              >
                <div className="flex h-9 items-center justify-between px-3 border-b border-line">
                  <span className="type-micro text-ink-muted">Test output</span>
                  {runOutput.status !== "idle" && runOutput.badgeLabel && !runOutput.verifiedPass && (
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
                  className="px-4 py-3 font-mono text-caption text-ink-soft space-y-2.5 max-h-65 overflow-y-auto"
                >
                  {runOutput.verifiedPass ? (
                    <DrillPassCard
                      title={activeCatalogItem?.title ?? "Drill"}
                      {...runOutput.verifiedPass}
                    />
                  ) : (
                    <div>
                      {runOutput.message ||
                        "⌘↵ runs the public tests. ⌘⇧↵ runs the hidden ones."}
                    </div>
                  )}
                  {runOutput.judgeResult && runOutput.judgeResult.cases.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        {runOutput.judgeResult.cases.map((tc, idx) => (
                          <button
                            key={tc.id}
                            type="button"
                            onClick={() => setSelectedCaseIdx(idx)}
                            className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-micro font-medium cursor-pointer ${
                              idx === selectedCaseIdx
                                ? "border-action bg-card text-ink"
                                : "border-line bg-ground text-ink-soft hover:bg-sunk"
                            }`}
                          >
                            <span
                              className={`inline-block h-1.5 w-1.5 rounded-full ${
                                tc.passed ? "bg-action" : "bg-danger"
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
                          <div className="rounded-sm border border-line bg-ground p-2.5 space-y-1.5 text-micro">
                            <div className="flex items-center justify-between text-ink-muted">
                              <span>
                                {activeCase.id.startsWith("hidden_")
                                  ? "Hidden test case"
                                  : activeCase.id}
                              </span>
                              <span
                                className={
                                  activeCase.passed
                                    ? "text-action-text font-semibold"
                                    : "text-danger-text font-semibold"
                                }
                              >
                                {activeCase.passed ? "Passed" : activeCase.error ? "Error" : "Wrong answer"} ·{" "}
                                {activeCase.ms}ms
                              </span>
                            </div>
                            {!activeCase.id.startsWith("hidden_") ? (
                              <>
                                <div>
                                  <span className="text-ink-muted">Input: </span>
                                  <span className="text-ink">
                                    {JSON.stringify(activeCase.args)}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-ink-muted">Expected: </span>
                                  <span className="text-action-text">
                                    {JSON.stringify(activeCase.expected)}
                                  </span>
                                </div>
                                {!activeCase.error && (
                                  <div>
                                    <span className="text-ink-muted">Actual: </span>
                                    <span
                                      className={
                                        activeCase.passed
                                          ? "text-ink"
                                          : "text-danger-text"
                                      }
                                    >
                                      {JSON.stringify(activeCase.actual)}
                                    </span>
                                  </div>
                                )}
                              </>
                            ) : (
                              <div className="text-ink-muted">
                                {activeCase.passed
                                  ? "Hidden test passed."
                                  : "Hidden test failed. Check empty input, duplicates and negative numbers."}
                              </div>
                            )}
                            {activeCase.error && (
                              <pre className="m-0 whitespace-pre-wrap text-danger-text">
                                {activeCase.error}
                              </pre>
                            )}
                            {activeCase.stdout && (
                              <pre className="m-0 whitespace-pre-wrap text-ink-muted">
                                stdout: {activeCase.stdout}
                              </pre>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  )}
                  {runOutput.judgeResult?.error && (
                    <pre className="m-0 whitespace-pre-wrap rounded-sm border border-danger bg-danger-soft p-2.5 text-micro text-danger-text">
                      {runOutput.judgeResult.error}
                    </pre>
                  )}
                  {runOutput.showFixPrompt && !showFsrs && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 font-sans">
                      <span className="text-caption text-ink-muted">
                        Fix the failing test and resubmit, or log this as a miss.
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
                            Autopsy this miss
                          </Button>
                        )}
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={busy || recordedItemId === selectedItemId}
                          onClick={() => void handleCommitFsrs(1)}
                        >
                          Log a miss
                        </Button>
                      </div>
                    </div>
                  )}
                  {runOutput.status === "unavailable" && !showFsrs && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 font-sans">
                      <span className="text-caption text-ink-muted">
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
                    <div className="flex items-center justify-between gap-2 rounded-sm border border-line bg-card px-3 py-2 font-sans text-caption text-ink-soft">
                      <span>
                        Missed <strong className="text-ink">{primarySkillName}</strong> twice.{" "}
                        {plateauReading.authority} covers it in {plateauReading.minutes} min ({plateauReading.citation}).
                      </span>
                      <a
                        href={plateauReading.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 font-medium text-action-text no-underline hover:underline"
                      >
                        Read it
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
                    <p className="m-0 text-micro text-ink-muted">
                      These intervals come from the drill&apos;s review history, capped at 180 days. A skill counts as confirmed again only after a clean solve inside the time limit.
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
        title="Start strict mode?"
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
                pushToast({ title: "Strict mode on. Playbook and hints are off." });
              }}
            >
              Start strict mode
            </Button>
          </>
        }
      />

      {/* Reset Starter Confirmation Modal */}
      <Modal
        open={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        title="Reset to the starter code?"
        description="Your code is replaced with the starter code. ⌘Z undoes it."
        footer={
          <>
            <Button variant="secondary" onClick={() => setResetConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setCodeBuffer(
                  getStarterCode(editorLang, activeCatalogItem?.title ?? "Drill"),
                );
                setResetConfirmOpen(false);
              }}
            >
              Reset
            </Button>
          </>
        }
      />

      {/* Daily Drill Limit Upgrade Modal (Starter 3/day cap) */}
      <UpgradeModal
        open={dailyLimitModal.open}
        onClose={() => setDailyLimitModal((prev) => ({ ...prev, open: false }))}
        requiredTier="pro"
        featureTitle="Daily limit reached"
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

      {/* AI Mistake Autopsy — the discoverable entry point (works even for a miss from an
          earlier item, so the feature is reachable without knowing it exists) */}
      <Drawer
        open={autopsyPickerOpen}
        onClose={() => setAutopsyPickerOpen(false)}
        title="AI Mistake Autopsy"
        subtitle="Turn a miss into a targeted fix drill"
        width={420}
        modal
      >
        <div className="space-y-4 text-caption leading-normal text-ink-soft">
          <p className="m-0">
            Pick a miss and Cadence generates a drill on the exact skill that slipped, with the fix
            pattern, progressive hints, and complexity targets. Add it straight to Practice.
          </p>
          {autopsyMiss ? (
            <div className="space-y-2 rounded-sm border border-action bg-sunk p-3">
              <div className="type-micro text-action-text">JUST MISSED</div>
              <div className="text-caption font-semibold text-ink">
                {autopsyMiss.itemTitle}
              </div>
              <div className="text-caption text-ink-muted">{autopsyMiss.skillName}</div>
              <Button
                variant="primary"
                size="sm"
                loading={autopsyBusy}
                disabled={autopsyBusy}
                onClick={() => void handleRunAutopsy(autopsyMiss)}
              >
                Run autopsy on this miss
              </Button>
            </div>
          ) : null}
          {recentMissSkills.length > 0 ? (
            <div className="space-y-2">
              <div className="type-micro text-ink-muted">RECENT MISSES</div>
              {recentMissSkills.map((row) => (
                <button
                  key={row.skillId}
                  type="button"
                  onClick={() =>
                    void handleRunAutopsy({
                      skillId: row.skillId,
                      skillName: row.skillName,
                      topic: row.skillName,
                    })
                  }
                  className="flex w-full items-center justify-between gap-2 rounded-sm border border-line bg-sunk px-3 py-2 text-left hover:border-line-strong hover:bg-sunk cursor-pointer"
                >
                  <span className="min-w-0 truncate font-medium text-ink">
                    {row.skillName}
                  </span>
                  <span className="shrink-0 font-mono text-micro text-ink-muted">
                    {row.tag.replace(/_/g, " ")} · {row.daysAgo === 0 ? "today" : `${row.daysAgo}d ago`}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
          {!autopsyMiss && recentMissSkills.length === 0 ? (
            <p className="m-0 text-caption text-ink-muted">
              No misses recorded yet. Grade any drill or recall card <strong>Again</strong> (or tap
              &quot;I don&apos;t know&quot;) and it lands here.
            </p>
          ) : null}
          <p className="m-0 text-micro text-ink-muted">
            Mistake autopsies are included in Pro, 40 a month, and Elite, 150 a month.
          </p>
        </div>
      </Drawer>

      {/* AI Mistake Autopsy Drawer */}
      <Drawer
        open={autopsyDrawerOpen}
        onClose={() => setAutopsyDrawerOpen(false)}
        title={autopsyResult?.bundle.dsa_problems[0]?.title ?? "Mistake autopsy"}
        subtitle="A drill for the mistake you just made"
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
          <div className="space-y-4 text-caption leading-normal text-ink-soft">
            <SimpleMarkdown markdown={autopsyResult.bundle.dsa_problems[0].statement_md} />
            <div className="rounded-sm border border-line bg-sunk p-3 font-mono text-caption space-y-1">
              <div className="type-micro text-ink-muted">Complexity</div>
              <div>Time: {autopsyResult.complexityTarget.time}</div>
              <div>Space: {autopsyResult.complexityTarget.space}</div>
            </div>
            {autopsyResult.hints.length > 0 && (
              <div className="space-y-2">
                <div className="type-micro text-ink-muted">Hints</div>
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
