import fs from "node:fs";
import path from "node:path";
import { createEmptyCard, fsrs, Rating, State, type Card } from "ts-fsrs";

interface GoldenStep {
  rating: 1 | 2 | 3 | 4;
  delta_days: number;
}

interface GoldenCase {
  name: string;
  steps: GoldenStep[];
}

interface GoldenStepOutput {
  rating: 1 | 2 | 3 | 4;
  review_ms: number;
  state: "New" | "Learning" | "Review" | "Relearning";
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  reps: number;
  lapses: number;
  due_ms: number;
}

interface GoldenVector {
  name: string;
  initial_ms: number;
  results: GoldenStepOutput[];
}

const STATE_NAMES: Record<State, "New" | "Learning" | "Review" | "Relearning"> = {
  [State.New]: "New",
  [State.Learning]: "Learning",
  [State.Review]: "Review",
  [State.Relearning]: "Relearning",
};

const RATING_MAP: Record<1 | 2 | 3 | 4, Rating.Again | Rating.Hard | Rating.Good | Rating.Easy> = {
  1: Rating.Again,
  2: Rating.Hard,
  3: Rating.Good,
  4: Rating.Easy,
};

const CASES: GoldenCase[] = [
  {
    name: "easy_from_new_then_good_and_hard",
    steps: [
      { rating: 4, delta_days: 0 },
      { rating: 3, delta_days: 15 },
      { rating: 2, delta_days: 30 },
      { rating: 4, delta_days: 45 },
    ],
  },
  {
    name: "good_learning_to_review_then_lapse_relearn",
    steps: [
      { rating: 3, delta_days: 0 },
      { rating: 3, delta_days: 1 },
      { rating: 3, delta_days: 4 },
      { rating: 1, delta_days: 10 },
      { rating: 3, delta_days: 1 },
      { rating: 3, delta_days: 5 },
    ],
  },
  {
    name: "again_then_hard_then_easy_graduation",
    steps: [
      { rating: 1, delta_days: 0 },
      { rating: 2, delta_days: 0 },
      { rating: 4, delta_days: 0 },
      { rating: 3, delta_days: 12 },
    ],
  },
  {
    name: "long_interval_retention_growth",
    steps: [
      { rating: 4, delta_days: 0 },
      { rating: 4, delta_days: 20 },
      { rating: 4, delta_days: 60 },
      { rating: 1, delta_days: 180 },
      { rating: 4, delta_days: 1 },
      { rating: 3, delta_days: 14 },
    ],
  },
];

function main(): void {
  const f = fsrs({ enable_fuzz: false });
  const initialMs = Date.UTC(2026, 0, 1, 9, 0, 0);
  const MS_PER_DAY = 24 * 3600 * 1000;

  const vectors: GoldenVector[] = CASES.map((testCase) => {
    let card: Card = createEmptyCard(new Date(initialMs));
    let currentMs = initialMs;
    const results: GoldenStepOutput[] = [];

    for (const step of testCase.steps) {
      currentMs += step.delta_days * MS_PER_DAY;
      const reviewDate = new Date(currentMs);
      const scheduling = f.repeat(card, reviewDate);
      const chosen = scheduling[RATING_MAP[step.rating]];
      card = chosen.card;

      results.push({
        rating: step.rating,
        review_ms: currentMs,
        state: STATE_NAMES[card.state],
        stability: card.stability,
        difficulty: card.difficulty,
        elapsed_days: card.elapsed_days,
        scheduled_days: card.scheduled_days,
        reps: card.reps,
        lapses: card.lapses,
        due_ms: card.due.getTime(),
      });
    }

    return {
      name: testCase.name,
      initial_ms: initialMs,
      results,
    };
  });

  const outPath = path.join(process.cwd(), "tests", "fixtures", "fsrs-golden-vectors.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify({ fsrs_version: "3.5.7", vectors }, null, 2)}\n`);
  console.log(`Wrote ${vectors.length} FSRS-4.5 golden vectors to ${outPath}`);
}

main();
