"use client";

import { ArrowRight, Check, ChevronDown, Code2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Kbd } from "@/components/ui/Kbd";
import { HairlineProgress } from "@/components/ui/Progress";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";
import { computeSprintDaysFromDate } from "@/lib/ux/datedPlanSummary";
import { computeDiagnosticPriorRange } from "@/lib/ux/passOdds";
import { apiFetch, makeClientEventId, setCsrfToken } from "../_components/api-client";
import type { AuthMeResponse } from "../_components/WorkspaceContext";
import { CadenceMark } from "../_components/CadenceMark";
import { CodeEditor } from "../_components/CodeEditor";
import { PhaseTimer, type TimerSessionDto } from "../_components/PhaseTimer";
import { ThemeToggle } from "../_components/ThemeToggle";
import { formatDomainShort } from "../_components/ui-labels";

type Domain = "dsa" | "sql" | "core_cs";

type DiagnosticStepPayload =
  | {
      stepType: "cooldown";
      cooldownRemainingMs: number;
      nextAllowedAtMs: number;
    }
  | {
      stepType: "mcq";
      item: {
        id: string;
        domain: Domain;
        subskill_id: string;
        question: string;
        options: [string, string, string, string];
      };
      domainProgress: Record<Domain, { answered: number; cap: number; se: number }>;
    }
  | {
      stepType: "coding_probe";
      probe: {
        id: string;
        probe_group: string;
        subskills: string[];
        difficulty_elo: number;
        par_minutes: number;
        title: string;
        prompt: string;
        starter_templates: Record<"python" | "cpp" | "java" | "go", string>;
        test_cases: Array<{ name: string; input_json: string; expected_stdout: string }>;
      };
      completedGroups: number;
      totalGroups: number;
      executionMode: "sandbox" | "manual";
    }
  | {
      stepType: "ready_to_synthesize";
      domainEstimates: Partial<Record<Domain, { theta: number; se: number; count: number }>>;
    };

const TRACK_CARDS = [
  {
    id: "general_swe",
    trackId: "general-sde",
    loopProfileId: "standard-swe-loop",
    title: "General SWE",
    body: "Balanced DSA, SQL, and Core CS across 120 nodes.",
    sprintDays: 30,
  },
  {
    id: "systems_backend",
    trackId: "systems-backend",
    loopProfileId: "systems-backend-loop",
    title: "Systems & Backend",
    body: "Heavy concurrency, DB internals, graphs, and SQL.",
    sprintDays: 45,
  },
  {
    id: "fast_track_startup",
    trackId: "general-sde",
    loopProfileId: "fast-track-startup-loop",
    title: "Fast-Track Startup",
    body: "High-ROI patterns, practical SQL, 14-day sprint.",
    sprintDays: 14,
  },
] as const;

const FLOOR_CARDS = [
  {
    id: "scratch",
    theta0: -1.5,
    title: "Starting from scratch",
    sub: "Tier 0 · Guided Skeletons ON, 4-step traces, zero jargon.",
  },
  {
    id: "basics",
    theta0: -0.5,
    title: "Know basics, rusty",
    sub: "Tier 1 · Worked examples before cold solves, progressive hints.",
  },
  {
    id: "interviewing",
    theta0: 0.3,
    title: "Actively interviewing",
    sub: "Tier 2–3 · Pattern playbooks, SQL windows, ACID & graphs.",
  },
  {
    id: "staff",
    theta0: 1.0,
    title: "Senior / Staff loop",
    sub: "Tier 3–4 · Minimal scaffolding; Tier-0 collapsed as mastered.",
  },
] as const;

function humanizeEstimate(est?: { theta: number; count: number }): {
  label: string;
  variant: "confirmed" | "provisional" | "bottleneck" | "neutral";
} {
  if (!est || est.count === 0) return { label: "Uncalibrated", variant: "neutral" };
  if (est.theta >= 0.4) return { label: "Solid", variant: "confirmed" };
  if (est.theta >= -0.3) return { label: "Needs Refresh", variant: "provisional" };
  return { label: "Priority Bottleneck", variant: "bottleneck" };
}

export default function OnboardingPage() {
  const router = useRouter();
  const [me, setMe] = useState<AuthMeResponse | null>(null);
  const [step, setStep] = useState<DiagnosticStepPayload | null>(null);
  const [phase, setPhase] = useState<"track" | "floor" | "calibrate" | "baseline">("track");
  const [selectedTrack, setSelectedTrack] = useState<string>("general_swe");
  const [targetRole, setTargetRole] = useState<string>("SDE-2 / Backend");
  const [selectedFloor, setSelectedFloor] = useState<string>("basics");
  const [explanationDepth, setExplanationDepth] = useState<"step_by_step" | "concise">(
    "step_by_step",
  );
  const [targetDate, setTargetDate] = useState("");
  const [showLeetCode, setShowLeetCode] = useState(false);

  const [skippedDomains, setSkippedDomains] = useState<Domain[]>([]);
  const [skipCoding, setSkipCoding] = useState(false);

  const [selectedIdx, setSelectedIdx] = useState<0 | 1 | 2 | 3 | null>(null);
  const [mcqStartMs, setMcqStartMs] = useState<number>(() => Date.now());
  const [lastOutcome, setLastOutcome] = useState<{ correct: boolean; rationale: string } | null>(
    null,
  );
  const [frontierLog, setFrontierLog] = useState<Array<{ domain: Domain; status: string }>>([]);

  const [sourceCode, setSourceCode] = useState("");
  const [timerSession, setTimerSession] = useState<TimerSessionDto | null>(null);
  const [timerTotalMs, setTimerTotalMs] = useState(0);
  const [probeFeedback, setProbeFeedback] = useState<string | null>(null);

  const [leetcodeUsername, setLeetcodeUsername] = useState("");
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadStep = useCallback(
    async (skipped: readonly Domain[], noCoding: boolean) => {
      const params = new URLSearchParams();
      if (skipped.length > 0) params.set("skippedDomains", skipped.join(","));
      if (noCoding) params.set("skipCoding", "true");
      const res = await apiFetch<DiagnosticStepPayload>(`/api/diagnostic?${params.toString()}`);
      if (!res.ok || !res.data) {
        setError(res.error ?? "Failed to load calibration step.");
        return;
      }
      setStep(res.data);
      setSelectedIdx(null);
      setMcqStartMs(Date.now());
      if (res.data.stepType === "ready_to_synthesize") {
        setPhase("baseline");
      }
      if (res.data.stepType === "coding_probe" && me) {
        setSourceCode(res.data.probe.starter_templates[me.profile.target_language]);
      }
    },
    [me],
  );

  useEffect(() => {
    let active = true;
    (async () => {
      const authRes = await apiFetch<AuthMeResponse>("/api/auth/me");
      if (!active) return;
      if (!authRes.ok || !authRes.data) {
        router.replace("/login");
        return;
      }
      setCsrfToken(authRes.data.csrfToken);
      setMe(authRes.data);
      setLeetcodeUsername(authRes.data.profile.leetcode_username ?? "");
      const matchingCard = TRACK_CARDS.find(
        (c) => c.trackId === authRes.data?.profile.track_id,
      );
      if (matchingCard) {
        setSelectedTrack(matchingCard.id);
      }

      const diagRes = await apiFetch<DiagnosticStepPayload>("/api/diagnostic");
      if (!active) return;
      if (diagRes.ok && diagRes.data) {
        setStep(diagRes.data);
        setMcqStartMs(Date.now());
        if (diagRes.data.stepType === "ready_to_synthesize") {
          setPhase("baseline");
        } else if (diagRes.data.stepType === "coding_probe") {
          setSourceCode(diagRes.data.probe.starter_templates[authRes.data.profile.target_language]);
        }
      } else {
        setError(diagRes.error ?? "Failed to load calibration step.");
      }
    })();
    return () => {
      active = false;
    };
  }, [router]);

  async function handleContinueTrack() {
    const track = TRACK_CARDS.find((t) => t.id === selectedTrack) ?? TRACK_CARDS[0];
    const derivedDays = computeSprintDaysFromDate(targetDate) ?? track.sprintDays;
    await apiFetch("/api/settings", {
      method: "PATCH",
      body: {
        track_id: track.trackId,
        loop_profile_id: track.loopProfileId,
        sprint_days: Math.min(90, Math.max(7, derivedDays)),
      },
    });
    try {
      window.localStorage.setItem("cadence-target-role", targetRole);
      if (targetDate) window.localStorage.setItem("cadence-target-date", targetDate);
    } catch {
      // ignore storage errors
    }
    setPhase("floor");
  }

  async function handleContinueFloor() {
    const bandMap: Record<string, 0 | 1 | 2 | 3> = {
      scratch: 0,
      basics: 1,
      interviewing: 2,
      staff: 3,
    };
    const starting_floor_band = bandMap[selectedFloor] ?? 1;
    try {
      window.localStorage.setItem("cadence-starting-floor", selectedFloor);
      window.localStorage.setItem("cadence-explanation-depth", explanationDepth);
    } catch {
      // ignore
    }
    await apiFetch("/api/diagnostic", {
      method: "POST",
      body: {
        action: "set_floor",
        starting_floor_band,
        explanation_depth: explanationDepth,
      },
    });
    setPhase(step?.stepType === "ready_to_synthesize" ? "baseline" : "calibrate");
  }

  const handleSubmitMcq = useCallback(async () => {
    if (step?.stepType !== "mcq" || selectedIdx === null || busy) return;
    setBusy(true);
    setError(null);
    const rtMs = Math.min(90_000, Math.max(500, Date.now() - mcqStartMs));
    const currentDomain = step.item.domain;
    const res = await apiFetch<{ correct: boolean; rationale: string }>("/api/diagnostic", {
      method: "POST",
      body: {
        action: "answer_mcq",
        itemId: step.item.id,
        selectedIndex: selectedIdx,
        responseTimeMs: rtMs,
        clientEventId: makeClientEventId("mcq"),
      },
    });
    setBusy(false);
    if (!res.ok || !res.data) {
      setError(res.error ?? "Failed to record response.");
      return;
    }
    setLastOutcome({ correct: res.data.correct, rationale: res.data.rationale });
    setFrontierLog((prev) => [
      ...prev.filter((f) => f.domain !== currentDomain),
      { domain: currentDomain, status: res.data!.correct ? "Solid" : "Calibrating" },
    ]);
    await loadStep(skippedDomains, skipCoding);
  }, [busy, loadStep, mcqStartMs, selectedIdx, skipCoding, skippedDomains, step]);

  const handleSkipDomain = useCallback(
    async (domain: Domain) => {
      if (skippedDomains.includes(domain)) return;
      const nextSkipped = [...skippedDomains, domain];
      setSkippedDomains(nextSkipped);
      setLastOutcome(null);
      setFrontierLog((prev) => [
        ...prev.filter((f) => f.domain !== domain),
        { domain, status: "Uncalibrated" },
      ]);
      await loadStep(nextSkipped, skipCoding);
    },
    [loadStep, skipCoding, skippedDomains],
  );

  async function handleSubmitProbe(manualSolved?: boolean): Promise<void> {
    if (step?.stepType !== "coding_probe") return;
    setBusy(true);
    setError(null);
    const res = await apiFetch<{ solved: boolean; executionVerified: boolean }>("/api/diagnostic", {
      method: "POST",
      body: {
        action: "submit_probe",
        probeId: step.probe.id,
        sourceCode,
        ...(timerSession ? { timerSessionId: timerSession.id } : {}),
        elapsedMinutes: Math.max(0.5, timerTotalMs / 60_000),
        ...(manualSolved !== undefined ? { manualSolved } : {}),
        clientEventId: makeClientEventId("probe"),
      },
    });
    setBusy(false);
    if (!res.ok || !res.data) {
      setError(res.error ?? "Failed to submit coding check.");
      return;
    }
    setProbeFeedback(
      `Saved ${step.probe.title}: ${res.data.solved ? "Solid" : "Queued for reinforcement"}.`,
    );
    await loadStep(skippedDomains, skipCoding);
  }

  async function handleImportLeetCode(): Promise<void> {
    const trimmed = leetcodeUsername.trim();
    if (!trimmed) return;
    setBusy(true);
    setSyncMessage(null);
    await apiFetch("/api/settings", { method: "PATCH", body: { leetcode_username: trimmed } });
    const syncRes = await apiFetch<{
      unavailable: boolean;
      newlySynced: Array<{ slug: string }>;
    }>("/api/leetcode/sync", { method: "POST", body: { username: trimmed } });
    setBusy(false);
    if (!syncRes.ok || !syncRes.data) {
      setSyncMessage(syncRes.error ?? "LeetCode sync failed.");
      return;
    }
    setSyncMessage(
      syncRes.data.unavailable
        ? "LeetCode sync is unavailable right now — you can connect it later in Settings."
        : `Imported ${syncRes.data.newlySynced.length} accepted solves into your starting frontier.`,
    );
  }

  async function handleSynthesizePlan(): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch("/api/diagnostic", {
        method: "POST",
        body: {
          action: "complete",
          skippedDomains,
          skipCoding,
          clientEventId: makeClientEventId("complete"),
        },
      });
      if (!res.ok) {
        setError(res.error ?? "Failed to initialize Today's Queue.");
        setBusy(false);
        return;
      }
      router.replace("/today");
      router.refresh();
    } catch {
      setError("Network error while initializing Today's Queue. Please retry.");
      setBusy(false);
    }
  }

  // Keyboard grammar on Step 2: 1-4 selects, Enter confirms, S skips topic safely
  useEffect(() => {
    if (phase !== "calibrate" || step?.stepType !== "mcq") return;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() ?? "";
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.closest?.(".cm-editor")
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "1" || e.key === "2" || e.key === "3" || e.key === "4") {
        e.preventDefault();
        setSelectedIdx((Number(e.key) - 1) as 0 | 1 | 2 | 3);
      } else if (e.key === "Enter" && selectedIdx !== null && !busy) {
        e.preventDefault();
        void handleSubmitMcq();
      } else if (e.key.toLowerCase() === "s" && !busy && step?.stepType === "mcq") {
        e.preventDefault();
        void handleSkipDomain(step.item.domain);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, handleSkipDomain, handleSubmitMcq, phase, selectedIdx, step]);

  const mcqAnswered =
    step?.stepType === "mcq"
      ? step.domainProgress.dsa.answered +
        step.domainProgress.sql.answered +
        step.domainProgress.core_cs.answered
      : 0;
  const mcqCap =
    step?.stepType === "mcq"
      ? step.domainProgress.dsa.cap + step.domainProgress.sql.cap + step.domainProgress.core_cs.cap
      : 6;

  // Endowed progress starts at 15% (Step 0 checked)
  const progressRatio =
    phase === "track"
      ? 0.2
      : phase === "floor"
        ? 0.35
        : phase === "baseline"
          ? 1
          : Math.min(0.95, 0.4 + (mcqAnswered / Math.max(1, mcqCap)) * 0.5);

  const stepIndex = phase === "track" || phase === "floor" ? 1 : phase === "calibrate" ? 2 : 3;

  const [serverEvidence, setServerEvidence] = useState<{
    calibratedSkillCount: number;
    evidenceThreshold: number;
    evidenceProgressText: string;
    priorRangePct: [number, number] | null;
  } | null>(null);

  useEffect(() => {
    if (phase !== "baseline") return;
    let active = true;
    apiFetch<{
      calibratedSkillCount?: number;
      evidenceThreshold?: number;
      measurement?: {
        assessedSkillCount: number;
        evidenceThreshold: number;
      };
      priorRangePct?: [number, number] | null;
    }>("/api/profile")
      .then((res) => {
        if (!active || !res.ok || !res.data) return;
        const assessed = res.data.measurement?.assessedSkillCount ?? res.data.calibratedSkillCount ?? 0;
        const threshold = res.data.measurement?.evidenceThreshold ?? res.data.evidenceThreshold ?? 16;
        setServerEvidence({
          calibratedSkillCount: assessed,
          evidenceThreshold: threshold,
          evidenceProgressText: `Not enough signal yet — ${assessed} of ${threshold} skills assessed`,
          priorRangePct: res.data.priorRangePct ?? null,
        });
      })
      .catch(() => {
        // fallback to diagnosticPrior
      });
    return () => {
      active = false;
    };
  }, [phase]);

  // Shared prior range (server /api/profile is authoritative once available so onboarding & /profile match)
  const diagnosticPrior = computeDiagnosticPriorRange(
    step?.stepType === "ready_to_synthesize" ? step.domainEstimates : {},
  );
  const baselinePriorRange = serverEvidence?.priorRangePct ?? diagnosticPrior.priorRangePct;
  const baselineProgressText = serverEvidence?.evidenceProgressText ?? diagnosticPrior.progressText;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-ink)]">
      {/* Sticky Top Bar + 2px Hairline Endowed Progress */}
      <header className="sticky top-0 z-[var(--z-sticky)] bg-[var(--bg-surface)] border-b border-[var(--border-hairline)]">
        <div className="mx-auto flex h-14 max-w-[960px] items-center justify-between px-4 md:px-6">
          <div className="flex items-center gap-2 font-semibold text-[14px] text-[var(--text-ink)]">
            <CadenceMark size={16} />
            <span>Cadence</span>
            <span className="ml-2 font-mono text-[11px] text-[var(--text-muted)]">
              Step {stepIndex} / 3
            </span>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
          </div>
        </div>
        <HairlineProgress ratio={progressRatio} label="Onboarding calibration progress" />
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-[760px] flex-1 flex-col px-4 py-8 space-y-6"
      >
        {/* 4-Node Endowed Progress Stepper (Step 0 pre-checked) */}
        <nav
          aria-label="Calibration steps"
          className="grid grid-cols-2 gap-2 sm:grid-cols-4"
        >
          {[
            { num: 0, label: WORKSPACE_COPY["onb.step0"], done: true, active: false },
            { num: 1, label: "Target Loop", done: stepIndex > 1, active: stepIndex === 1 },
            { num: 2, label: "Calibration", done: stepIndex > 2, active: stepIndex === 2 },
            { num: 3, label: "Baseline", done: false, active: stepIndex === 3 },
          ].map((node) => (
            <div
              key={node.label}
              className={`flex items-center gap-2 rounded-[6px] border px-3 py-2 text-[12px] font-medium ${
                node.active
                  ? "border-[var(--brand-fill)] bg-[var(--brand-soft)] text-[var(--text-ink)]"
                  : node.done
                    ? "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)]"
                    : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)]"
              }`}
            >
              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10.5px] font-semibold ${
                  node.done
                    ? "bg-[var(--status-confirmed-soft)] text-[var(--status-confirmed)]"
                    : node.active
                      ? "bg-[var(--brand-fill)] text-white"
                      : "bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                }`}
              >
                {node.done ? <Check size={12} strokeWidth={2.5} /> : node.num}
              </span>
              <span className="truncate">{node.label}</span>
            </div>
          ))}
        </nav>

        {error && (
          <div
            role="alert"
            className="rounded-[6px] border border-[var(--status-weak)] bg-[var(--status-weak-soft)] px-3.5 py-2.5 text-[12.5px] font-medium text-[var(--status-weak)]"
          >
            {error}
          </div>
        )}

        {/* STEP 1: Target Loop */}
        {phase === "track" && (
          <section className="space-y-6">
            <div className="space-y-1.5">
              <div className="type-micro text-[var(--brand-text)]">STEP 1 · TARGET LOOP</div>
              <h1 className="type-h1 m-0 text-[var(--text-ink)]">
                {WORKSPACE_COPY["onb.step1.title"]}
              </h1>
              <p className="m-0 text-[14px] text-[var(--text-secondary)]">
                Pick the interview loop closest to your goal. You can change weights anytime in
                Settings.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {TRACK_CARDS.map((card) => {
                const active = selectedTrack === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedTrack(card.id)}
                    className={`flex flex-col justify-between gap-3 rounded-[8px] border p-4 text-left cursor-pointer transition-colors ${
                      active
                        ? "border-[var(--brand-fill)] bg-[var(--brand-soft)]"
                        : "border-[var(--border-hairline)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[14px] font-semibold text-[var(--text-ink)]">
                          {card.title}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--text-muted)]">
                          {card.sprintDays}d
                        </span>
                      </div>
                      <p className="m-0 text-[12.5px] leading-[1.5] text-[var(--text-secondary)]">
                        {card.body}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-4 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-[12.5px] font-medium text-[var(--text-ink)]">
                <span>Target role</span>
                <select
                  aria-label="Target role"
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value)}
                  className="h-[38px] rounded-[6px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-[13px] text-[var(--text-ink)]"
                >
                  <option value="SDE-1 / New Grad">SDE-1 / New Grad</option>
                  <option value="SDE-2 / Backend">SDE-2 / Backend</option>
                  <option value="Senior / L5 Systems">Senior / L5 Systems</option>
                  <option value="Staff / Principal">Staff / Principal</option>
                  <option value="Full-Stack Engineer">Full-Stack Engineer</option>
                </select>
              </label>
              <Input
                type="date"
                label="Target interview date"
                optionalTag="Builds your dated sprint"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
              />
              <div className="flex flex-col justify-end sm:col-span-2">
                <button
                  type="button"
                  onClick={() => setShowLeetCode((v) => !v)}
                  className="inline-flex h-[38px] items-center justify-between rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-ink)] cursor-pointer"
                >
                  <span>Import LeetCode profile (optional)</span>
                  <ChevronDown
                    size={14}
                    className={`transition-transform ${showLeetCode ? "rotate-180" : ""}`}
                  />
                </button>
              </div>
            </div>

            {showLeetCode && (
              <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    placeholder="LeetCode username"
                    value={leetcodeUsername}
                    onChange={(e) => setLeetcodeUsername(e.target.value)}
                  />
                  <Button
                    variant="secondary"
                    onClick={() => void handleImportLeetCode()}
                    loading={busy}
                    className="shrink-0"
                  >
                    Import history
                  </Button>
                </div>
                {syncMessage && (
                  <p className="m-0 text-[12px] text-[var(--text-secondary)]">{syncMessage}</p>
                )}
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              <Button
                variant="ghost"
                onClick={() => {
                  setSkippedDomains(["dsa", "sql", "core_cs"]);
                  setSkipCoding(true);
                  setPhase("baseline");
                }}
              >
                Skip calibration for now
              </Button>
              <Button variant="primary" size="lg" onClick={() => void handleContinueTrack()}>
                Continue to experience level
                <ArrowRight size={15} />
              </Button>
            </div>
          </section>
        )}

        {/* STEP 1.5: Stage-0 Experience Floor Selector (Delta 02 & UI-P0-03) */}
        {phase === "floor" && (
          <section className="space-y-6">
            <div className="space-y-1.5">
              <div className="type-micro text-[var(--brand-text)]">
                STEP 1.5 · STARTING CALIBRATION FLOOR
              </div>
              <h1 className="type-h1 m-0 text-[var(--text-ink)]">
                Where are you starting from today?
              </h1>
              <p className="m-0 text-[14px] text-[var(--text-secondary)]">
                Sets your Question 1 difficulty and scaffolding depth so you never hit cold-start
                shock.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {FLOOR_CARDS.map((card) => {
                const active = selectedFloor === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setSelectedFloor(card.id);
                      if (card.id === "scratch" || card.id === "basics") {
                        setExplanationDepth("step_by_step");
                      } else {
                        setExplanationDepth("concise");
                      }
                    }}
                    className={`flex flex-col gap-1.5 rounded-[8px] border p-4 text-left cursor-pointer transition-colors ${
                      active
                        ? "border-[var(--brand-fill)] bg-[var(--brand-soft)]"
                        : "border-[var(--border-hairline)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <span className="text-[14px] font-semibold text-[var(--text-ink)]">
                      {card.title}
                    </span>
                    <span className="text-[12.5px] leading-[1.45] text-[var(--text-secondary)]">
                      {card.sub}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[13px] font-medium text-[var(--text-ink)]">
                  Explanation Depth
                </div>
                <div className="text-[12px] text-[var(--text-muted)]">
                  Shapes micro-lessons, Guided Skeletons, and AI Bridge prompts.
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: "step_by_step", label: "Step-by-step guided" },
                    { id: "concise", label: "Concise" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={explanationDepth === opt.id}
                    onClick={() => setExplanationDepth(opt.id)}
                    className="cadence-pill"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <Button variant="ghost" onClick={() => setPhase("track")}>
                Back
              </Button>
              <Button variant="primary" size="lg" onClick={handleContinueFloor}>
                Start calibration
                <ArrowRight size={15} />
              </Button>
            </div>
          </section>
        )}

        {/* STEP 2: Adaptive Calibration Card */}
        {phase === "calibrate" && step?.stepType === "mcq" && (
          <section className="mx-auto w-full max-w-[680px] space-y-4">
            <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-6 shadow-[var(--shadow-card)] space-y-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge variant="neutral">{formatDomainShort(step.item.domain)}</Badge>
                  <span className="font-mono text-[11.5px] tabular-nums text-[var(--text-muted)]">
                    Question {mcqAnswered + 1} of {Math.max(mcqAnswered + 1, mcqCap)}
                  </span>
                </div>
                <span className="text-[12px] text-[var(--text-muted)]">
                  Untimed · Keyboard 1–4
                </span>
              </div>

              <h1 className="type-h2 m-0 text-[var(--text-ink)] leading-[1.45]">
                {step.item.question}
              </h1>

              <div className="space-y-2" role="radiogroup" aria-label="Answer choices">
                {step.item.options.map((opt, idx) => {
                  const chosen = selectedIdx === idx;
                  return (
                    <button
                      key={opt}
                      type="button"
                      role="radio"
                      aria-checked={chosen}
                      onClick={() => setSelectedIdx(idx as 0 | 1 | 2 | 3)}
                      className={`flex min-h-[48px] w-full items-center gap-3 rounded-[6px] border px-3.5 py-2.5 text-left text-[13.5px] cursor-pointer transition-colors ${
                        chosen
                          ? "border-[var(--brand-fill)] bg-[var(--brand-soft)] text-[var(--text-ink)] font-medium"
                          : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-ink)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)]"
                      }`}
                    >
                      <Kbd active={chosen} hideOnTouch={false}>
                        {idx + 1}
                      </Kbd>
                      <span className="leading-[1.45]">{opt}</span>
                    </button>
                  );
                })}
              </div>

              {lastOutcome && (
                <div
                  className={`rounded-[6px] border px-3 py-2 text-[12.5px] ${
                    lastOutcome.correct
                      ? "border-[var(--status-confirmed)] bg-[var(--status-confirmed-soft)] text-[var(--status-confirmed)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                  }`}
                >
                  {lastOutcome.rationale}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-4">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleSkipDomain(step.item.domain)}
                  disabled={busy}
                >
                  Haven&apos;t learned this yet (S) — skip without penalty
                </Button>
                <Button
                  variant="primary"
                  size="md"
                  disabled={selectedIdx === null}
                  loading={busy}
                  onClick={() => void handleSubmitMcq()}
                >
                  Confirm answer
                  <Kbd hideOnTouch className="bg-white/15 border-white/25 text-white">
                    ↵
                  </Kbd>
                </Button>
              </div>
            </div>

            {/* Live Knowledge Frontier Pills */}
            <div className="flex flex-wrap items-center gap-2 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2.5">
              <span className="type-micro text-[var(--text-muted)] mr-1">KNOWLEDGE FRONTIER</span>
              {(["dsa", "sql", "core_cs"] as const).map((d) => {
                const logged = frontierLog.find((f) => f.domain === d);
                const status = logged?.status ?? "Pending";
                return (
                  <Badge
                    key={d}
                    variant={
                      status === "Solid"
                        ? "confirmed"
                        : status === "Calibrating"
                          ? "provisional"
                          : "neutral"
                    }
                  >
                    {formatDomainShort(d)}: {status}
                  </Badge>
                );
              })}
            </div>
          </section>
        )}

        {/* Optional Practical Coding Probe */}
        {phase === "calibrate" && step?.stepType === "coding_probe" && (
          <section className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Code2 size={16} className="text-[var(--brand-text)]" />
                <h2 className="type-h2 m-0 text-[var(--text-ink)]">{step.probe.title}</h2>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSkipCoding(true);
                  void loadStep(skippedDomains, true);
                }}
              >
                Skip coding check
              </Button>
            </div>
            <p className="m-0 text-[13.5px] leading-[1.6] text-[var(--text-secondary)]">
              {step.probe.prompt}
            </p>
            <PhaseTimer
              itemId={step.probe.id}
              onSessionUpdate={(session, totalMs) => {
                setTimerSession(session);
                setTimerTotalMs(totalMs);
              }}
            />
            <CodeEditor
              value={sourceCode}
              onChange={setSourceCode}
              language={me?.profile.target_language ?? "python"}
            />
            {probeFeedback && (
              <p className="m-0 text-[12.5px] text-[var(--status-confirmed)]">{probeFeedback}</p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {step.executionMode === "manual" ? (
                <>
                  <Button variant="secondary" onClick={() => void handleSubmitProbe(false)}>
                    Needs practice
                  </Button>
                  <Button variant="primary" onClick={() => void handleSubmitProbe(true)}>
                    Mark solved
                  </Button>
                </>
              ) : (
                <Button variant="primary" loading={busy} onClick={() => void handleSubmitProbe()}>
                  Run &amp; verify probe
                </Button>
              )}
            </div>
          </section>
        )}

        {/* STEP 3: Baseline Reveal */}
        {phase === "baseline" && (
          <section className="mx-auto w-full max-w-[680px] rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-6 shadow-[var(--shadow-card)] space-y-6">
            <div className="space-y-1.5">
              <div className="type-micro text-[var(--brand-text)]">STEP 3 · BASELINE READY</div>
              <h1 className="type-h1 m-0 text-[var(--text-ink)]">
                {WORKSPACE_COPY["onb.step3.title"]}
              </h1>
              <p className="m-0 text-[13.5px] text-[var(--text-secondary)]">
                Your 120-node Skill DAG is seeded. Today&apos;s Queue prioritizes the highest-ROI
                bottlenecks first.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                <div className="type-micro text-[var(--text-muted)]">INITIAL PRIOR RANGE</div>
                <div className="mt-1 type-kpi-xl text-[var(--text-ink)]">
                  {baselinePriorRange
                    ? `${baselinePriorRange[0]}–${baselinePriorRange[1]}%`
                    : "Pending"}
                </div>
                <div className="mt-1 text-[12px] text-[var(--text-muted)]">
                  {baselineProgressText}. Exact pass odds unlock after calibration.
                </div>
              </div>

              <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-2">
                <div className="type-micro text-[var(--text-muted)]">DOMAIN SNAPSHOT</div>
                {(["dsa", "sql", "core_cs"] as const).map((d) => {
                  const est =
                    step?.stepType === "ready_to_synthesize" ? step.domainEstimates[d] : undefined;
                  const human = humanizeEstimate(est);
                  return (
                    <div key={d} className="flex items-center justify-between text-[12.5px]">
                      <span className="font-medium text-[var(--text-ink)]">
                        {formatDomainShort(d)}
                      </span>
                      <Badge variant={human.variant}>{human.label}</Badge>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end border-t border-[var(--border-hairline)] pt-4">
              <Button
                variant="primary"
                size="lg"
                loading={busy}
                onClick={() => void handleSynthesizePlan()}
              >
                {WORKSPACE_COPY["onb.step3.cta"]}
                <ArrowRight size={15} />
              </Button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
