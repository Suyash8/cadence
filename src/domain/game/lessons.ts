// Turns the content packs into short lessons. Pure: the caller supplies content and a seed.

import { optionOrder } from "@/domain/engine/option-order";

export interface BankSkill {
  id: string;
  name: string;
  category: string;
}

export interface BankContent {
  skills: readonly BankSkill[];
  mcqs: ReadonlyArray<{
    id: string;
    subskill_id: string;
    question: string;
    options: readonly string[];
    correct_index: number;
    rationale: string;
  }>;
  lessons: ReadonlyArray<{
    id: string;
    subskill_id: string;
    title: string;
    mental_model: string;
    visual_trace: readonly string[];
    common_pitfall: string;
    check_probe: {
      question: string;
      options: readonly string[];
      correct_index: number;
      explanation: string;
    };
  }>;
  cards: ReadonlyArray<{
    id: string;
    subskill_id: string;
    prompt: string;
    answer: string;
    key_points: readonly string[];
  }>;
  gaps: ReadonlyArray<{
    id: string;
    subskill_id: string;
    title: string;
    task: string;
    code: string;
    options: readonly string[];
    correct_index: number;
  }>;
}

export type Question =
  | {
      id: string;
      kind: "teach";
      skillId: string;
      title: string;
      body: string;
      trace: readonly string[];
      pitfall: string;
    }
  | {
      id: string;
      kind: "choice";
      skillId: string;
      prompt: string;
      code?: string;
      options: readonly string[];
      correct: number;
      explanation: string;
    }
  | {
      id: string;
      kind: "recall";
      skillId: string;
      prompt: string;
      answer: string;
      keyPoints: readonly string[];
    };

export interface QuestionBank {
  byId: Map<string, Question>;
  bySkill: Map<string, Question[]>;
  skills: Map<string, BankSkill>;
}

export function buildBank(content: BankContent): QuestionBank {
  const byId = new Map<string, Question>();
  const bySkill = new Map<string, Question[]>();
  const add = (q: Question) => {
    byId.set(q.id, q);
    const list = bySkill.get(q.skillId) ?? [];
    list.push(q);
    bySkill.set(q.skillId, list);
  };

  for (const l of content.lessons) {
    add({
      id: `teach:${l.id}`,
      kind: "teach",
      skillId: l.subskill_id,
      title: l.title,
      body: l.mental_model,
      trace: l.visual_trace,
      pitfall: l.common_pitfall,
    });
    add({
      id: `probe:${l.id}`,
      kind: "choice",
      skillId: l.subskill_id,
      prompt: l.check_probe.question,
      options: l.check_probe.options,
      correct: l.check_probe.correct_index,
      explanation: l.check_probe.explanation,
    });
  }
  for (const m of content.mcqs) {
    add({
      id: m.id,
      kind: "choice",
      skillId: m.subskill_id,
      prompt: m.question,
      options: m.options,
      correct: m.correct_index,
      explanation: m.rationale,
    });
  }
  for (const g of content.gaps) {
    add({
      id: g.id,
      kind: "choice",
      skillId: g.subskill_id,
      prompt: `${g.title}: which line fills the gap?\n${g.task}`,
      code: g.code,
      options: g.options,
      correct: g.correct_index,
      explanation: "Every other line fails at least one test case for this problem.",
    });
  }
  for (const c of content.cards) {
    add({
      id: c.id,
      kind: "recall",
      skillId: c.subskill_id,
      prompt: c.prompt,
      answer: c.answer,
      keyPoints: c.key_points,
    });
  }
  return { byId, bySkill, skills: new Map(content.skills.map((s) => [s.id, s])) };
}

/** Seeded shuffle, so a lesson can be rebuilt and tested. */
export function shuffled<T>(items: readonly T[], seed: string): T[] {
  return optionOrder(seed, items.length).map((i) => items[i]!);
}

const LESSON_LENGTH = 7;
const LIGHTNING_POOL = 40;

/** One skill: the idea first (until it has a star), then questions that get harder. */
export function skillLesson(
  bank: QuestionBank,
  skillId: string,
  seed: string,
  opts: { teach: boolean; allowed: ReadonlySet<string> },
): string[] {
  const own = shuffled(bank.bySkill.get(skillId) ?? [], seed);
  const of = (test: (q: Question) => boolean, n: number) => own.filter(test).slice(0, n);

  const teach = opts.teach ? of((q) => q.kind === "teach", 1) : [];
  const picked = [
    ...of((q) => q.id.startsWith("probe:"), 1),
    ...of((q) => q.id.startsWith("mcq."), 3),
    ...of((q) => q.id.startsWith("gap."), 2),
    ...of((q) => q.kind === "recall", 2),
  ].slice(0, LESSON_LENGTH);

  // Too thin on its own: mix in neighbours from the same category, which doubles as review.
  if (picked.length < LESSON_LENGTH) {
    const category = bank.skills.get(skillId)?.category;
    const neighbours = [...bank.skills.values()]
      .filter((s) => s.id !== skillId && s.category === category && opts.allowed.has(s.id))
      .flatMap((s) => bank.bySkill.get(s.id) ?? [])
      .filter((q) => q.kind === "choice" && q.id.startsWith("mcq."));
    picked.push(...shuffled(neighbours, seed).slice(0, LESSON_LENGTH - picked.length));
  }

  return [...teach, ...picked].map((q) => q.id);
}

/** Missed questions first, then skills already started, then whatever comes next. */
export function mixLesson(
  bank: QuestionBank,
  seed: string,
  opts: { missed: readonly string[]; started: readonly string[]; next: readonly string[] },
): string[] {
  const chosen = new Set(
    shuffled(opts.missed, seed)
      .slice(0, 4)
      .filter((id) => bank.byId.has(id)),
  );
  for (const pool of [opts.started, opts.next]) {
    const questions = pool
      .flatMap((s) => bank.bySkill.get(s) ?? [])
      .filter((q) => q.kind !== "teach");
    for (const q of shuffled(questions, seed)) {
      if (chosen.size >= LESSON_LENGTH) break;
      chosen.add(q.id);
    }
  }
  return [...chosen];
}

/** Short multiple-choice only: there is no time to read a paragraph. */
export function lightningRound(
  bank: QuestionBank,
  seed: string,
  allowed: ReadonlySet<string>,
): string[] {
  const quick = [...bank.byId.values()].filter(
    (q) =>
      q.kind === "choice" &&
      !q.code &&
      allowed.has(q.skillId) &&
      q.prompt.length <= 170 &&
      q.options.every((o) => o.length <= 80),
  );
  return shuffled(quick, seed)
    .slice(0, LIGHTNING_POOL)
    .map((q) => q.id);
}

/** What the browser may see before answering: no answer, no explanation, shuffled options. */
export function publicQuestion(bank: QuestionBank, id: string, sessionId: string) {
  const q = bank.byId.get(id);
  if (!q) return null;
  const skill = bank.skills.get(q.skillId)?.name ?? "";
  if (q.kind === "teach") return { ...q, skill };
  if (q.kind === "recall") return { id, kind: q.kind, skill, prompt: q.prompt };
  const order = optionOrder(`${sessionId}:${id}`, q.options.length);
  return {
    id,
    kind: q.kind,
    skill,
    prompt: q.prompt,
    ...(q.code ? { code: q.code } : {}),
    options: order.map((i) => q.options[i]!),
  };
}

export type PublicQuestion = NonNullable<ReturnType<typeof publicQuestion>>;
