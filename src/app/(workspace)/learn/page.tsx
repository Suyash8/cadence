"use client";

import {
  Award,
  Check,
  Code2,
  Cpu,
  Crown,
  Database,
  Flame,
  Gift,
  Lock,
  RotateCcw,
  Shuffle,
  Snowflake,
  Star,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { apiFetch } from "@/app/_components/api-client";
import type { GameState, Lesson, LessonMode, PathNode } from "@/components/game/api";
import { GoalRing, useGameState } from "@/components/game/Hud";
import { LessonPlayer } from "@/components/game/LessonPlayer";
import { Mascot } from "@/components/game/Mascot";
import { play } from "@/components/game/sound";
import { DAILY_GOALS } from "@/domain/game/rules";

const DOMAIN_ICON = { dsa: Code2, sql: Database, core_cs: Cpu } as const;
const FILTERS = [
  ["all", "Everything"],
  ["dsa", "Algorithms"],
  ["sql", "SQL"],
  ["core_cs", "Core CS"],
] as const;
/** Sideways offset of each node, repeating: the path winds instead of listing. */
const WINDING = [0, 44, 72, 44, 0, -44, -72, -44];

type Start = { mode: "skill"; skillId: string } | { mode: Exclude<LessonMode, "skill"> };

function units(path: PathNode[]) {
  const byCategory = new Map<string, PathNode[]>();
  for (const node of path) {
    const list = byCategory.get(node.category) ?? [];
    list.push(node);
    byCategory.set(node.category, list);
  }
  // Path order: a unit starts where its easiest skill does; locked units sink.
  return [...byCategory.entries()].sort(
    ([, a], [, b]) =>
      Number(a.every((n) => n.locked)) - Number(b.every((n) => n.locked)) ||
      Math.min(...a.map((n) => n.tier)) - Math.min(...b.map((n) => n.tier)),
  );
}

export default function LearnPage() {
  const { state, error, reload } = useGameState();
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [last, setLast] = useState<Start | null>(null);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all");

  const start = useCallback(
    async (body: Start) => {
      if (starting) return;
      setStarting(true);
      setProblem(null);
      play("tap");
      const res = await apiFetch<Lesson>("/api/game/lesson", { method: "POST", body });
      setStarting(false);
      if (!res.ok || !res.data) {
        setProblem(res.error ?? "The lesson could not be started.");
        return;
      }
      setOpen(null);
      setLast(body);
      setLesson(res.data);
    },
    [starting],
  );

  const shown = useMemo(
    () => (state?.path ?? []).filter((n) => filter === "all" || n.domain === filter),
    [state, filter],
  );
  const grouped = useMemo(() => units(shown), [shown]);
  const current = grouped.flatMap(([, nodes]) => nodes).find((n) => !n.locked && n.stars === 0);

  if (!state) {
    return (
      <div className="learn-loading" role="status">
        <Mascot mood={error ? "sad" : "think"} size={110} />
        <p>{error ?? "Loading your path"}</p>
        {error && (
          <button type="button" className="pop pop--go" onClick={reload}>
            Try again
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="learn">
      <div className="learn__main">
        <Hero state={state} current={current} busy={starting} onStart={start} />

        <div className="modes">
          <button
            type="button"
            className="mode mode--violet"
            onClick={() => void start({ mode: "mix" })}
          >
            <Shuffle size={24} aria-hidden="true" />
            <strong>Quick mix</strong>
            <small>Review what&apos;s fading</small>
          </button>
          <button
            type="button"
            className="mode mode--amber"
            onClick={() => void start({ mode: "lightning" })}
          >
            <Zap size={24} aria-hidden="true" />
            <strong>Lightning</strong>
            <small>60s. Best {state.bestLightning}</small>
          </button>
          <button
            type="button"
            className="mode mode--rose"
            disabled={state.missedCount === 0}
            onClick={() => void start({ mode: "rematch" })}
          >
            <RotateCcw size={24} aria-hidden="true" />
            <strong>Rematch</strong>
            <small>
              {state.missedCount === 0 ? "No misses to fix" : `${state.missedCount} to win back`}
            </small>
          </button>
          <Link href="/today" className="mode mode--sky">
            <Code2 size={24} aria-hidden="true" />
            <strong>Code drill</strong>
            <small>Today&apos;s queue. Big XP</small>
          </Link>
        </div>
        {problem && (
          <p className="lesson__error" role="alert">
            {problem}
          </p>
        )}

        <div className="chips" role="group" aria-label="Show on the path">
          {FILTERS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="chip"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
          <Link href="/roadmap" className="chip">
            Skill graph
          </Link>
        </div>

        {grouped.map(([category, nodes], unit) => (
          <section key={category} className={`unit unit--${unit % 4}`}>
            <header className="unit__banner">
              <div>
                <small>Unit {unit + 1}</small>
                <h2>{category}</h2>
              </div>
              <span>
                <Star size={18} aria-hidden="true" />
                {nodes.reduce((n, s) => n + s.stars, 0)}/{nodes.length * state.maxStars}
              </span>
            </header>
            <ol className="trail">
              {nodes.map((node, i) => {
                const Icon = node.locked
                  ? Lock
                  : node.stars >= state.maxStars
                    ? Crown
                    : DOMAIN_ICON[node.domain];
                const isCurrent = node.id === current?.id;
                const kind = node.locked
                  ? "locked"
                  : node.stars >= state.maxStars
                    ? "gold"
                    : node.stars > 0
                      ? "done"
                      : isCurrent
                        ? "current"
                        : "open";
                const side = WINDING[i % WINDING.length]!;
                return (
                  <li key={node.id} className="stop" style={{ ["--x" as string]: `${side}px` }}>
                    {isCurrent && (
                      <span className={`stop__pip${side > 0 ? " is-left" : ""}`}>
                        <Mascot mood="happy" size={72} />
                      </span>
                    )}
                    <button
                      type="button"
                      className={`node node--${kind}`}
                      aria-expanded={open === node.id}
                      aria-label={`${node.name}, ${node.locked ? "locked" : `${node.stars} of ${state.maxStars} stars`}`}
                      onClick={() => {
                        play("tap");
                        setOpen(open === node.id ? null : node.id);
                      }}
                    >
                      {isCurrent && <span className="node__flag">Start</span>}
                      <Icon size={30} aria-hidden="true" />
                    </button>
                    <span className="stop__stars" aria-hidden="true">
                      {Array.from({ length: state.maxStars }, (_, s) => (
                        <Star key={s} size={13} className={s < node.stars ? "is-on" : ""} />
                      ))}
                    </span>
                    <span className="stop__name">{node.name}</span>
                    {open === node.id && (
                      <div className="stop__card">
                        <strong>{node.name}</strong>
                        {node.locked ? (
                          <>
                            <p>This skill is part of a paid plan.</p>
                            <Link href="/pricing" className="pop pop--go pop--wide">
                              See plans
                            </Link>
                          </>
                        ) : (
                          <>
                            <p>
                              {node.stars === 0
                                ? "A two-minute idea, then questions."
                                : "Score 80% to earn another star."}
                            </p>
                            <button
                              type="button"
                              className="pop pop--go pop--wide"
                              disabled={starting}
                              onClick={() => void start({ mode: "skill", skillId: node.id })}
                              autoFocus
                            >
                              Start lesson
                            </button>
                            <Link
                              href={`/today?skill=${encodeURIComponent(node.id)}`}
                              className="stop__more"
                            >
                              Or write the code
                            </Link>
                          </>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>

      <Sidebar state={state} onGoal={reload} />

      {lesson && (
        <LessonPlayer
          key={lesson.sessionId}
          lesson={lesson}
          onClose={() => setLesson(null)}
          onAgain={() => {
            setLesson(null);
            if (last) void start(last);
          }}
        />
      )}
    </div>
  );
}

function Hero({
  state,
  current,
  busy,
  onStart,
}: {
  state: GameState;
  current: PathNode | undefined;
  busy: boolean;
  onStart: (s: Start) => Promise<void>;
}) {
  const { streak, todayStats, goal, week } = state;
  const done = todayStats.xp >= goal;
  const line = done
    ? "Goal done. Anything now is bonus."
    : streak.activeToday
      ? `${goal - todayStats.xp} XP to go today.`
      : streak.current > 0
        ? `One lesson keeps your ${streak.current}-day streak.`
        : "Three minutes starts a streak.";
  return (
    <section className={`hero${done ? " is-done" : ""}`}>
      <Mascot mood={done ? "cheer" : streak.activeToday ? "happy" : "idle"} size={116} />
      <div className="hero__text">
        <h1>{line}</h1>
        <div className="week" aria-label="Last seven days">
          {week.map((d) => (
            <span
              key={d.key}
              className={`week__day${d.active ? " is-on" : ""}${d.key === state.today ? " is-today" : ""}`}
            >
              <i aria-hidden="true">{d.active ? <Flame size={15} /> : null}</i>
              {"SMTWTFS"[new Date(`${d.key}T00:00:00Z`).getUTCDay()]}
              <span className="visually-hidden">{d.active ? "practised" : "no practice"}</span>
            </span>
          ))}
        </div>
        <button
          type="button"
          className="pop pop--go pop--wide"
          disabled={busy}
          onClick={() =>
            void onStart(current ? { mode: "skill", skillId: current.id } : { mode: "mix" })
          }
        >
          {current ? `Start: ${current.name}` : "Start a quick mix"}
        </button>
      </div>
    </section>
  );
}

function Sidebar({ state, onGoal }: { state: GameState; onGoal: () => void }) {
  const { level, streak, todayStats, goal, quests, achievements } = state;
  const earned = achievements.filter((a) => a.progress >= a.target).length;

  async function choose(value: number) {
    const res = await apiFetch("/api/game/goal", { method: "POST", body: { goal: value } });
    if (res.ok) onGoal();
  }

  return (
    <aside className="side" aria-label="Your progress">
      <section className="panel">
        <div className="level">
          <span className="level__badge">{level.level}</span>
          <div>
            <strong>{level.title}</strong>
            <div className="meter meter--violet" aria-hidden="true">
              <span style={{ width: `${(level.into / level.span) * 100}%` }} />
            </div>
            <small>
              {level.span - level.into} XP to level {level.level + 1}
            </small>
          </div>
        </div>
      </section>

      <section className="panel goal">
        <GoalRing value={todayStats.xp} goal={goal} size={76} />
        <div>
          <strong>
            {todayStats.xp}/{goal} XP today
          </strong>
          <small>
            <Snowflake size={13} aria-hidden="true" /> {streak.freezes} streak{" "}
            {streak.freezes === 1 ? "freeze" : "freezes"}. Best: {streak.best}
          </small>
          <div className="chips" role="group" aria-label="Daily goal">
            {DAILY_GOALS.map((g) => (
              <button
                key={g}
                type="button"
                className="chip"
                aria-pressed={g === goal}
                onClick={() => void choose(g)}
              >
                {g}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="panel">
        <h3>
          <Gift size={18} aria-hidden="true" /> Daily quests
        </h3>
        <ul className="quests">
          {quests.map((q) => (
            <li key={q.id} className={q.progress >= q.target ? "is-done" : ""}>
              <span>
                {q.label}
                {q.progress >= q.target ? (
                  <Check size={16} aria-label="done" />
                ) : (
                  <em>
                    {q.progress}/{q.target}
                  </em>
                )}
              </span>
              <div className="meter" aria-hidden="true">
                <span style={{ width: `${(q.progress / q.target) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
        <small>
          {state.chestOpened
            ? "Chest opened today."
            : `Finish all three for a ${state.chestXp} XP chest.`}
        </small>
      </section>

      <section className="panel">
        <h3>
          <Award size={18} aria-hidden="true" /> Badges {earned}/{achievements.length}
        </h3>
        <ul className="badges">
          {achievements.map((a) => (
            <li
              key={a.id}
              className={a.progress >= a.target ? "is-on" : ""}
              title={`${a.detail} (${a.progress}/${a.target})`}
            >
              <Award size={22} aria-hidden="true" />
              <span>{a.name}</span>
              <span className="visually-hidden">
                {a.detail}, {a.progress} of {a.target}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </aside>
  );
}
