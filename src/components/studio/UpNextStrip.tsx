// src/components/studio/UpNextStrip.tsx — the rest of today's queue, under the drill.
//
// One quiet card, the same weight as the Readout: the next two or three items,
// the sub-skill and difficulty each one trains, and a way to jump to it. It
// reads only what the page already holds.

"use client";

import { ArrowRight } from "lucide-react";

export interface UpNextEntry {
  id: string;
  title: string;
  subskill: string | null;
  difficultyElo: number;
  minutes: number;
}

function difficultyLabel(elo: number): string {
  if (elo < 1300) return "Easy";
  if (elo < 1600) return "Moderate";
  return "Hard";
}

export function UpNextStrip({
  items,
  onSelect,
}: {
  items: readonly UpNextEntry[];
  onSelect: (id: string) => void;
}) {
  if (items.length === 0) return null;

  return (
    <section
      aria-label="Up next"
      className="mx-auto mt-6 max-w-190 rounded-lg border border-line bg-card px-5 py-4 md:px-9"
    >
      <h2 className="type-micro m-0">Up next</h2>
      <ul className="m-0 mt-1 list-none divide-y divide-line p-0">
        {items.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-4 py-2.5">
            <div className="min-w-0">
              <p className="m-0 line-clamp-2 text-caption font-semibold text-ink">{item.title}</p>
              <p className="m-0 mt-0.5 text-micro text-ink-muted">
                {[item.subskill, difficultyLabel(item.difficultyElo), `${item.minutes} min`]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelect(item.id)}
              className="cd-tap-target inline-flex shrink-0 items-center gap-1 border-0 bg-transparent p-0 text-caption font-semibold text-action-text hover:text-ink cursor-pointer"
            >
              Start
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
