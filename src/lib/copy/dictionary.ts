// src/lib/copy/dictionary.ts — Cadence Verbatim Editorial Copy Dictionary
// Sentence case, concrete nouns, zero hype words, zero exclamation marks.

import { SKILL_COUNT, SQL_DRILL_COUNT } from "./skill-count";

export const WORKSPACE_COPY = {
  // Public Landing
  "nav.logo": "Cadence",
  "nav.signin": "Sign in",
  "nav.cta": "Start free",
  "hero.kicker": `${SKILL_COUNT} skills · 3 domains · ${SQL_DRILL_COUNT} SQL drills`,
  "hero.h1": "Practice the skills your interview loop tests.",
  "hero.sub": `Cadence tracks ${SKILL_COUNT} skills across algorithms, SQL and core CS. It rebuilds your queue after every attempt and simulates 1,000 hiring loops to estimate your pass odds.`,
  "hero.cta.primary": "Take the free check",
  "hero.cta.secondary": "See how it works",
  "hero.trust": "Free to start. No card. A short check sets your starting point. UPI and cards.",
  "workbench.tab1": "Today's queue",
  "workbench.tab2": "Skill graph",
  "workbench.tab3": "SQL sandbox",
  "proof.stat1": "skills tracked",
  "proof.stat2": "SQL drills that run in the browser",
  "proof.stat3": "simulated hiring loops",
  "proof.stat4": "plans",
  "pricing.free.title": "Starter",
  "pricing.free.price": "$0 / ₹0",
  "pricing.free.sub": "Foundations, plus practice in the browser.",
  "pricing.pro.title": "Pro",
  "pricing.pro.price": "$19 / mo · ₹599 / mo UPI",
  "pricing.pro.sub": "The full curriculum, generated drills, and pass odds.",

  // Auth
  "login.h1": "Sign in",
  "login.sub": "Your queue is where you left it.",
  "login.email.label": "Email",
  "login.email.ph": "you@company.com",
  "login.pass.label": "Password",
  "login.submit": "Sign in",
  "login.footer": "No account yet? Create one",
  "signup.h1": "Create your account",
  "signup.sub": "Takes about 30 seconds. A short check sets your starting point.",
  "signup.submit": "Create account",
  "signup.legal": "You can export everything as JSON from Settings, whenever you want.",

  // Onboarding
  "onb.step0": "Workspace ready",
  "onb.step1.title": "What loop are you preparing for?",
  "onb.step1.card1": `General SWE: algorithms, SQL and core CS across all ${SKILL_COUNT} skills`,
  "onb.step1.card2": "Systems and backend: concurrency, database internals, graphs, SQL.",
  "onb.step1.card3": "Startup sprint: the patterns that come up most, practical SQL, 14 days.",
  "onb.step1.date": "Interview date (optional). It sets your sprint length.",
  "onb.step2.sub": "Press 1 to 4 to answer, or S to skip a topic. Skipped topics stay unmeasured.",
  "onb.step2.skip": "Skip this topic (S)",
  "onb.step3.title": "Your starting point",
  "onb.step3.cta": "Open today's queue (G then T)",

  // Focus Studio
  "studio.tab.playbook": "Playbook",
  "studio.tab.problem": "Problem",
  "studio.tab.hints": "Hints",
  "studio.tab.notes": "Notes",
  "studio.btn.run": "Run",
  "studio.btn.submit": "Run hidden tests",
  "studio.btn.reset": "Reset to starter",
  "studio.hint1.lock": "Hint 1 · a nudge (after one run)",
  "studio.hint2.lock": "Hint 2 · the invariant and the data structure",
  "studio.hint3.lock": "Hint 3 · full walkthrough and complexity",
  "studio.fsrs.prompt": "How well did you recall it? (1 to 4)",
  "sql.schema.header": "Schema",
  "sql.explain.toggle": "Query plan",
  "peakend.title": "Today's queue is done",
  "peakend.sub": "Nothing is due until tomorrow morning. Stop here, or add one more drill.",
  "peakend.cta1": "Add a bonus drill",
  "peakend.cta2": "Open the skill graph",

  // Skill Graph, Readiness & AI Bridge
  "dag.title": "Skill graph",
  "dag.filter.all": `All (${SKILL_COUNT})`,
  "dag.filter.dsa": "DSA (61)",
  "dag.filter.sql": "SQL (15)",
  "dag.filter.cs": "Core CS (44)",
  "dag.filter.bottle": "Gaps only",
  "dag.inspector.cta": "Practice this skill",
  "dag.prereq.locked": "Finish the prerequisites first. Memorizing without them does not hold.",
  "prof.odds.label": "Pass odds",
  "prof.odds.sub": "1,000 simulated loops · 4 rounds",
  "prof.circadian.title": "Your best hours",
  "prof.traps.title": "Recurring mistakes",
  "bridge.title": "AI bridge",
  "bridge.sub": "Build a prompt for Claude, ChatGPT or Gemini, then paste the JSON back here.",
  "bridge.copy": "Copy prompt",
  "bridge.validate": "Validate and import",

  // Errors, Empty States & Confirmations
  "err.auth401": "Your session ended. Your draft is saved in this browser.",
  "err.authInvalid":
    "That email and password do not match. Check caps lock, or reset your password.",
  "err.offline":
    "You are offline. SQL and code editing still work here. Sync resumes when you reconnect.",
  "err.pgliteTimeout":
    "The query ran past 5 seconds and was stopped. Check for a recursive query with no exit condition, or a join without a key.",
  "err.notFound": "That page does not exist. G then T opens today's queue.",
  "err.crashBoundary":
    "Something broke while this page was loading. Reload, or send us the reference below if it keeps happening.",
  "empty.traps": "No recurring mistakes yet. Two misses on the same skill are logged here.",
  "empty.notes": "No notes yet. Write down the one thing you do not want to forget.",
  "toast.draftSaved": "Draft saved",
  "confirm.strictMode":
    "Start strict mode? The playbook and hints lock until you submit or leave strict mode.",
  "confirm.deleteAccount": `This deletes your account, all ${SKILL_COUNT} skill records and your review history. It cannot be undone. Type RESET and enter your password.`,
  "confirm.wipeProgress": "Reset every skill score and review interval? Type RESET to confirm.",
  "loading.queue": "Building today's queue...",
} as const;

export type CopyKey = keyof typeof WORKSPACE_COPY;
