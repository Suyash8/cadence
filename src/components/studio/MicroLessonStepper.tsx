// src/components/studio/MicroLessonStepper.tsx — Delta 01: 4-Step Interactive Micro-Lesson
"use client";

import { optionOrder } from "@/domain/engine/option-order";
import { ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Kbd } from "@/components/ui/Kbd";
import type { MicroLessonV3 } from "@/lib/schemas/content-v3";

const STEPS = [
  { id: 0, label: "1. Why it exists" },
  { id: 1, label: "2. The idea" },
  { id: 2, label: "3. A worked example" },
  { id: 3, label: "4. Check" },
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
    <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6">
      <div className="mx-auto max-w-205 border-t-2 border-ink pt-5">
        {/* 4-Step Hairline Stepper Header */}
        <div className="border-b border-line pb-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge variant="bottleneck">Lesson · tier {lesson.tier}</Badge>
              <span className="font-mono text-micro text-ink-muted">
                ~{lesson.estimated_minutes} min
              </span>
            </div>
            <button
              type="button"
              onClick={onStartDrill}
              className="text-caption font-medium text-ink-muted hover:text-ink bg-transparent border-0 cursor-pointer"
            >
              Skip to the drill
            </button>
          </div>

          <h1 className="type-h2 m-0 text-ink">{lesson.title}</h1>

          <div className="grid grid-cols-4 gap-1.5 pt-1">
            {STEPS.map((s) => {
              const active = stage === s.id;
              const done = stage > s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStage(s.id)}
                  className={`flex flex-col gap-1.5 rounded-sm py-1 text-left bg-transparent border-0 cursor-pointer`}
                >
                  <span
                    className="h-0.75 w-full rounded-full transition-colors"
                    style={{
                      backgroundColor: active
                        ? "var(--brand-fill)"
                        : done
                          ? "var(--status-confirmed)"
                          : "var(--border-strong)",
                    }}
                  />
                  <span
                    className={`font-mono text-micro truncate ${
                      active ? "font-semibold text-ink" : "text-ink-muted"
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
              <div className="type-micro text-action-text">Why this pattern exists</div>
              <p className="m-0 text-body leading-relaxed text-ink">{lesson.hook_md}</p>
            </div>
          )}

          {stage === 1 && (
            <div className="space-y-4">
              <div className="type-micro text-action-text">The invariant, in one sentence</div>
              <div className="rounded-sm border border-action-deep bg-action-soft p-4 text-body font-medium leading-normal text-ink">
                {lesson.mental_model}
              </div>
              <div className="rounded-sm border border-line bg-sunk px-3.5 py-2.5 font-mono text-caption text-ink-soft">
                Trace input: {lesson.worked_input}
              </div>
            </div>
          )}

          {stage === 2 && activeStep && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="type-micro text-action-text">
                  Worked example ({traceIdx + 1} / {lesson.worked_steps.length})
                </div>
                <span className="cadence-kbd-desktop font-mono text-micro text-ink-muted">
                  Use <Kbd>←</Kbd> <Kbd>→</Kbd> to scrub
                </span>
              </div>

              <div className="rounded-sm border border-line bg-sunk px-3.5 py-2 font-mono text-caption text-ink-soft">
                Input: {lesson.worked_input}
              </div>

              <div className="rounded-sm border border-action bg-action-soft p-4 space-y-2">
                <div className="font-mono text-caption font-semibold text-ink">
                  Step {activeStep.step_num}: {activeStep.state_snapshot}
                </div>
                <p className="m-0 text-body leading-normal text-ink-soft">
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
              <div className="type-micro text-action-text">30-second check</div>
              <p className="m-0 text-body font-medium leading-normal text-ink">{check.prompt_md}</p>

              {check.code_snippet && (
                <pre className="m-0 overflow-x-auto rounded-sm border border-line bg-sunk p-3 font-mono text-caption text-ink">
                  <code>{check.code_snippet}</code>
                </pre>
              )}

              <div className="space-y-2">
                {optionOrder(check.prompt_md, check.options.length).map((idx, position) => {
                  const opt = check.options[idx]!;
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
                      className={`flex min-h-11 w-full items-center gap-3 rounded-sm border px-3.5 py-2 text-left text-caption cursor-pointer transition-colors ${
                        isCorrect
                          ? "border-action-deep bg-action-soft text-action-text font-medium"
                          : isWrong
                            ? "border-danger bg-danger-soft text-danger-text"
                            : isSel
                              ? "border-action bg-action-soft text-ink"
                              : "border-line bg-ground text-ink hover:border-line-strong"
                      }`}
                    >
                      <Kbd hideOnTouch={false}>{position + 1}</Kbd>
                      <span>{opt}</span>
                    </button>
                  );
                })}
              </div>

              {checked && (
                <div
                  className={`flex items-start gap-2 rounded-sm border px-3.5 py-2.5 text-caption ${
                    checkPassed
                      ? "border-action-deep bg-action-soft text-action-text"
                      : "border-line-strong bg-sunk text-ink-soft"
                  }`}
                >
                  {checkPassed && <CheckCircle2 size={15} className="mt-0.5 shrink-0" />}
                  <span>{check.explanation}</span>
                </div>
              )}
            </div>
          )}

          {/* Footer Navigation */}
          <div className="flex items-center justify-between border-t border-line pt-4">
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
                Start the drill
                <ArrowRight size={14} />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
