# Cadence Content Pack Schema (`CONTENT_PACK_SCHEMA.md`)

All content under `content/` is schema-validated JSON decoupled from application code. Validation runs offline via `npm run content:validate` (in M3+) and `npm run content:validate-dag` (M0+).

---

## 1. URL Honesty & Provenance Policy

- **External problem links:** Only include slugs you are highly confident exist (e.g., Blind 75 / NeetCode 150). Never copy problem statements; link out only.
- **Verification timestamp:** All authored items ship with `"verified_at": null`. An optional live script (`npm run content:verify-live`) verifies LeetCode slugs and stamps `verified_at`. The UI renders an explicit unverified badge whenever `verified_at === null`.
- **Plain text:** All titles, prompts, rationales, and notes are rendered as plain text (no raw HTML or executable scripts).

---

## 2. Skill DAG (`content/skill-dag.json`)

```json
{
  "version": "1.0.0",
  "nodes": [
    {
      "id": "gr.shortest_path",
      "name": "Shortest Path Algorithms",
      "domain": "dsa",
      "category": "Graphs",
      "prerequisites": ["hp.top_k", "gr.traversal_grid"],
      "aliases": ["dijkstra", "bellman-ford", "shortest path", "weighted graph"],
      "interview_weights": {
        "systems-backend": 0.9,
        "general-sde": 0.85
      },
      "language_instantiated": false
    }
  ]
}
```

### Invariants

- Exact total node count: `72` (`42` `dsa`, `8` `sql`, `22` `core_cs`).
- No duplicate `id`s; every `prerequisites[]` entry references an existing node `id`; no self-loops.
- Acyclic DAG; `prerequisites.length <= 3`; longest path from any Tier-0 node `<= 4`.
- Tier-0 foundation nodes (15 IDs) have `prerequisites: []`; all remaining 57 nodes have `1 <= prerequisites.length <= 3`.
- Required edges:
  - `gr.shortest_path` depends on `hp.top_k` and `gr.traversal_grid`
  - `dp.knapsack` depends on `dp.one_d`
  - `os.sync_deadlocks` depends on `os.processes_threads`
- Every node has `aliases.length >= 1` (non-empty strings) and `interview_weights` values in `(0, 1]` matching every track in `content/tracks/*.json`.

---

## 3. Role Tracks (`content/tracks/*.json`)

```json
{
  "id": "systems-backend",
  "name": "Systems & Backend Engineering",
  "description": "Weighted toward concurrency, OS/DBMS internals, networking, and graph/DP problem solving.",
  "version": "1.0.0",
  "interview_weights": {
    "ah.frequency_maps": 0.85
  }
}
```

### Invariants

- Must include at least `systems-backend` and `general-sde`.
- `interview_weights` must contain keys for all `72` DAG sub-skill IDs, each a number in `(0, 1]`, and match `content/skill-dag.json` identically.

---

## 4. Loop Profiles (`content/loop-profiles/*.json`)

Preset interview-loop models for the Monte Carlo simulator (no hardcoded salary bands).

```json
{
  "id": "standard-swe-loop",
  "name": "Standard SWE Onsite Loop",
  "description": "1 phone screen + 3 coding/DSA rounds + 1 Core CS/SQL round.",
  "version": "1.0.0",
  "rounds": [
    {
      "id": "phone-screen",
      "name": "Technical Phone Screen",
      "sections": [
        {
          "domain": "dsa",
          "item_count": 2,
          "difficulty_range": [1250, 1650],
          "time_budget_minutes": 45
        }
      ],
      "pass_rule": { "min_items_passed": 2 }
    }
  ],
  "overall_pass_rule": {
    "min_rounds_passed": 4,
    "required_round_ids": ["phone-screen"]
  }
}
```

### Invariants

- At least `3` loop profiles (`standard-swe-loop`, `systems-backend-loop`, `fast-track-startup-loop`).
- `domain` ∈ `["dsa", "sql", "core_cs"]`; optional `subskill_ids[]` must reference valid DAG nodes in that domain.
- `difficulty_range`: `[min, max]` with `800 <= min <= max <= 2400`.
- `pass_rule.min_items_passed` ∈ `[1, sum(sections.item_count)]`.
- `overall_pass_rule.min_rounds_passed` ∈ `[1, rounds.length]`, and `required_round_ids` must exist in `rounds[].id`.

---

## 5. Starter Content Packs (Milestone M3)

### 5.1 DSA Problems (`content/packs/dsa-problems.json`)

```json
{
  "id": "dsa.two-sum",
  "platform": "leetcode",
  "slug": "two-sum",
  "url": "https://leetcode.com/problems/two-sum/",
  "title": "Two Sum",
  "subskills": ["ah.frequency_maps"],
  "archetype": "complement_hash_lookup",
  "difficulty_elo": 1150,
  "par_minutes": 15,
  "tags": ["hash_table", "complement_lookup"],
  "testcases_ref": null,
  "verified_at": null,
  "source": "curated-blind75"
}
```

- Target: `>= 4` items per DSA sub-skill (`min 3`) covering `>= 2` distinct `archetype`s each.

### 5.2 SQL Drills (`content/packs/sql-drills.json`)

- Target: `36` drills across the `8` SQL sub-skills.
- Each drill includes `schema_sql`, `seed_sql`, `reference_query`, and `expected_rows` (verified by executing in PGlite during `content:validate`).

### 5.3 Core CS Flashcards (`content/packs/core-cs-cards.json`)

- Target: `>= 8` cards per Core CS sub-skill (`22` sub-skills, including language-specific cards for `lang.*`).

### 5.4 Adaptive Diagnostic MCQ Bank (`content/packs/mcq-diagnostic.json`)

- Target: `>= 54` items (`DSA >= 24`, `SQL >= 12`, `Core CS >= 18`).
- Exactly `4` options, `1` `correct_index` (`0..3`), `rationale`, `subskill_id`, `irt: { a: 1.0, b: number, c: 0.25 }`, `median_response_time_ms`.

### 5.5 Coding Probes (`content/packs/coding-probes.json`)

- Target: `6` probes covering Arrays/Hashing, Sliding Window/Binary Search, Recursion/Graph basics.
- Each probe includes `>= 8` deterministic stdin/stdout test cases (including edge cases), starter templates (`python`, `cpp`, `java`, `go`), and a Python reference solution verified offline during `content:validate`.

### 5.6 Machine Coding Reference Specs (`content/packs/machine-coding.json`)

- `2` specs: `Thread-Safe Rate Limiter` and `Splitwise`.
- Marked `excluded_from_mastery: true`; rendered as reference checklists only.

---

## 6. Prompt-Bridge Importable Content Bundle (§4.13)

- **Hard limits:** `<= 40` items, `<= 10` new nodes, `<= 100 KB` serialized JSON, valid unexpired `prompt_id`.
- **Allowed additions:** `nodes[]`, `edges[]` (must remain acyclic over `global ∪ user`), `items[]` (DSA/SQL/Core CS/MCQ), `plan_hints[]` (`priority_multiplier` ∈ `[0.5, 2.0]`, `expires_at` required).
- **URL allowlist:** `https:` URLs only on configured allowlist hosts.
- **Forbidden fields:** Bundles MUST NOT contain `elo`, `sigma`, `p_mastery`, `verification_state`, `counted_solves`, or RFC 6902 patch ops. All newly imported nodes start `UNVERIFIED` in `user_content_*` tables.
