"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { apiFetch, makeClientEventId, setCsrfToken } from "../_components/api-client";
import type { AuthMeResponse } from "../_components/AppShell";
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

export default function OnboardingPage() {
  const router = useRouter();
  const [me, setMe] = useState<AuthMeResponse | null>(null);
  const [step, setStep] = useState<DiagnosticStepPayload | null>(null);
  const [skippedDomains, setSkippedDomains] = useState<Domain[]>([]);
  const [skipCoding, setSkipCoding] = useState(false);

  // MCQ interaction state
  const [selectedIdx, setSelectedIdx] = useState<0 | 1 | 2 | 3 | null>(null);
  const [mcqStartMs, setMcqStartMs] = useState<number>(() => Date.now());
  const [mcqFeedback, setMcqFeedback] = useState<{
    correct: boolean;
    rationale: string;
    theta: number;
    se: number;
  } | null>(null);

  // Coding probe state
  const [sourceCode, setSourceCode] = useState("");
  const [timerSession, setTimerSession] = useState<TimerSessionDto | null>(null);
  const [timerTotalMs, setTimerTotalMs] = useState(0);
  const [probeFeedback, setProbeFeedback] = useState<string | null>(null);

  // Optional LeetCode import state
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
        setError(res.error ?? "Failed to load diagnostic step.");
        return;
      }
      setStep(res.data);
      setSelectedIdx(null);
      setMcqStartMs(Date.now());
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

      const diagRes = await apiFetch<DiagnosticStepPayload>("/api/diagnostic");
      if (!active) return;
      if (diagRes.ok && diagRes.data) {
        setStep(diagRes.data);
        setMcqStartMs(Date.now());
        if (diagRes.data.stepType === "coding_probe") {
          setSourceCode(diagRes.data.probe.starter_templates[authRes.data.profile.target_language]);
        }
      } else {
        setError(diagRes.error ?? "Failed to load diagnostic step.");
      }
    })();
    return () => {
      active = false;
    };
  }, [router]);

  async function handleSubmitMcq(): Promise<void> {
    if (step?.stepType !== "mcq" || selectedIdx === null) return;
    setBusy(true);
    setError(null);
    const rtMs = Math.min(90_000, Math.max(500, Date.now() - mcqStartMs));
    const res = await apiFetch<{
      correct: boolean;
      rationale: string;
      theta: number;
      se: number;
    }>("/api/diagnostic", {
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
      setError(res.error ?? "Failed to record MCQ response.");
      return;
    }
    setMcqFeedback(res.data);
    await loadStep(skippedDomains, skipCoding);
  }

  async function handleSkipDomain(domain: Domain): Promise<void> {
    if (skippedDomains.includes(domain)) return;
    const nextSkipped = [...skippedDomains, domain];
    setSkippedDomains(nextSkipped);
    setMcqFeedback(null);
    await loadStep(nextSkipped, skipCoding);
  }

  async function handleSubmitProbe(manualSolved?: boolean): Promise<void> {
    if (step?.stepType !== "coding_probe") return;
    setBusy(true);
    setError(null);
    const res = await apiFetch<{
      solved: boolean;
      tier: "T1" | "T3";
      executionVerified: boolean;
    }>("/api/diagnostic", {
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
      setError(res.error ?? "Failed to submit coding probe.");
      return;
    }
    setProbeFeedback(
      `Recorded ${step.probe.title}: ${res.data.solved ? "SOLVED" : "FAILED"} (${res.data.tier}, execution_verified=${String(res.data.executionVerified)})`,
    );
    await loadStep(skippedDomains, skipCoding);
  }

  async function handleSkipCodingSession(): Promise<void> {
    setSkipCoding(true);
    await loadStep(skippedDomains, true);
  }

  async function handleImportLeetCode(): Promise<void> {
    const trimmed = leetcodeUsername.trim();
    if (!trimmed) return;
    setBusy(true);
    setSyncMessage(null);
    await apiFetch("/api/settings", {
      method: "PATCH",
      body: { leetcode_username: trimmed },
    });
    const syncRes = await apiFetch<{
      synced: boolean;
      unavailable: boolean;
      reason?: string;
      newlySynced: Array<{ slug: string }>;
    }>("/api/leetcode/sync", {
      method: "POST",
      body: { username: trimmed },
    });
    setBusy(false);
    if (!syncRes.ok || !syncRes.data) {
      setSyncMessage(syncRes.error ?? "LeetCode sync failed.");
      return;
    }
    if (syncRes.data.unavailable) {
      setSyncMessage(
        `Sync unavailable (${syncRes.data.reason ?? "network/rate-limit"}) — continuing safely.`,
      );
    } else {
      setSyncMessage(
        `Imported ${syncRes.data.newlySynced.length} recent AC item(s) as T4 PROVISIONAL evidence.`,
      );
    }
  }

  async function handleSynthesizePlan(): Promise<void> {
    setBusy(true);
    setError(null);
    const res = await apiFetch("/api/diagnostic", {
      method: "POST",
      body: {
        action: "complete",
        skippedDomains,
        skipCoding,
        clientEventId: makeClientEventId("complete"),
      },
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error ?? "Failed to synthesize Day 1 roadmap.");
      return;
    }
    router.replace("/today");
  }

  async function handleSignOut(): Promise<void> {
    await apiFetch("/api/auth/logout", { method: "POST", body: {} });
    setCsrfToken(null);
    router.replace("/login");
  }

  // Keyboard-first MCQ answering: 1-4 selects option, Enter submits
  useEffect(() => {
    if (step?.stepType !== "mcq") return;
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
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const mcqAnswered =
    step?.stepType === "mcq"
      ? step.domainProgress.dsa.answered +
        step.domainProgress.sql.answered +
        step.domainProgress.core_cs.answered
      : 0;
  const mcqCap =
    step?.stepType === "mcq"
      ? step.domainProgress.dsa.cap + step.domainProgress.sql.cap + step.domainProgress.core_cs.cap
      : 1;
  const topProgressPct =
    step?.stepType === "mcq"
      ? Math.min(100, Math.round((mcqAnswered / Math.max(1, mcqCap)) * 100))
      : step?.stepType === "coding_probe"
        ? 85
        : step?.stepType === "ready_to_synthesize"
          ? 100
          : 0;

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      {/* Full-bleed 3px progress line across viewport */}
      <div className="h-[3px] w-full bg-subtle fixed top-0 inset-x-0 z-30">
        <div
          className="h-full transition-[width] duration-300"
          style={{ width: `${topProgressPct}%`, backgroundColor: "var(--brand-fill)" }}
        />
      </div>

      <header className="border-b border-hairline px-4 md:px-8 h-14 flex items-center justify-between bg-surface">
        <div className="flex items-center gap-2 font-semibold text-sm tracking-tight text-ink">
          <CadenceMark size={16} />
          <span>Cadence</span>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <button
            type="button"
            onClick={handleSignOut}
            className="cadence-btn-secondary px-2.5 py-1 text-xs"
          >
            Sign Out
          </button>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 max-w-4xl w-full mx-auto px-4 py-6 space-y-5"
      >
        <div className="cadence-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-xl font-semibold m-0">
              {step?.stepType === "ready_to_synthesize"
                ? "Your Diagnostic Report"
                : step?.stepType === "coding_probe"
                  ? "Step 2 of 2 · Optional Coding Probes"
                  : "Step 1 of 2 · Adaptive Skill Check"}
            </h1>
            <span
              className="text-xs font-medium px-2.5 py-0.5 rounded-full"
              style={{ backgroundColor: "var(--bg-subtle)", color: "var(--text-muted)" }}
            >
              {step?.stepType === "ready_to_synthesize"
                ? "All done"
                : step?.stepType === "coding_probe"
                  ? "~12 min each · optional"
                  : "~10–15 min · adapts to your level"}
            </span>
          </div>
          {step?.stepType === "mcq" && (
            <div className="space-y-1.5">
              {(() => {
                const answered =
                  step.domainProgress.dsa.answered +
                  step.domainProgress.sql.answered +
                  step.domainProgress.core_cs.answered;
                const cap =
                  step.domainProgress.dsa.cap +
                  step.domainProgress.sql.cap +
                  step.domainProgress.core_cs.cap;
                const pct = cap > 0 ? Math.min(100, Math.round((answered / cap) * 100)) : 0;
                return (
                  <>
                    <div className="cadence-progress-track">
                      <div
                        className="cadence-progress-fill"
                        style={{ width: `${pct}%`, backgroundColor: "var(--brand-fill)" }}
                      />
                    </div>
                    <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
                      {answered} of up to {cap} quick questions answered — skip any topic you want
                      to start fresh.
                    </p>
                  </>
                );
              })()}
            </div>
          )}
          {step?.stepType === "ready_to_synthesize" && (
            <p className="text-sm m-0" style={{ color: "var(--text-muted)" }}>
              Here&apos;s your personalized starting point before we build Day 1 of your plan.
            </p>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded border text-xs font-medium"
            style={{ borderColor: "var(--status-weak)", color: "var(--status-weak)" }}
          >
            {error}
          </div>
        )}

        {mcqFeedback && (
          <div
            className="border-l-2 pl-3.5 py-1 text-xs space-y-0.5"
            aria-live="polite"
            style={{
              borderColor: mcqFeedback.correct
                ? "var(--status-confirmed)"
                : "var(--status-provisional)",
            }}
          >
            <div
              className="font-semibold"
              style={{
                color: mcqFeedback.correct
                  ? "var(--status-confirmed)"
                  : "var(--status-provisional)",
              }}
            >
              {mcqFeedback.correct ? "✓ Correct" : "Not quite"}
            </div>
            <p className="m-0 text-muted">{mcqFeedback.rationale}</p>
          </div>
        )}

        {probeFeedback && (
          <div
            className="border-l-2 border-hairline-strong pl-3.5 py-1 text-xs text-muted"
            aria-live="polite"
          >
            {probeFeedback}
          </div>
        )}

        {!step ? (
          <div className="cadence-card p-6 text-sm text-muted">Loading...</div>
        ) : step.stepType === "mcq" ? (
          <section className="border border-hairline rounded-lg bg-elevated p-6 space-y-5">
            <div className="flex items-center justify-between gap-2 text-xs text-muted">
              <span className="font-medium text-ink">
                Question {mcqAnswered + 1} · {formatDomainShort(step.item.domain)}
              </span>
              <span className="font-mono-tabular">~90s pace · keys 1–4</span>
            </div>

            <h2 className="text-base font-medium m-0 leading-relaxed text-ink">
              {step.item.question}
            </h2>

            <div className="space-y-2" role="radiogroup" aria-label="Answer options">
              {step.item.options.map((opt, idx) => {
                const optionIdx = idx as 0 | 1 | 2 | 3;
                const checked = selectedIdx === optionIdx;
                return (
                  <label
                    key={optionIdx}
                    className={`flex items-center gap-3 p-3 rounded-md border cursor-pointer text-sm transition-colors ${
                      checked
                        ? "border-accent bg-surface text-ink font-medium"
                        : "border-hairline hover:bg-surface text-ink"
                    }`}
                  >
                    <input
                      type="radio"
                      name="mcq-option"
                      checked={checked}
                      onChange={() => setSelectedIdx(optionIdx)}
                      className="sr-only"
                    />
                    <kbd
                      className="w-6 h-6 rounded border text-xs font-mono-tabular inline-flex items-center justify-center shrink-0"
                      style={{
                        borderColor: checked ? "var(--accent-text)" : "var(--border-strong)",
                        color: checked ? "var(--accent-text)" : "var(--text-muted)",
                      }}
                    >
                      {idx + 1}
                    </kbd>
                    <span>{opt}</span>
                  </label>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-hairline">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleSkipDomain(step.item.domain)}
                  className="cadence-btn-secondary px-3 py-1.5 text-xs"
                >
                  Skip {formatDomainShort(step.item.domain)}
                </button>
                <button
                  type="button"
                  onClick={handleSynthesizePlan}
                  disabled={busy}
                  className="text-xs text-muted hover:text-ink bg-transparent border-0 cursor-pointer px-2"
                >
                  Skip rest &amp; build plan
                </button>
              </div>
              <button
                type="button"
                disabled={busy || selectedIdx === null}
                onClick={handleSubmitMcq}
                className="cadence-btn-primary px-4 py-1.5 text-xs"
              >
                {busy ? "Checking..." : "Next (Enter)"}
              </button>
            </div>
          </section>
        ) : step.stepType === "coding_probe" ? (
          <section className="space-y-4">
            <div className="cadence-card p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span
                    className="px-2 py-0.5 rounded border font-mono-tabular"
                    style={{ borderColor: "var(--border-subtle)" }}
                  >
                    Session B · Probe {step.completedGroups + 1}/{step.totalGroups}
                  </span>
                  <span
                    className="px-2 py-0.5 rounded border font-mono-tabular"
                    style={{
                      borderColor: "var(--border-subtle)",
                      color:
                        step.executionMode === "sandbox"
                          ? "var(--status-confirmed)"
                          : "var(--status-provisional)",
                    }}
                  >
                    {step.executionMode === "sandbox"
                      ? "SANDBOX VERIFIED · T1"
                      : "MANUAL MODE · execution_verified=false · T3"}
                  </span>
                </div>
                <span className="text-xs font-mono-tabular" style={{ color: "var(--text-muted)" }}>
                  12 min probe · Elo {step.probe.difficulty_elo}
                </span>
              </div>

              <h2 className="text-base font-semibold m-0">{step.probe.title}</h2>
              <p className="text-sm whitespace-pre-wrap m-0">{step.probe.prompt}</p>
            </div>

            <PhaseTimer
              key={step.probe.id}
              itemId={step.probe.id}
              onSessionUpdate={(sess, totalMs) => {
                setTimerSession(sess);
                setTimerTotalMs(totalMs);
              }}
            />

            <CodeEditor
              value={sourceCode}
              language={me?.profile.target_language ?? "python"}
              onChange={setSourceCode}
              ariaLabel="Diagnostic coding probe editor"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleSkipCodingSession}
                className="px-3 py-1.5 text-xs rounded border cursor-pointer"
                style={{ borderColor: "var(--border-subtle)", color: "var(--text-ink)" }}
              >
                Skip Coding Probes
              </button>

              {step.executionMode === "sandbox" ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSubmitProbe()}
                  className="px-4 py-1.5 text-xs font-semibold rounded cursor-pointer"
                  style={{ backgroundColor: "var(--brand-fill)", color: "var(--brand-fill-ink)" }}
                >
                  Run & Submit Probe (T1)
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSubmitProbe(false)}
                    className="px-3 py-1.5 text-xs rounded border cursor-pointer"
                    style={{ borderColor: "var(--status-weak)", color: "var(--status-weak)" }}
                  >
                    Self-Report Failed (T3)
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSubmitProbe(true)}
                    className="px-4 py-1.5 text-xs font-semibold rounded cursor-pointer"
                    style={{ backgroundColor: "var(--brand-fill)", color: "var(--brand-fill-ink)" }}
                  >
                    Self-Report Solved (T3)
                  </button>
                </div>
              )}
            </div>
          </section>
        ) : step.stepType === "cooldown" ? (
          <section className="cadence-card p-5 space-y-4">
            <h2 className="text-base font-semibold m-0">Diagnostic Retest Cooldown Active</h2>
            <p className="text-sm m-0" style={{ color: "var(--text-muted)" }}>
              Diagnostic retests are spaced by 14 days to prevent practice-effect inflation. Next
              eligible retest:{" "}
              <span className="font-mono-tabular" style={{ color: "var(--text-ink)" }}>
                {new Date(step.nextAllowedAtMs).toLocaleString()}
              </span>{" "}
              ({Math.ceil(step.cooldownRemainingMs / 86_400_000)} day(s) remaining).
            </p>
            <div>
              <a
                href="/today"
                className="inline-block px-4 py-2 text-xs font-semibold rounded no-underline"
                style={{ backgroundColor: "var(--brand-fill)", color: "var(--brand-fill-ink)" }}
              >
                Return to Today
              </a>
            </div>
          </section>
        ) : (
          <section className="border border-hairline rounded-lg bg-elevated p-6 space-y-6">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold m-0 text-ink">Starting Readiness Summary</h2>
              <p className="text-sm text-muted m-0">
                Skipped domains start gently so you build momentum on Day 1.
              </p>
            </div>
            <div className="space-y-4">
              {(["dsa", "sql", "core_cs"] as const).map((dom) => {
                const est = step.domainEstimates[dom];
                const label =
                  dom === "dsa"
                    ? "Algorithms & Data Structures"
                    : dom === "sql"
                      ? "SQL & Databases"
                      : "Core CS";
                const pct = est
                  ? Math.max(10, Math.min(98, Math.round(((est.theta + 3) / 6) * 100)))
                  : 0;
                const tierLabel = !est
                  ? "Starting fresh"
                  : pct >= 70
                    ? "Strong"
                    : pct >= 42
                      ? "Interview-Ready"
                      : "Foundation";
                return (
                  <div key={dom} className="space-y-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-ink">{label}</span>
                      <span className="text-xs font-medium text-muted">{tierLabel}</span>
                    </div>
                    <div className="cadence-progress-track">
                      <div
                        className="cadence-progress-fill"
                        style={{
                          width: `${pct}%`,
                          backgroundColor:
                            pct >= 70
                              ? "var(--status-confirmed)"
                              : pct >= 42
                                ? "var(--brand-fill)"
                                : "var(--text-muted)",
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div
              className="border-t pt-4 space-y-2"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <label htmlFor="onboard-lc" className="block text-xs font-medium">
                Optional LeetCode username import (recent ACs enter at T4 PROVISIONAL)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="onboard-lc"
                  type="text"
                  value={leetcodeUsername}
                  onChange={(e) => setLeetcodeUsername(e.target.value)}
                  className="px-3 py-1.5 text-sm rounded border flex-1 min-w-48"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-ink)",
                  }}
                />
                <button
                  type="button"
                  disabled={busy || !leetcodeUsername.trim()}
                  onClick={handleImportLeetCode}
                  className="px-3 py-1.5 text-xs rounded border cursor-pointer"
                  style={{ borderColor: "var(--border-subtle)", color: "var(--text-ink)" }}
                >
                  Import Recent ACs
                </button>
              </div>
              {syncMessage && (
                <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
                  {syncMessage}
                </p>
              )}
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleSynthesizePlan}
              className="cadence-btn-primary px-5 py-2.5 text-sm"
            >
              {busy ? "Building Your Plan..." : "Launch Day 1 Plan →"}
            </button>
          </section>
        )}
      </main>
    </div>
  );
}
