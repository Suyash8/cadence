// src/lib/copy/dictionary.ts — Cadence 2.0 Verbatim Editorial Copy Dictionary
// Zero AI-slop phrases, zero raw internal engine enums, zero exclamation marks in workspace UI.

export const WORKSPACE_COPY = {
  // Public Landing
  "nav.logo": "Cadence",
  "nav.signin": "Sign in",
  "nav.cta": "Start free",
  "hero.kicker": "DETERMINISTIC INTERVIEW ENGINE · 72-SKILL DAG",
  "hero.h1": "Know exactly what will cost you the offer.",
  "hero.sub":
    "Cadence maps 72 skills across Algorithms, SQL, and Core CS, adapts your daily queue after every solve, and runs 1,000 simulated hiring loops to show what actually moves your odds.",
  "hero.cta.primary": "Start free diagnostic",
  "hero.cta.secondary": "Inspect engine",
  "hero.trust": "Start free · No credit card · 4-min calibration · UPI & global cards",
  "workbench.tab1": "Daily Queue",
  "workbench.tab2": "Skill DAG",
  "workbench.tab3": "SQL Sandbox",
  "proof.stat1": "72 Mapped DAG Skills",
  "proof.stat2": "36 In-Browser SQL Drills",
  "proof.stat3": "1,000 Simulated Hiring Loops",
  "proof.stat4": "3-Tier Fair Pricing",
  "pricing.free.title": "Starter",
  "pricing.free.price": "$0 / ₹0",
  "pricing.free.sub": "Tier-0 foundations, basic FSRS-6, and browser WASM sandbox.",
  "pricing.pro.title": "Cadence Pro",
  "pricing.pro.price": "$19 / mo · ₹599 / mo UPI",
  "pricing.pro.sub": "Full cognitive engine, 40 Direct AI drills/mo, 90-day UPI Sprint Pass.",

  // Auth
  "login.h1": "Sign in to Cadence",
  "login.sub": "Pick up where your decay curve left off.",
  "login.email.label": "Email address",
  "login.email.ph": "you@company.com",
  "login.pass.label": "Password",
  "login.pass.forgot": "Reset password",
  "login.submit": "Sign in",
  "login.oauth.github": "Continue with GitHub",
  "login.oauth.google": "Continue with Google",
  "login.footer": "New to Cadence? Create an account",
  "signup.h1": "Create your workspace",
  "signup.sub": "Takes 30 seconds. Your 4-minute calibration starts next.",
  "signup.submit": "Create free account",
  "signup.legal": "Your code and telemetry stay exportable as JSON anytime. Zero lock-in.",

  // Onboarding
  "onb.step0": "Workspace Ready",
  "onb.step1.title": "What loop are you targeting?",
  "onb.step1.card1": "General SWE — Balanced DSA, SQL, and Core CS across 72 nodes.",
  "onb.step1.card2": "Systems & Backend — Heavy concurrency, DB internals, graphs, SQL.",
  "onb.step1.card3": "Fast-Track Startup — High-ROI patterns, practical SQL, 14-day sprint.",
  "onb.step1.date": "Target interview date (optional — helps pace decay)",
  "onb.step2.sub": "Press 1–4 to answer, S to skip. Skipped topics simply stay uncalibrated.",
  "onb.step2.skip": "Skip topic (S) — calibrate later",
  "onb.step3.title": "Your initial readiness baseline",
  "onb.step3.cta": "Open Today's Queue (G T)",

  // Focus Studio
  "studio.tab.playbook": "Pattern Playbook",
  "studio.tab.problem": "Problem",
  "studio.tab.hints": "Hints",
  "studio.tab.notes": "My Notes",
  "studio.btn.run": "Run Code",
  "studio.btn.submit": "Submit",
  "studio.btn.reset": "Reset starter",
  "studio.hint1.lock": "Hint 1 · Intuition nudge (unlocks after 1 run)",
  "studio.hint2.lock": "Hint 2 · Invariant & data structure",
  "studio.hint3.lock": "Hint 3 · Complete walkthrough & complexity",
  "studio.fsrs.prompt": "How did that recall feel? (Press 1–4)",
  "sql.schema.header": "Schema Explorer",
  "sql.explain.toggle": "EXPLAIN ANALYZE",
  "peakend.title": "Today's queue cleared",
  "peakend.sub":
    "Your memory curve is flat until tomorrow at 09:00. Go touch grass, or pull one bonus drill forward.",
  "peakend.cta1": "Pull 1 bonus drill",
  "peakend.cta2": "Inspect Skill Graph",

  // Skill DAG, Readiness & AI Bridge
  "dag.title": "72-Node Skill Dependency Graph",
  "dag.filter.all": "All (72)",
  "dag.filter.dsa": "DSA (42)",
  "dag.filter.sql": "SQL (8)",
  "dag.filter.cs": "Core CS (22)",
  "dag.filter.bottle": "Bottlenecks only",
  "dag.inspector.cta": "Practice this skill now",
  "dag.prereq.locked": "Master prerequisites first to avoid blind memorization.",
  "prof.odds.label": "Simulated Hiring Loop Pass Odds",
  "prof.odds.sub": "1,000 Monte Carlo loops · 4 rounds (2 DSA, 1 SQL, 1 CS)",
  "prof.circadian.title": "Circadian Peak Efficiency",
  "prof.traps.title": "Recurring Failure Traps",
  "bridge.title": "AI Bridge · Zero Lock-In",
  "bridge.sub":
    "Compile a deterministic prompt for Claude, ChatGPT, or Gemini, then validate & import the JSON back here.",
  "bridge.copy": "Copy compiled prompt",
  "bridge.validate": "Validate & import JSON",

  // Errors, Empty States & Confirmations
  "err.auth401":
    "Session expired after 14 days of inactivity. Your unsaved editor draft is preserved locally.",
  "err.authInvalid": "Email or password didn't match. Check caps lock or request a reset link.",
  "err.offline":
    "Offline — PGlite SQL and local code edits still work. Cloud sync resumes automatically.",
  "err.pgliteTimeout":
    "PostgreSQL worker timed out after 5,000ms — likely an unbounded recursive CTE or Cartesian join.",
  "err.notFound":
    "Dead edge in the graph. That route doesn't exist — jump back to Today's Queue (G then T).",
  "err.crashBoundary":
    "A rendering error occurred in this panel. Your code buffer is safe in local storage.",
  "empty.traps": "No recurring traps logged yet. Traps appear automatically after 2 similar misses.",
  "empty.notes":
    "No notes for this problem yet. Jot down the one invariant you don't want to forget.",
  "toast.draftSaved": "Draft saved locally",
  "confirm.strictMode":
    "Start Strict Mode for this drill? Playbook and hints will lock until you submit or exit.",
  "confirm.wipeProgress": "Reset all 72 skill scores and FSRS intervals? Type RESET to confirm.",
  "loading.queue": "Computing today's optimal queue from 72 skill decay curves...",
} as const;

export type CopyKey = keyof typeof WORKSPACE_COPY;
