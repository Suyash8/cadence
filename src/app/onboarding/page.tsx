"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { apiFetch, makeClientEventId, setCsrfToken } from "../_components/api-client";
import type { AuthMeResponse } from "../_components/AppShell";
import { CodeEditor } from "../_components/CodeEditor";
import { PhaseTimer, type TimerSessionDto } from "../_components/PhaseTimer";
import { ThemeToggle } from "../_components/ThemeToggle";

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

  return (
    <div className="min-h-screen flex flex-col">
      <header
        className="border-b px-4 py-2.5 flex items-center justify-between"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center gap-3">
          <span className="font-semibold text-sm tracking-tight">CADENCE</span>
          <span
            className="text-xs px-2 py-0.5 rounded border"
            style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}
          >
            ONBOARDING DIAGNOSTIC
          </span>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <button
            type="button"
            onClick={handleSignOut}
            className="px-2.5 py-1 text-xs rounded border cursor-pointer"
            style={{ borderColor: "var(--border-subtle)", color: "var(--text-ink)" }}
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
          <div className="cadence-card p-3 text-xs space-y-1" aria-live="polite">
            <div
              className="font-semibold"
              style={{
                color: mcqFeedback.correct
                  ? "var(--status-confirmed)"
                  : "var(--status-provisional)",
              }}
            >
              Last MCQ: {mcqFeedback.correct ? "CORRECT" : "INCORRECT"} · theta ={" "}
              <span className="font-mono-tabular">{mcqFeedback.theta.toFixed(2)}</span> (SE{" "}
              <span className="font-mono-tabular">{mcqFeedback.se.toFixed(2)}</span>)
            </div>
            <p className="m-0" style={{ color: "var(--text-muted)" }}>
              {mcqFeedback.rationale}
            </p>
          </div>
        )}

        {probeFeedback && (
          <div className="cadence-card p-3 text-xs font-mono-tabular" aria-live="polite">
            {probeFeedback}
          </div>
        )}

        {!step ? (
          <div className="cadence-card p-6 text-sm" style={{ color: "var(--text-muted)" }}>
            Loading diagnostic session...
          </div>
        ) : step.stepType === "mcq" ? (
          <section className="cadence-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <span
                  className="px-2 py-0.5 rounded border font-mono-tabular uppercase"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  Session A · {step.item.domain}
                </span>
                <span className="font-mono-tabular" style={{ color: "var(--text-muted)" }}>
                  {step.item.subskill_id} · 90s cap
                </span>
              </div>
              <div
                className="flex items-center gap-2 text-xs font-mono-tabular"
                style={{ color: "var(--text-muted)" }}
              >
                <span>
                  DSA {step.domainProgress.dsa.answered}/{step.domainProgress.dsa.cap}
                </span>
                <span>
                  SQL {step.domainProgress.sql.answered}/{step.domainProgress.sql.cap}
                </span>
                <span>
                  CS {step.domainProgress.core_cs.answered}/{step.domainProgress.core_cs.cap}
                </span>
              </div>
            </div>

            <h2 className="text-base font-medium m-0">{step.item.question}</h2>

            <div className="space-y-2" role="radiogroup" aria-label="Answer options">
              {step.item.options.map((opt, idx) => {
                const optionIdx = idx as 0 | 1 | 2 | 3;
                const checked = selectedIdx === optionIdx;
                return (
                  <label
                    key={optionIdx}
                    className="flex items-start gap-2.5 p-3 rounded border cursor-pointer text-sm"
                    style={{
                      borderColor: checked ? "var(--accent-text)" : "var(--border-subtle)",
                      backgroundColor: checked ? "var(--bg-canvas)" : "var(--bg-surface)",
                    }}
                  >
                    <input
                      type="radio"
                      name="mcq-option"
                      checked={checked}
                      onChange={() => setSelectedIdx(optionIdx)}
                      className="mt-0.5"
                    />
                    <span>{opt}</span>
                  </label>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleSkipDomain(step.item.domain)}
                  className="px-3 py-1.5 text-xs rounded border cursor-pointer"
                  style={{ borderColor: "var(--border-subtle)", color: "var(--text-ink)" }}
                >
                  Skip {step.item.domain.toUpperCase()} Domain
                </button>
                <button
                  type="button"
                  onClick={handleSynthesizePlan}
                  disabled={busy}
                  className="px-3 py-1.5 text-xs rounded border cursor-pointer"
                  style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}
                >
                  Skip Remaining Diagnostic & Build Plan
                </button>
              </div>
              <button
                type="button"
                disabled={busy || selectedIdx === null}
                onClick={handleSubmitMcq}
                className="px-4 py-1.5 text-xs font-semibold rounded cursor-pointer"
                style={{ backgroundColor: "var(--brand-fill)", color: "var(--brand-fill-ink)" }}
              >
                {busy ? "Submitting..." : "Submit Answer"}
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
          <section className="cadence-card p-6 space-y-5">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold m-0">Estimated Starting Readiness</h2>
              <p className="text-sm m-0" style={{ color: "var(--text-muted)" }}>
                Skipped topics start gently so you build momentum fast.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(["dsa", "sql", "core_cs"] as const).map((dom) => {
                const est = step.domainEstimates[dom];
                const label =
                  dom === "dsa" ? "Algorithms & DS" : dom === "sql" ? "SQL & Databases" : "Core CS";
                const elo = est ? Math.round(1500 + 200 * est.theta) : null;
                const pct = est
                  ? Math.max(8, Math.min(98, Math.round(((est.theta + 3) / 6) * 100)))
                  : 0;
                return (
                  <div
                    key={dom}
                    className="p-4 rounded-lg border space-y-2"
                    style={{
                      backgroundColor: "var(--bg-canvas)",
                      borderColor: "var(--border-subtle)",
                    }}
                  >
                    <div className="text-xs font-semibold">{label}</div>
                    <div className="text-2xl font-bold font-mono-tabular">
                      {elo !== null ? `Elo ${elo}` : "Fresh start"}
                    </div>
                    <div className="cadence-progress-track">
                      <div
                        className="cadence-progress-fill"
                        style={{
                          width: `${pct}%`,
                          backgroundColor:
                            pct >= 65
                              ? "var(--status-confirmed)"
                              : pct >= 35
                                ? "var(--status-provisional)"
                                : "var(--text-muted)",
                        }}
                      />
                    </div>
                    <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                      {est ? `Based on ${est.count} answers` : "Skipped — will ramp up gently"}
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
