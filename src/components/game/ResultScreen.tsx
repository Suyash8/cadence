"use client";

import { Award, Check, Flame, Gift, Snowflake, Star } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Confetti } from "@/components/ui/Confetti";
import type { LessonMode, LessonResult } from "./api";
import { Mascot } from "./Mascot";

function CountUp({ to, suffix = "" }: { to: number; suffix?: string }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(to);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 900);
      setShown(Math.round(to * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return (
    <>
      {shown}
      {suffix}
    </>
  );
}

export function ResultScreen({
  result,
  mode,
  earned,
  onClose,
  onAgain,
}: {
  result: LessonResult;
  mode: LessonMode;
  earned: number;
  onClose: () => void;
  onAgain: () => void;
}) {
  const stage = useRef<HTMLDivElement | null>(null);
  const bonus =
    result.chestXp + (mode === "lightning" || result.right === 0 ? 0 : result.perfect ? 15 : 10);
  const accuracy = result.total > 0 ? Math.round((result.right / result.total) * 100) : 0;
  const title =
    mode === "lightning"
      ? `${result.right} right in 60 seconds`
      : result.perfect
        ? "Flawless"
        : accuracy >= 80
          ? "Lesson complete"
          : "Done. That one was tough";

  return (
    <div className="result" ref={stage}>
      {(accuracy >= 80 || result.levelUp) && (
        <Confetti kind={result.levelUp ? "level-up" : "pass"} anchorRef={stage} />
      )}
      <div className="result__inner">
        <Mascot mood={accuracy >= 60 ? "cheer" : "happy"} size={132} />
        <h2 className="result__title">{title}</h2>

        <dl className="result__tiles">
          <div className="tile tile--reward">
            <dt>XP earned</dt>
            <dd>
              <CountUp to={earned + bonus} />
            </dd>
          </div>
          <div className="tile tile--go">
            <dt>Accuracy</dt>
            <dd>
              <CountUp to={accuracy} suffix="%" />
            </dd>
          </div>
          <div className="tile tile--info">
            <dt>{mode === "lightning" ? "Your best" : "Best run"}</dt>
            <dd>
              <CountUp to={mode === "lightning" ? result.bestLightning : result.bestCombo} />
            </dd>
          </div>
        </dl>

        <section className="result__card result__streak">
          <Flame size={40} aria-hidden="true" className="flame" />
          <div>
            <strong>
              {result.streak.current} day streak
              {result.streak.freezes > 0 && (
                <span className="freeze">
                  <Snowflake size={14} aria-hidden="true" />
                  {result.streak.freezes} saved
                </span>
              )}
            </strong>
            <div className="meter" aria-hidden="true">
              <span style={{ width: `${Math.min(100, (result.xpToday / result.goal) * 100)}%` }} />
            </div>
            <small>
              {result.xpToday >= result.goal
                ? "Daily goal done"
                : `${result.goal - result.xpToday} XP to today's goal`}
            </small>
          </div>
        </section>

        <ul className="result__news">
          {result.starEarned && (
            <li>
              <Star size={20} aria-hidden="true" /> New star on this skill ({result.stars} of 3)
            </li>
          )}
          {result.goalJustMet && (
            <li>
              <Check size={20} aria-hidden="true" /> You hit today&apos;s goal
            </li>
          )}
          {result.chestXp > 0 && (
            <li>
              <Gift size={20} aria-hidden="true" /> All quests done. Chest opened: +{result.chestXp}{" "}
              XP
            </li>
          )}
          {result.levelUp && (
            <li>
              <Award size={20} aria-hidden="true" /> Level {result.level.level}:{" "}
              {result.level.title}
            </li>
          )}
          {result.newAchievements.map((a) => (
            <li key={a.id}>
              <Award size={20} aria-hidden="true" /> Badge unlocked: {a.name}
            </li>
          ))}
        </ul>

        <div className="result__actions">
          <button type="button" className="pop pop--go pop--wide" onClick={onAgain} autoFocus>
            {mode === "lightning" ? "Beat it" : "One more"}
          </button>
          <button type="button" className="pop pop--ghost pop--wide" onClick={onClose}>
            Back to the path
          </button>
        </div>
      </div>
    </div>
  );
}
