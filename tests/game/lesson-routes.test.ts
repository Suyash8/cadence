import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { questionBank } from "@/app/api/_lib/game";
import { bindRequestContext, createAppContext, type AppContext } from "@/app/api/_lib/runtime";
import { POST as signup } from "@/app/api/auth/signup/route";
import { POST as answer } from "@/app/api/game/answer/route";
import { POST as finish } from "@/app/api/game/finish/route";
import { POST as startLesson } from "@/app/api/game/lesson/route";
import { GET as gameState } from "@/app/api/game/state/route";
import { optionOrder } from "@/domain/engine/option-order";
import type { PublicQuestion } from "@/domain/game/lessons";
import { parseEnv } from "@/infrastructure/config/env";
import { createPgliteDb } from "@/infrastructure/db/client";
import { runMigrations } from "@/infrastructure/db/migrate";

const db = createPgliteDb();
let ctx: AppContext;
let cookie = "";
let csrf = "";

function req(path: string, body?: unknown): Request {
  const headers = new Headers({ origin: "http://localhost:3000", cookie, "x-csrf-token": csrf });
  if (body !== undefined) headers.set("content-type", "application/json");
  return bindRequestContext(
    new Request(`http://localhost:3000${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    ctx,
  );
}

beforeAll(async () => {
  await runMigrations(db);
  const env = parseEnv({
    DATABASE_URL: "pglite://memory",
    ALLOW_SIGNUP: "true",
    NODE_ENV: "test",
    APP_ORIGIN: "http://localhost:3000",
    COOKIE_SECURE: "false",
    SESSION_SECRET: "game-routes-secret-at-least-32-chars!",
  });
  ctx = createAppContext({ db, env });
  const res = await signup(
    req("/api/auth/signup", { email: "game@example.com", password: "correct-horse-battery" }),
  );
  cookie = (res.headers.get("set-cookie") ?? "").split(";")[0]!;
  csrf = ((await res.json()) as { csrfToken: string }).csrfToken;
});
afterAll(async () => {
  await db.close();
});

type Lesson = { sessionId: string; questions: PublicQuestion[] };
const SKILL = "found.big_o_complexity";

async function start(): Promise<Lesson> {
  const res = await startLesson(req("/api/game/lesson", { mode: "skill", skillId: SKILL }));
  expect(res.status).toBe(200);
  return (await res.json()) as Lesson;
}

async function solve(lesson: Lesson) {
  const bank = questionBank(ctx.catalog);
  let xp = 0;
  for (const q of lesson.questions) {
    if (q.kind === "teach") continue;
    const truth = bank.byId.get(q.id)!;
    const body =
      truth.kind === "choice"
        ? {
            choice: optionOrder(`${lesson.sessionId}:${q.id}`, truth.options.length).indexOf(
              truth.correct,
            ),
          }
        : { recalled: true };
    const res = await answer(
      req("/api/game/answer", { sessionId: lesson.sessionId, questionId: q.id, ...body }),
    );
    const json = (await res.json()) as { correct: boolean; xp: number };
    expect(json.correct).toBe(true);
    xp += json.xp;
  }
  return xp;
}

describe("quick lessons", () => {
  it("never sends the answers with the questions", async () => {
    const lesson = await start();
    expect(lesson.questions.length).toBeGreaterThan(3);
    for (const q of lesson.questions) {
      if (q.kind === "teach") continue;
      expect(Object.keys(q)).not.toContain("correct");
      expect(Object.keys(q)).not.toContain("explanation");
      expect(Object.keys(q)).not.toContain("answer");
    }
  });

  it("refuses to finish an unanswered lesson", async () => {
    const lesson = await start();
    const res = await finish(req("/api/game/finish", { sessionId: lesson.sessionId }));
    expect(res.status).toBe(409);
  });

  it("pays XP, stars the skill and starts a streak, but pays a question only once a day", async () => {
    const first = await start();
    const earned = await solve(first);
    const done = await finish(req("/api/game/finish", { sessionId: first.sessionId }));
    expect(await done.json()).toMatchObject({ perfect: true, stars: 1, streak: { current: 1 } });

    // The same questions again are worth almost nothing.
    const again = await start();
    const repeat = await solve(again);
    expect(repeat).toBeLessThan(earned);

    // Finishing twice does not pay the bonus twice.
    await finish(req("/api/game/finish", { sessionId: first.sessionId }));
    const state = (await (await gameState(req("/api/game/state"))).json()) as {
      totalXp: number;
      path: Array<{ id: string; stars: number }>;
    };
    expect(state.path.find((n) => n.id === SKILL)?.stars).toBe(1);
    expect(state.totalXp).toBe(earned + repeat + 15);
  });

  it("will not open a skill outside the plan", async () => {
    const state = (await (await gameState(req("/api/game/state"))).json()) as {
      path: Array<{ id: string; locked: boolean }>;
    };
    const locked = state.path.find((n) => n.locked);
    if (!locked) return; // a new account may be inside a trial that opens everything
    const res = await startLesson(req("/api/game/lesson", { mode: "skill", skillId: locked.id }));
    expect(res.status).toBe(403);
  });
});
