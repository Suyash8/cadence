# Cadence Cognitive Engine Specification (`ENGINE_SPEC.md`)

**Engine Version:** `1.0.0` (`ENGINE_VERSION` in `src/domain/engine/constants.ts`)  
**Purity & Determinism Contract:** All code under `src/domain/` is 100% pure TypeScript. Wall-clock time enters only via an injected `Clock` (`nowMs(): number`); randomness enters only via an injected `Rng` (`mulberry32`, 32-bit PRNG seeded deterministically via FNV-1a). References to `Date`, `Date.now`, `Math.random`, `crypto.randomUUID`, `process`, `fetch`, React, Next.js, Drizzle, PGlite, or Node built-ins are forbidden and enforced as ESLint errors.

---

## 1. Constants & Versioning

All engine constants live in `src/domain/engine/constants.ts` (`as const`, documented). `ENGINE_VERSION` MUST be bumped on any formula or constant change, and every `telemetry_events` and `engine_decisions` record stores `engine_version`.

---

## 2. Single Mutation Entry Point (§4.1)

- **`applyAttempt(state, event, params, clock): { state, decisions[] }`** is the **only** function permitted to write:
  - `elo`
  - `sigma`
  - `p_mastery`
  - `distinct_archetypes`
  - `counted_solves`, `assisted_solves`, consecutive fail counters
  - `verification_state`
- **Allowed additional writers**, each strictly pure and returning decision records:
  1. `propagateFailure` (adjusts prerequisite `sigma` and enqueues `VERIFY_PROBE` items; never directly lowers `p_mastery`)
  2. `injectProbes` (queue only)
  3. `applyIdleGrowth` (idle `sigma` growth)
  4. `applyDecay` (FSRS retrievability decay & `CONFIRMED -> DECAYING` transitions)
- Nothing else in the codebase may mutate these fields (enforced by property tests).

---

## 3. Skill Graph — 2-Tier DAG (§4.2)

- **Exact topology counts (72 total sub-skills):**
  - **DSA (42)** across **13 patterns**:
    - Arrays & Hashing (`4`): `ah.frequency_maps`, `ah.prefix_sums`, `ah.in_place_ops`, `ah.grouping_encoding`
    - Two Pointers (`3`): `tp.converging`, `tp.fast_slow_partition`, `tp.merge_dedupe`
    - Sliding Window (`3`): `sw.fixed`, `sw.variable_longest`, `sw.variable_shortest_cover`
    - Stack (`3`): `st.matching_simulation`, `st.monotonic`, `st.expression_eval`
    - Binary Search (`3`): `bs.classic_boundaries`, `bs.rotated_modified`, `bs.answer_space`
    - Linked List (`2`): `ll.reversal_pointers`, `ll.cycle_merge`
    - Trees (`4`): `tr.traversals`, `tr.bst`, `tr.path_recursion`, `tr.construction_serialization`
    - Heaps (`3`): `hp.top_k`, `hp.two_heaps`, `hp.k_way_merge`
    - Backtracking (`3`): `bt.subsets_perms`, `bt.combination_constraints`, `bt.grid_search`
    - Graphs (`5`): `gr.traversal_grid`, `gr.topo_sort`, `gr.union_find`, `gr.shortest_path`, `gr.cycle_bipartite`
    - Dynamic Programming (`5`): `dp.one_d`, `dp.grid_2d`, `dp.knapsack`, `dp.string_lcs_edit`, `dp.state_machine_interval`
    - Greedy & Intervals (`2`): `gi.intervals`, `gi.greedy_choice`
    - Tries & Bits (`2`): `tb.trie`, `tb.bit_ops`
  - **SQL (8):** `sql.select_filter`, `sql.joins`, `sql.aggregation_groupby`, `sql.subqueries_cte`, `sql.window_functions`, `sql.set_ops_null`, `sql.dml_constraints`, `sql.indexing_plans`
  - **Core CS (22):**
    - OS (`5`): `os.processes_threads`, `os.scheduling`, `os.memory_virtual`, `os.sync_deadlocks`, `os.io_filesystems`
    - DBMS (`5`): `dbms.relational_normalization`, `dbms.transactions_acid`, `dbms.indexing_storage`, `dbms.concurrency_control`, `dbms.query_execution`
    - CN (`4`): `cn.layers_tcp_ip`, `cn.tcp_mechanics`, `cn.http_tls_dns`, `cn.sockets_io`
    - Concurrency (`4`): `conc.threads_locks`, `conc.atomics_memory_model`, `conc.producer_consumer`, `conc.thread_pools`
    - Language Internals (`4`, instantiated per user target language): `lang.memory_model`, `lang.object_model`, `lang.runtime_gc`, `lang.stdlib_containers`
- **Graph constraints (validated by `scripts/validate-dag.ts`):**
  - Acyclic DAG; at most `3` direct prerequisites per node; maximum path depth `<= 4`.
  - Tier-0 foundation nodes (zero prerequisites): `ah.*` (4), `tp.converging`, `sw.fixed`, `st.matching_simulation`, `bs.classic_boundaries`, `ll.reversal_pointers`, `tr.traversals`, `sql.select_filter`, `os.processes_threads`, `dbms.relational_normalization`, `cn.layers_tcp_ip`, `lang.memory_model` (15 nodes total).
  - Required edges include: `gr.shortest_path <- hp.top_k, gr.traversal_grid`; `dp.knapsack <- dp.one_d`; `os.sync_deadlocks <- os.processes_threads`.
  - Every node carries an `interview_weight` per role track and `>= 1` alias for fuzzy topic matching.
- **Per-sub-skill state:**
  - `elo` ∈ `[800, 2400]` (initial `1200`, or domain `θ_hat` seed after diagnostic)
  - `sigma` ∈ `[60, 300]` (initial `300`)
  - `p_mastery` ∈ `[0, 1]` (BKT belief, initial `0.10`)
  - `distinct_archetypes`: set of archetype IDs observed in **clean counted solves**
  - `counted_solves`: count of clean (hint 0), T1/T2 solves
  - `assisted_solves`: count of hint-assisted or T3/T4 solves
  - `earliest_counted_solve_at`, `last_evidence_at`: epoch ms (`null` if none)
  - `consecutive_easy_fails`: consecutive fails on items with `D <= elo - 100`
  - `verification_state`: `"UNVERIFIED" | "PROVISIONAL" | "CONFIRMED" | "DECAYING"`
  - `skill_retrievability`: mean FSRS `R` over reviewed cards for this sub-skill (default `1.0` before reviews)
- **Source of truth:** `p_mastery` is the belief that the learner holds the skill; `elo` is difficulty-matched ability used for item selection and simulation; `sigma` is uncertainty on `elo`; `verification_state` is derived strictly from counts, spacing, `sigma`, and `p_mastery`.

---

## 4. Evidence Tiers (§4.3)

| Tier | Source                                                                     | Base Weight `w` | Counts toward `counted_solves` (clean)? | Can reach `CONFIRMED`?    |
| ---- | -------------------------------------------------------------------------- | --------------- | --------------------------------------- | ------------------------- |
| `T1` | In-app, sandbox-verified, timed                                            | `1.0`           | Yes                                     | Yes                       |
| `T2` | External platform AC confirmed by sync + in-app timer logged for same slug | `0.8`           | Yes                                     | Yes                       |
| `T3` | Self-reported / manual-mode result; MCQ answers                            | `0.5`           | No                                      | Never (`PROVISIONAL` max) |
| `T4` | Imported history without timer                                             | `0.25`          | No                                      | Never (`PROVISIONAL` max) |

- **Fast-MCQ guess down-weighting:** On an MCQ attempt, if `response_time_ms < 0.20 * item.median_response_time_ms`, effective weight becomes `w_eff = 0.5 * w`.

---

## 5. Outcome Score, Elo, Uncertainty (`σ`), and BKT (§4.4)

### 5.1 Outcome Score `S`

- Clean (`hints_used === 0`) and `elapsed_minutes <= 0.7 * par_minutes`: `S = 1.00`
- Clean (`hints_used === 0`) and `elapsed_minutes <= 1.3 * par_minutes`: `S = 0.85`
- Clean (`hints_used === 0`) and `elapsed_minutes > 1.3 * par_minutes`: `S = 0.70`
- Solved with `hints_used === 1`: `S = 0.55`
- Solved with `hints_used === 2`: `S = 0.35`
- Solved with `hints_used >= 3`: `S = 0.20`
- Failed or abandoned: `S = 0.00`

### 5.2 Elo Update

- Expected score:
  $$E = \frac{1}{1 + 10^{(D - \text{elo}) / 400}}$$
- Volatility factor:
  $$K = \text{clamp}\left(32 \cdot \frac{\sigma}{150},\; 8,\; 48\right)$$
- Elo delta:
  $$\Delta\text{elo} = K \cdot w \cdot (S - E)$$
- Updated `elo`: `clamp(elo + Δelo, 800, 2400)`.
- Reference item difficulty `D`: Easy `1100–1300`, Medium `1400–1800`, Hard `1900–2300`.

### 5.3 Uncertainty (`σ`) Update & Idle Growth

- After evidence with effective weight `w`:
  $$\sigma \leftarrow \max\left(60,\; \sigma \cdot (1 - (1 - f) \cdot w)\right)$$
  where `f = 0.80` if the item's `archetype` is not yet in `distinct_archetypes` for this sub-skill (new archetype), else `f = 0.95`.
- Idle growth (`applyIdleGrowth`): `+2` per full idle day beyond `7` days since `last_evidence_at`, capped at `300`.
- Failure propagation also raises `sigma` (§7).

### 5.4 Bayesian Knowledge Tracing (BKT)

- Constants: `p_init = 0.10`, `p_transit = 0.10 * w`, `p_slip = 0.10`, `p_guess = 0.20` (`0.25` for 4-option MCQ).
- Tempered likelihood exponent `e = w * h`, where:
  - `h = 1.0` for clean solve (`hints_used === 0`) or fail/abandon
  - `h = 0.4` for hint-1 solve (`hints_used === 1`)
  - `h = 0.2` for hint >= 2 solve (`hints_used >= 2`)
- Binary observation is `"correct"` for any solve (`S > 0`), `"incorrect"` for fail or abandon (`S === 0`):
  - On `"correct"`: $\ell_L = (1 - p_{\text{slip}})^e$, $\ell_N = p_{\text{guess}}^e$
  - On `"incorrect"`: $\ell_L = p_{\text{slip}}^e$, $\ell_N = (1 - p_{\text{guess}})^e$
- Posterior & transition:
  $$p' = \frac{p \cdot \ell_L}{p \cdot \ell_L + (1 - p) \cdot \ell_N}, \qquad p'' = p' + (1 - p') \cdot p_{\text{transit}}$$
  Clamped to `[0, 1]`.

---

## 6. Verification State Machine (§4.5) & Invariants (§4.6)

### 6.1 States & Transitions

- `UNVERIFIED`: zero evidence of any tier.
- `PROVISIONAL`: any evidence exists, but `CONFIRMED` criteria are unmet (all T3/T4-only and MCQ-only profiles stay here).
- `CONFIRMED`: requires **all** of:
  1. `counted_solves >= 3` (clean, `hints_used === 0`, tier `T1` or `T2`)
  2. `distinct_archetypes.size >= 2`
  3. Temporal spacing: `(latest_counted_solve_at - earliest_counted_solve_at) >= 48 hours` (`48 * 3600 * 1000` ms)
  4. `sigma <= 190`
  5. `p_mastery >= 0.80`
- `DECAYING`: entered from `CONFIRMED` when `skill_retrievability < 0.85` OR after `2` consecutive fails on items with `D <= elo - 100`. Returns to `CONFIRMED` after a clean timed review solve that brings `skill_retrievability >= 0.90` (and satisfies `CONFIRMED` thresholds).

### 6.2 Arithmetic Sanity Proof

Starting from `σ = 300` with T1 evidence (`w = 1.0`):

- **3 clean solves in 1 archetype** (first is new `f = 0.80`, next two repeats `f = 0.95`):
  $$\sigma_3 = 300 \times 0.80 \times 0.95 \times 0.95 = 216.6 > 190 \quad (\text{cannot confirm})$$
- **2 distinct archetypes + 1 repeat** (first two new `f = 0.80`, third repeat `f = 0.95`):
  $$\sigma_3 = 300 \times 0.80 \times 0.80 \times 0.95 = 182.4 \le 190 \quad (\text{can confirm})$$

### 6.3 Anti-False-Mastery Property Invariants (§4.6)

1. A pass on an advanced node NEVER modifies any prerequisite's `elo`, `p_mastery`, or `verification_state`.
2. No sequence of `T3` or `T4` evidence ever produces `CONFIRMED`.
3. A single solve never produces `CONFIRMED`.
4. `p_mastery` and probabilities stay in `[0, 1]`; `elo` in `[800, 2400]`; `sigma` in `[60, 300]`; the skill DAG stays acyclic.
5. Replaying identical event logs yields byte-identical state.
6. A simulated learner guessing at chance (`p = 0.25` MCQ or random guessing) is never `CONFIRMED` across 10,000 seeded runs.

---

## 7. Asymmetric Propagation, Probe Loop Control & Inventory Detector (§4.7)

- **Fair Failure on `N`** (`D <= elo_N + 150`):
  - Direct prerequisites `P`: `sigma_P <- min(300, sigma_P + 25)`. If `P` is `UNVERIFIED`, `PROVISIONAL`, or `now - last_evidence_at(P) > 14 days`, enqueue `VERIFY_PROBE(P)`. `p_mastery` of `P` is never directly lowered.
  - Second-level prerequisites (prereqs of `P`): `sigma <- min(300, sigma + 12.5)`, no probe enqueued.
- **Pass on `N`:** zero mutation of any prerequisite's `elo`, `p_mastery`, or `verification_state`. If a direct prerequisite `P` is `UNVERIFIED` or `sigma_P > 260`, enqueue a Verification Probe (`1` fast prerequisite item near `elo_P` + `1` unseen variant of `N`), at most once per `(P, N)` pair per `7` days.
- **Lucky-solve guard:** if a sub-skill is `PROVISIONAL` with `elo >= 1700` and `counted_solves < 3`, inject a Verification Probe.
- **Loop control:**
  - Max `2` probes per local day.
  - `3`-day cooldown per sub-skill.
  - Depth-1 cap: failing a probe schedules remedial work and NEVER enqueues further probes.
- **Inventory detector:** for each sub-skill scheduled in the next `7` days, count unseen items per required tier/block. `< 2` unseen raises `LOW_INVENTORY`; `0` unseen raises `MATERIAL_EXHAUSTED`. Unscheduled sub-skills never trigger inventory alerts.

---

## 8. Spaced Repetition — FSRS-4.5 (§4.8)

- Pinned to **FSRS-4.5** with its 17 default weights:
  `w = [0.5701, 1.4436, 4.1386, 10.9355, 5.1443, 1.2006, 0.8627, 0.0362, 1.629, 0.1342, 1.0166, 2.1174, 0.0839, 0.3204, 1.4676, 0.219, 2.8237]`
- **Retrievability:**
  $$R(t, S) = \left(1 + \frac{19}{81} \cdot \frac{t}{S}\right)^{-0.5}$$
  with elapsed time `t` in days (`t >= 0`) and stability `S > 0`.
- **Target retention interval:**
  $$I(S, r) = \frac{S}{19 / 81} \cdot \left(r^{-2} - 1\right)$$
- **Golden-vector verification:** `ts-fsrs` (`devDependency` only in M1) generates a committed JSON fixture of FSRS-4.5 reference outputs once; CI verifies exact numerical match offline against the in-house implementation.
- **Attempt -> FSRS Rating:**
  - Clean (`hints_used === 0`) and `elapsed <= 0.7 * par`: `Easy (4)`
  - Clean (`hints_used === 0`) and `elapsed <= 1.3 * par`: `Good (3)`
  - Clean slower (`> 1.3 * par`) OR `hints_used === 1`: `Hard (2)`
  - `hints_used >= 2`, failed, or abandoned: `Again (1)`
- Cards exist per DSA problem, SQL drill, and Core CS card. `skill_retrievability` is the mean `R` across that sub-skill's reviewed cards. Recall block ranks due items (`R < 0.85`) descending by `interview_weight * (1 - R)`.

---

## 9. Adaptive Diagnostic — 3PL IRT (§4.9)

- 3-Parameter Logistic model with fixed discrimination `a = 3.0` (refined from initial `1.0` per §4.14 synthetic-learner gate; see `DECISIONS.md`) and guessing `c = 0.25` for MCQ (`c = 0` for coding):
  $$P(\theta) = c + \frac{1 - c}{1 + e^{-a(\theta - b)}}$$
- **Ability estimation:** Expected A Posteriori (EAP) on a uniform 61-point grid over `[-3.0, +3.0]` (step `0.1`) with standard normal `N(0, 1)` prior. Posterior standard deviation gives `SE(θ)`.
- **Item selection:** Maximize Fisher information at current `θ_hat`:
  $$I(\theta) = \frac{a^2 (P(\theta) - c)^2 (1 - P(\theta))}{(1 - c)^2 P(\theta)}$$
  among unseen items in the domain; ties broken deterministically by lexicographical `item.id`.
- **Stopping rule:** stop per domain when `SE < 0.40` OR domain item cap reached (`DSA <= 8`, `SQL <= 3`, `Core CS <= 5`, total `<= 16`; per-item cap `90 s`).
- **Elo mapping:** `elo = 1500 + 200 * θ`, `D = 1500 + 200 * b`.
- **State coupling:** each answered diagnostic item replays through `applyAttempt` with `T3` weight so skill state has a single code path. Domain `θ_hat` seeds `elo` for untested sub-skills in that domain with `sigma = 300` and `UNVERIFIED`.
- **`LEVEL_BELOW_FLOOR` trigger:** fires when DSA `θ_hat < -1.0` with `SE < 0.5`, OR `>= 2` of `3` coding probes fail at difficulty `<= 1250`.

---

## 10. Cognitive Profiler (§4.10)

All axes display `"insufficient data"` below minimum `n` and apply empirical-Bayes shrinkage toward a neutral prior of `25`:
$$\text{axis} = \frac{n \cdot \text{raw} + 5 \cdot 25}{n + 5}$$

1. **Pattern Blindness:** share (0–100) of failures tagged `wrong_pattern`.
2. **Implementation Friction:** share (0–100) of failures tagged `implementation_bug`, `off_by_one`, `pointer_null`, or `edge_case_overflow` among attempts where the pattern was identified correctly.
3. **Constraint / Complexity Blindness:** share (0–100) tagged `tle_complexity` or `edge_case_overflow`.
4. **Pressure Collapse:**
   $$100 \cdot \text{clamp}\left(\frac{\text{untimed\_clean\_rate} - \text{timed\_clean\_rate}}{\max(\text{untimed\_clean\_rate},\; 0.2)},\; 0,\; 1\right)$$
   shown only with `n >= 8` per arm.
5. **Calibration Drift:** `min(100, 400 * Brier)` mapping pre-attempt confidence `1..5 -> 0.1, 0.3, 0.5, 0.7, 0.9`.

- **Circadian profile:** six 4-hour bins (`[0-4), [4-8), ..., [20-24)`) in the user's IANA timezone; show a bin only if `n >= 8`.
- **Fatigue inflection:** least-squares piecewise change-point regression on clean solve rate vs. session elapsed minutes; shown only with `>= 30` attempts across `>= 3` sessions.
- **Trap matrix:** 2D counts of `subskill_id × failure_tag`.
- **What Works:** compares clean-solve rates across tactic arms using Wilson 80% score intervals; shown only when `n >= 10` per arm and the intervals do not overlap; always labeled `"observational, not causal"`.

---

## 11. Scheduler & Plan Mutator (§4.11)

- **Day boundary:** user's IANA timezone and `rollover_hour` (default `04:00` local time).
- **Par minutes:** `item.par_minutes` if specified, else Easy `15`, Medium `30`, Hard `45`.
- **Priority value:**
  $$\text{value} = w_{\text{interview}} \cdot (1 - p_{\text{mastery}}) \cdot \left(1 + 0.5 \cdot \frac{\sigma}{300}\right) \cdot \text{PrereqReadiness} \cdot \text{TrapMatch}$$
  - `PrereqReadiness = min_{P ∈ prereqs} clamp(p_mastery(P) / 0.60, 0.25, 1.0)` (`1.0` if no prerequisites).
  - `TrapMatch = min(1.25, 1 + 0.10 * |item.tags ∩ user_top3_trap_tags|)`.
- **Block allocation & packing:**
  - Default daily minute budget split: `25%` Recall / `45%` Core / `15%` Verify-Remedial / `15%` Timed-Stretch.
  - Mandatory carry-overs placed first.
  - Within each block, pack items greedily by `value / expected_minutes` density into the block's minute budget while respecting per-day difficulty caps so long Hard items are not starved. Unplaced items carry forward and are never silently dropped.
- **Slip & throttling:**
  - A day is a **slip** if `completed_minutes < 0.60 * planned_minutes` OR any mandatory block was skipped.
  - After `2` consecutive slips, throttle daily minute budget by `20%` (cumulative throttle cap `40%`); restore `+10%` per fully completed day (up to 100%).
  - Hard prerequisites from slipped days carry to tomorrow's top slot.
- **Fast-track:** `3` consecutive `solved_clean` (`hints_used === 0`, `elapsed <= 0.70 * par`) in a single session triggers pull-forward (`<= 2` items), difficulty escalation from the reserve bank, or an optional stretch slot.
- **Gap recovery:** `>= 2` full idle days triggers FSRS decay recompute and a **Recovery Day** at `50%` load (warm-up with an easy previously `CONFIRMED` item plus highest-decay recall items).
- **Idempotency:** `CloseDay` and `PullForward` are idempotent per `(user_id, local_date)`.
- **Phases:** Days `1..N` (default `15`, configurable `7–30`) form the Launch Sprint; Day `N+1` onward is Maintenance with a separate hours budget, driven by the exact same engine.
- **Auditability:** every mutation appends an `engine_decisions` record `{ timestamp, trigger_event_id, rule_name, inputs_json, action_taken, explanation, engine_version }`.

---

## 12. Monte Carlo Hiring-Loop Simulator (§4.12)

- Loop profiles are data-driven JSON presets in `content/loop-profiles/*.json` (rounds, sections, item counts, difficulty ranges, pass rules; no salary bands).
- Runs: `1,000` simulations using `mulberry32` seeded by FNV-1a hash of `state_version + ":" + profile_id`.
- Per run, sample each sub-skill's latent ability once from `N(elo, σ)` (Box-Muller via `Rng`) so uncertainty correlates across items testing the same sub-skill within a run.
- Item pass probability:
  $$P_{\text{pass}} = \frac{1}{1 + 10^{(D - \text{sampled\_elo}) / 400}} \cdot R_{\text{skill}}^{0.5} \cdot \left(1 - 0.3 \cdot \frac{\text{PressureCollapse}}{100}\right)$$
- Output: per-round and overall pass probability with Wilson 95% confidence interval plus an explicit assumptions panel.
- **Sensitivity ranking:** raise each sub-skill's `elo` by `+100` using Common Random Numbers (CRN) and rank the top `3` sub-skills by `Δpass / estimated_hours` (`ELO_GAIN_PER_HOUR = 10`, configurable).

---

## 13. Prompt-Bridge & Content Bundle Importer (§4.13)

- **Deterministic Triggers:**
  1. `LOW_INVENTORY` / `MATERIAL_EXHAUSTED` (§7)
  2. `LEVEL_BELOW_FLOOR` (§9)
  3. `ANOMALOUS_PROFILE`: standardized residual `|z| > 2.5` over `>= 5` attempts, OR an advanced node's `elo` exceeds a prerequisite's `elo` by `> 400` when both have evidence
  4. `UNCOVERED_TOPIC`: user's topic query fails alias/fuzzy match across all 72 DAG nodes and loaded packs
  - Rate rule: at most `1` open request per `(trigger, scope)` with a `7`-day cooldown after dismissal.
- **Pure Prompt Compiler:**
  - Emits a copyable prompt with anonymized learner profile (`elo`, `sigma`, `verification_state`, trap signatures, fatigue summary, pace — **zero** `user_id`, username, email, or free-text notes), trigger context, a one-time `prompt_id` nonce, and the response JSON Schema generated via `zod-to-json-schema`.
  - Profile section capped at `~6,000` tokens (`chars / 4` heuristic) by summarizing low-signal sub-skills.
- **Importer (`ImportContentBundleUseCase`):**
  - Strictly structured bundle (NEVER RFC 6902 JSON Patch). May add items, nodes, edges, cards, and bounded `plan_hints` (`priority_multiplier` in `[0.5, 2.0]` with expiry).
  - **NEVER** sets `elo`, `sigma`, `p_mastery`, or `verification_state`; new nodes always start `UNVERIFIED`.
  - Validation: Zod schema with field-level errors, matching open unexpired `prompt_id`, unique IDs, edges referencing existing nodes, `global ∪ user` DAG acyclicity, `https:` URLs on configurable allowlist, size caps (`<= 40` items, `<= 10` nodes, `<= 100 KB`), plain-text sanitization (never raw HTML/Markdown). Commits to `user_content_*` tables only after Dry-Run Diff Preview confirmation.

---

## 14. Synthetic-Learner Quality Gate (§4.14)

Seeded simulation suite validating:

1. Diagnostic recovers domain `θ` within `±0.5` for `>= 90%` of learners.
2. Strong learners reach `CONFIRMED` within bounded attempts.
3. Guessers and "one lucky hard solve" learners never reach `CONFIRMED`.
4. Forgetting learners transition to `DECAYING`.
5. Scheduler never exceeds configured minute budgets.
6. Event replay reproduces live state identically.
