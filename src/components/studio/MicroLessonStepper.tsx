// src/components/studio/MicroLessonStepper.tsx — Delta 01: 4-Step Interactive Micro-Lesson
"use client";

import { ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Kbd } from "@/components/ui/Kbd";
import type { MicroLessonV3 } from "@/lib/schemas/content-v3";

const STEPS = [
  { id: 0, label: "1. Hook" },
  { id: 1, label: "2. Mental Model" },
  { id: 2, label: "3. Worked Trace" },
  { id: 3, label: "4. Micro-Check" },
] as const;

export function MicroLessonStepper({
  lesson,
  onStartDrill,
}: {
  lesson: MicroLessonV3;
  onStartDrill: () => void;
}) {
  const [stage, setStage] = useState<0 | 1 | 2 | 3>(0);
  const [traceIdx, setTraceIdx] = useState(0);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [checked, setChecked] = useState(false);

  const check = lesson.micro_checks[0];

  // Keyboard scrubber (ArrowLeft / ArrowRight) on Worked Trace step
  useEffect(() => {
    if (stage !== 2) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("input,textarea")) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        setTraceIdx((i) => Math.min(lesson.worked_steps.length - 1, i + 1));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setTraceIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lesson.worked_steps.length, stage]);

  const activeStep = lesson.worked_steps[traceIdx] ?? lesson.worked_steps[0];
  const checkPassed = checked && check && selectedChoice === check.correct_index;

  return (
    <div className="flex-1 overflow-y-auto px-4 py-8">
      <div className="mx-auto max-w-[720px] rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] shadow-[var(--shadow-card)] overflow-hidden">
        {/* 4-Step Hairline Stepper Header */}
        <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-6 py-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge variant="bottleneck">Micro-Lesson · Tier {lesson.tier}</Badge>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                ~{lesson.estimated_minutes} min
              </span>
            </div>
            <button
              type="button"
              onClick={onStartDrill}
              className="text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-ink)] bg-transparent border-0 cursor-pointer"
            >
              Skip to drill →
            </button>
          </div>

          <h1 className="type-h2 m-0 text-[var(--text-ink)]">{lesson.title}</h1>

          <div className="grid grid-cols-4 gap-1.5 pt-1">
            {STEPS.map((s) => {
              const active = stage === s.id;
              const done = stage > s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStage(s.id)}
                  className={`flex flex-col gap-1.5 rounded-[4px] py-1 text-left bg-transparent border-0 cursor-pointer`}
                >
                  <span
                    className="h-[3px] w-full rounded-full transition-colors"
                    style={{
                      backgroundColor: active
                        ? "var(--brand-fill)"
                        : done
                          ? "var(--status-confirmed)"
                          : "var(--border-strong)",
                    }}
                  />
                  <span
                    className={`font-mono text-[10.5px] truncate ${
                      active
                        ? "font-semibold text-[var(--text-ink)]"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    {s.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step Body */}
        <div className="p-6 space-y-5">
          {stage === 0 && (
            <div className="space-y-3">
              <div className="type-micro text-[var(--brand-text)]">WHY THIS PATTERN EXISTS</div>
              <p className="m-0 text-[14.5px] leading-[1.65] text-[var(--text-ink)]">
                {lesson.hook_md}
              </p>
            </div>
          )}

          {stage === 1 && (
            <div className="space-y-4">
              <div className="type-micro text-[var(--brand-text)]">ONE-SENTENCE INVARIANT</div>
              <div className="rounded-[8px] border border-[var(--brand-border)] bg-[var(--brand-soft)] p-4 text-[14.5px] font-medium leading-[1.6] text-[var(--text-ink)]">
                {lesson.mental_model}
              </div>
              <div className="rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5 font-mono text-[12px] text-[var(--text-secondary)]">
                Trace input: {lesson.worked_input}
              </div>
            </div>
          )}

          {stage === 2 && activeStep && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="type-micro text-[var(--brand-text)]">
                  INTERACTIVE WORKED TRACE ({traceIdx + 1} / {lesson.worked_steps.length})
                </div>
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  Use <Kbd>←</Kbd> <Kbd>→</Kbd> to scrub
                </span>
              </div>

              <div className="rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 font-mono text-[12px] text-[var(--text-secondary)]">
                Input: {lesson.worked_input}
              </div>

              <div className="rounded-[8px] border border-[var(--brand-fill)] bg-[var(--brand-soft)] p-4 space-y-2">
                <div className="font-mono text-[13px] font-semibold text-[var(--text-ink)]">
                  Step {activeStep.step_num}: {activeStep.state_snapshot}
                </div>
                <p className="m-0 text-[13.5px] leading-[1.55] text-[var(--text-secondary)]">
                  {activeStep.action_explanation}
                </p>
              </div>

              <div className="flex items-center justify-between">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={traceIdx === 0}
                  onClick={() => setTraceIdx((i) => Math.max(0, i - 1))}
                >
                  <ArrowLeft size={13} />
                  Prev step
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={traceIdx >= lesson.worked_steps.length - 1}
                  onClick={() =>
                    setTraceIdx((i) => Math.min(lesson.worked_steps.length - 1, i + 1))
                  }
                >
                  Next step
                  <ArrowRight size={13} />
                </Button>
              </div>
            </div>
          )}

          {stage === 3 && check && (
            <div className="space-y-4">
              <div className="type-micro text-[var(--brand-text)]">30-SECOND MICRO-CHECK</div>
              <p className="m-0 text-[14.5px] font-medium leading-[1.55] text-[var(--text-ink)]">
                {check.prompt_md}
              </p>

              {check.code_snippet && (
                <pre className="m-0 overflow-x-auto rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 font-mono text-[12px] text-[var(--text-ink)]">
                  <code>{check.code_snippet}</code>
                </pre>
              )}

              <div className="space-y-2">
                {check.options.map((opt, idx) => {
                  const isSel = selectedChoice === idx;
                  const isCorrect = checked && idx === check.correct_index;
                  const isWrong = checked && isSel && idx !== check.correct_index;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        setSelectedChoice(idx);
                        setChecked(true);
                      }}
                      className={`flex min-h-[44px] w-full items-center gap-3 rounded-[6px] border px-3.5 py-2 text-left text-[13px] cursor-pointer transition-colors ${
                        isCorrect
                          ? "border-[var(--status-confirmed)] bg-[var(--status-confirmed-soft)] text-[var(--status-confirmed)] font-medium"
                          : isWrong
                            ? "border-[var(--status-weak)] bg-[var(--status-weak-soft)] text-[var(--status-weak)]"
                            : isSel
                              ? "border-[var(--brand-fill)] bg-[var(--brand-soft)] text-[var(--text-ink)]"
                              : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-ink)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <Kbd hideOnTouch={false}>{idx + 1}</Kbd>
                      <span>{opt}</span>
                    </button>
                  );
                })}
              </div>

              {checked && (
                <div
                  className={`flex items-start gap-2 rounded-[6px] border px-3.5 py-2.5 text-[12.5px] ${
                    checkPassed
                      ? "border-[var(--status-confirmed)] bg-[var(--status-confirmed-soft)] text-[var(--status-confirmed)]"
                      : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                  }`}
                >
                  {checkPassed && <CheckCircle2 size={15} className="mt-0.5 shrink-0" />}
                  <span>{check.explanation}</span>
                </div>
              )}
            </div>
          )}

          {/* Footer Navigation */}
          <div className="flex items-center justify-between border-t border-[var(--border-hairline)] pt-4">
            <Button
              variant="ghost"
              disabled={stage === 0}
              onClick={() => setStage((s) => Math.max(0, s - 1) as 0 | 1 | 2 | 3)}
            >
              Back
            </Button>

            {stage < 3 ? (
              <Button
                variant="primary"
                onClick={() => setStage((s) => Math.min(3, s + 1) as 0 | 1 | 2 | 3)}
              >
                Continue
                <ArrowRight size={14} />
              </Button>
            ) : (
              <Button variant="primary" disabled={!checked} onClick={onStartDrill}>
                Start Guided Drill
                <ArrowRight size={14} />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
