// src/lib/copy/skill-count.ts
// The single source for the skill count used in copy and entitlements.
//
// This is deliberately a plain number rather than an import of
// content/skill-dag.json: the strings that need it render in client components,
// and importing the graph there would ship the whole DAG to the browser.
// tests/content/skill-count.test.ts pins this constant to the graph's node
// count and fails if any other file writes the number as a literal, so it
// cannot drift when the graph grows.

export const SKILL_COUNT = 140;

export const SQL_DRILL_COUNT = 78;

// The landing page's proof block breaks the same count down by domain, and it had drifted to
// 61/15/44 against a graph of 62/15/63. Same rule as the total: one source, pinned by the test.
export const SKILL_COUNT_BY_DOMAIN = { dsa: 62, sql: 15, coreCs: 63 } as const;
