// src/domain/engine/loop-profiles.ts — Canonical server interview loop profile metadata
// Pure domain module (zero I/O, zero Date.now(), zero Math.random()).

export interface LoopProfileSummary {
  readonly id: string;
  readonly name: string;
  readonly description: string;
}

export const LOOP_PROFILES: readonly [LoopProfileSummary, ...LoopProfileSummary[]] = [
  {
    id: "standard-swe-loop",
    name: "Standard SWE",
    description: "Phone screen, three algorithm rounds, core CS and SQL.",
  },
  {
    id: "systems-backend-loop",
    name: "Systems and backend",
    description:
      "Algorithms, concurrency, operating system and database internals, SQL query plans.",
  },
  {
    id: "fast-track-startup-loop",
    name: "Startup Practical",
    description: "Three rounds: practical coding, SQL, runtime basics.",
  },
] as const;
