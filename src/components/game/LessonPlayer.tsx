"use client";

import { Check, Flame, Timer, Volume2, VolumeX, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { apiFetch } from "@/app/_components/api-client";
import type { PublicQuestion } from "@/domain/game/lessons";
import { GAME_CHANGED, type AnswerResult, type Lesson, type LessonResult } from "./api";
import { Mascot } from "./Mascot";
import { Rich } from "./Rich";
import { ResultScreen } from "./ResultScreen";
import { buzz, play, setSoundEnabled, soundEnabled } from "./sound";

const PRAISE = ["Nice one", "Right on the beat", "Exactly", "You've got this", "Clean", "Spot on"];
const LIGHTNING_SECONDS = 60;

interface Step {
  question: PublicQuestion;
  retry: boolean;
}

interface Feedback {
  correct: boolean;
  xp: number;
  correctIndex?: number | undefined;
  explanation?: string | undefined;
}

export function LessonPlayer({
  lesson,
  onClose,
  onAgain,
}: {
  lesson: Lesson;
  onClose: () => void;
  onAgain: () => void;
}) {
  const lightning = lesson.mode === "lightning";
  const [queue, setQueue] = useState<Step[]>(() =>
    lesson.questions.map((question) => ({ question, retry: false })),
  );
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [revealed, setRevealed] = useState<{ answer: string; keyPoints: string[] } | null>(null);
  const [traceShown, setTraceShown] = useState(1);
  const [combo, setCombo] = useState(0);
  const [earned, setEarned] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [left, setLeft] = useState(LIGHTNING_SECONDS);
  const [result, setResult] = useState<LessonResult | null>(null);
  const [sound, setSound] = useState(true);
  const finishing = useRef(false);
  const dialog = useRef<HTMLDivElement | null>(null);

  const step = queue[index];
  const question = step?.question;

  useEffect(() => {
    setSound(soundEnabled());
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  const finish = useCallback(async () => {
    if (finishing.current) return;
    finishing.current = true;
    setBusy(true);
    const res = await apiFetch<LessonResult>("/api/game/finish", {
      method: "POST",
      body: { sessionId: lesson.sessionId },
    });
    setBusy(false);
    if (!res.ok || !res.data) {
      finishing.current = false;
      setError(res.error ?? "The result could not be saved.");
      return;
    }
    play("finish");
    buzz([30, 40, 60]);
    setResult(res.data);
    window.dispatchEvent(new Event(GAME_CHANGED));
  }, [lesson.sessionId]);

  const next = useCallback(() => {
    setFeedback(null);
    setPicked(null);
    setRevealed(null);
    setTraceShown(1);
    setError(null);
    if (index + 1 >= queue.length) void finish();
    else setIndex(index + 1);
  }, [finish, index, queue.length]);

  useEffect(() => {
    if (!lightning || result) return;
    if (left <= 0) {
      void finish();
      return;
    }
    const t = window.setTimeout(() => {
      if (left <= 6) play("tick");
      setLeft((s) => s - 1);
    }, 1000);
    return () => window.clearTimeout(t);
  }, [finish, left, lightning, result]);

  const send = useCallback(
    async (body: { choice?: number | null; recalled?: boolean; reveal?: boolean }) => {
      if (!question || busy) return null;
      setBusy(true);
      setError(null);
      const res = await apiFetch<AnswerResult & { answer?: string; keyPoints?: string[] }>(
        "/api/game/answer",
        {
          method: "POST",
          body: { sessionId: lesson.sessionId, questionId: question.id, ...body },
        },
      );
      setBusy(false);
      if (!res.ok || !res.data) {
        setError(res.error ?? "That did not send. Try again.");
        return null;
      }
      return res.data;
    },
    [busy, lesson.sessionId, question],
  );

  const settle = useCallback(
    (answer: AnswerResult) => {
      setCombo(answer.combo);
      setEarned((x) => x + answer.xp);
      play(answer.correct ? "right" : "wrong", answer.combo);
      buzz(answer.correct ? 20 : [40, 40, 40]);
      // A miss comes back once at the end, so the lesson finishes on getting it right.
      if (!answer.correct && !lightning && step && !step.retry) {
        setQueue((q) => [...q, { question: step.question, retry: true }]);
      }
    },
    [lightning, step],
  );

  const check = useCallback(
    async (choice: number | null) => {
      if (feedback) return;
      setPicked(choice);
      const answer = await send({ choice });
      if (!answer) return;
      settle(answer);
      setFeedback(answer);
    },
    [feedback, send, settle],
  );

  // Lightning moves on by itself once the colour has registered.
  useEffect(() => {
    if (!lightning || !feedback) return;
    const t = window.setTimeout(next, feedback.correct ? 450 : 900);
    return () => window.clearTimeout(t);
  }, [feedback, lightning, next]);

  const reveal = useCallback(async () => {
    const data = await send({ reveal: true });
    if (data?.answer) {
      play("tap");
      setRevealed({ answer: data.answer, keyPoints: data.keyPoints ?? [] });
    }
  }, [send]);

  const grade = useCallback(
    async (recalled: boolean) => {
      const answer = await send({ recalled });
      if (!answer) return;
      settle(answer);
      next();
    },
    [next, send, settle],
  );

  const primary = useCallback(() => {
    if (!question) return;
    if (feedback) {
      if (!lightning) next();
    } else if (question.kind === "teach") {
      if (traceShown < question.trace.length) setTraceShown((n) => n + 1);
      else next();
    } else if (question.kind === "recall") {
      if (revealed) void grade(true);
      else void reveal();
    } else if (picked !== null) void check(picked);
  }, [check, feedback, grade, lightning, next, picked, question, reveal, revealed, traceShown]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      // The workspace has single-key shortcuts; none of them should fire behind a lesson.
      if (e.metaKey || e.ctrlKey) return;
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        if (result) onClose();
        else setLeaving((v) => !v);
        return;
      }
      if (result || leaving) return;
      const n = Number(e.key);
      if (question?.kind === "choice" && n >= 1 && n <= question.options.length && !feedback) {
        e.preventDefault();
        if (lightning) void check(n - 1);
        else {
          play("tap");
          setPicked(n - 1);
        }
      } else if (e.key === "Enter" && !(e.target as HTMLElement).closest("button")) {
        e.preventDefault();
        primary();
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [check, feedback, leaving, lightning, onClose, primary, question, result]);

  const progress = lightning
    ? (left / LIGHTNING_SECONDS) * 100
    : ((index + (feedback ? 1 : 0)) / Math.max(1, queue.length)) * 100;
  const mood = feedback ? (feedback.correct ? (combo >= 3 ? "cheer" : "happy") : "sad") : "think";

  return createPortal(
    <div
      className="lesson"
      role="dialog"
      aria-modal="true"
      aria-label="Lesson"
      ref={dialog}
      tabIndex={-1}
    >
      {result ? (
        <ResultScreen
          result={result}
          mode={lesson.mode}
          earned={earned}
          onClose={onClose}
          onAgain={onAgain}
        />
      ) : (
        <>
          <header className="lesson__bar">
            <button type="button" className="icon-pop" onClick={() => setLeaving(true)}>
              <X size={22} aria-hidden="true" />
              <span className="visually-hidden">Leave lesson</span>
            </button>
            <div
              className={`meter${lightning ? " meter--time" : ""}`}
              role="progressbar"
              aria-label={lightning ? "Time left" : "Lesson progress"}
              aria-valuenow={Math.round(progress)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <span style={{ width: `${progress}%` }} />
            </div>
            {lightning && (
              <span className="lesson__clock">
                <Timer size={16} aria-hidden="true" />
                {left}s
              </span>
            )}
            <span className={`combo${combo >= 2 ? " is-on" : ""}`} key={combo} aria-live="polite">
              <Flame size={16} aria-hidden="true" />
              {combo}
            </span>
            <button
              type="button"
              className="icon-pop"
              aria-pressed={sound}
              onClick={() => {
                setSoundEnabled(!sound);
                setSound(!sound);
              }}
            >
              {sound ? (
                <Volume2 size={20} aria-hidden="true" />
              ) : (
                <VolumeX size={20} aria-hidden="true" />
              )}
              <span className="visually-hidden">Sound</span>
            </button>
          </header>

          {question && (
            <main className="lesson__body" key={`${question.id}:${index}`}>
              <p className="lesson__kicker">{step.retry ? "Another go" : question.skill}</p>

              {question.kind === "teach" && (
                <section className="teach">
                  <div className="teach__head">
                    <Mascot mood="happy" size={72} />
                    <h2>{question.title}</h2>
                  </div>
                  <div className="teach__idea">
                    <Rich text={question.body} />
                  </div>
                  <ol className="teach__trace">
                    {question.trace.slice(0, traceShown).map((line) => (
                      <li key={line}>
                        <Rich text={line} />
                      </li>
                    ))}
                  </ol>
                  {traceShown >= question.trace.length && (
                    <div className="teach__trap">
                      <strong>The trap</strong>
                      <Rich text={question.pitfall} />
                    </div>
                  )}
                </section>
              )}

              {question.kind === "choice" && (
                <section>
                  <div className="lesson__prompt">
                    <Rich text={question.prompt} />
                  </div>
                  {question.code && <pre className="lesson__code">{question.code}</pre>}
                  <div className="answers">
                    {question.options.map((option, i) => {
                      const state = feedback
                        ? i === feedback.correctIndex
                          ? " is-right"
                          : i === picked
                            ? " is-wrong"
                            : " is-dim"
                        : i === picked
                          ? " is-picked"
                          : "";
                      return (
                        <button
                          key={option}
                          type="button"
                          className={`answer${state}${question.code ? " answer--code" : ""}`}
                          disabled={Boolean(feedback) || busy}
                          aria-pressed={i === picked}
                          onClick={() => {
                            if (lightning) void check(i);
                            else {
                              play("tap");
                              setPicked(i);
                            }
                          }}
                        >
                          <kbd>{i + 1}</kbd>
                          <span>{option}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {question.kind === "recall" && (
                <section>
                  <div className="lesson__prompt">
                    <Rich text={question.prompt} />
                  </div>
                  {revealed ? (
                    <div className="flip">
                      <Rich text={revealed.answer} />
                      {revealed.keyPoints.length > 0 && (
                        <ul>
                          {revealed.keyPoints.map((point) => (
                            <li key={point}>
                              <Check size={16} aria-hidden="true" />
                              {point}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : (
                    <div className="lesson__think">
                      <Mascot mood="think" size={120} />
                      <p>Say your answer out loud, then flip the card.</p>
                    </div>
                  )}
                </section>
              )}
              {error && (
                <p className="lesson__error" role="alert">
                  {error}
                </p>
              )}
            </main>
          )}

          <footer
            className={`lesson__foot${feedback && !lightning ? (feedback.correct ? " is-right" : " is-wrong") : ""}`}
          >
            <div className="lesson__foot-inner">
              {feedback && !lightning ? (
                <>
                  <Mascot mood={mood} size={64} />
                  <div className="verdict" role="status">
                    <strong>
                      {feedback.correct ? PRAISE[index % PRAISE.length] : "Not quite"}
                      {feedback.xp > 0 && <span className="verdict__xp">+{feedback.xp} XP</span>}
                    </strong>
                    {feedback.explanation && <Rich text={feedback.explanation} />}
                  </div>
                  <button
                    type="button"
                    className={`pop ${feedback.correct ? "pop--go" : "pop--stop"}`}
                    onClick={next}
                    autoFocus
                  >
                    Continue
                  </button>
                </>
              ) : question?.kind === "choice" ? (
                lightning ? (
                  <span className="lesson__hint">Tap an answer. Every second counts.</span>
                ) : (
                  <>
                    <button
                      type="button"
                      className="pop pop--ghost"
                      onClick={() => void check(null)}
                      disabled={busy}
                    >
                      I don&apos;t know
                    </button>
                    <button
                      type="button"
                      className="pop pop--go"
                      disabled={picked === null || busy}
                      onClick={() => picked !== null && void check(picked)}
                    >
                      Check
                    </button>
                  </>
                )
              ) : question?.kind === "recall" && revealed ? (
                <>
                  <button
                    type="button"
                    className="pop pop--stop"
                    onClick={() => void grade(false)}
                    disabled={busy}
                  >
                    Missed it
                  </button>
                  <button
                    type="button"
                    className="pop pop--go"
                    onClick={() => void grade(true)}
                    disabled={busy}
                  >
                    Got it
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="pop pop--go pop--wide"
                  onClick={primary}
                  disabled={busy}
                >
                  {question?.kind === "recall"
                    ? "Flip the card"
                    : question?.kind === "teach"
                      ? traceShown < question.trace.length
                        ? "Show the next step"
                        : "Got it, quiz me"
                      : busy
                        ? "Saving"
                        : "Finish"}
                </button>
              )}
            </div>
            {!question && error && (
              <p className="lesson__error" role="alert">
                {error}
              </p>
            )}
          </footer>

          {leaving && (
            <div className="lesson__leave" role="alertdialog" aria-label="Leave this lesson?">
              <div>
                <Mascot mood="sad" size={88} />
                <h2>Leave this lesson?</h2>
                <p>XP you already earned stays. The finishing bonus does not.</p>
                <button
                  type="button"
                  className="pop pop--go pop--wide"
                  onClick={() => setLeaving(false)}
                  autoFocus
                >
                  Keep going
                </button>
                <button
                  type="button"
                  className="pop pop--ghost pop--wide"
                  onClick={() => {
                    window.dispatchEvent(new Event(GAME_CHANGED));
                    onClose();
                  }}
                >
                  Leave
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>,
    document.body,
  );
}
