# Content Gaps & Verification Status

This document records every pack count vs. §7 targets and explains why external problem links ship unverified (`verified_at: null`).

## 1. Pack Counts vs. §7 Targets

| Pack                                                 | Target (§7)                                                                                       | Shipped                                                                                                     | Status                                                                     |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| DSA Problems (`content/packs/dsa-problems.json`)     | >= 4 items/sub-skill (min 3), >= 2 archetypes each across 42 sub-skills                           | 162 items total; 37 sub-skills at >= 4 items, 5 sub-skills at 3 items; >= 2 archetypes on all 42 sub-skills | Meets minimum (3) and archetype requirement; 5 sub-skills short of ideal 4 |
| SQL Drills (`content/packs/sql-drills.json`)         | 36 drills verified against PGlite                                                                 | 36 drills across all 8 SQL sub-skills (all 36 verified in PGlite)                                           | Target met                                                                 |
| Core CS Cards (`content/packs/core-cs-cards.json`)   | >= 8 cards/sub-skill across 22 sub-skills (`>= 176`), language-instantiated for 4 `lang.*` skills | 176 cards (8 per sub-skill; 2 per language `python`/`cpp`/`java`/`go` on all 4 `lang.*` nodes)              | Target met                                                                 |
| MCQ Diagnostic (`content/packs/mcq-diagnostic.json`) | >= 54 items (DSA 24, SQL 12, Core CS 18)                                                          | 60 items (DSA 26, SQL 14, Core CS 20), 4 options, 1 correct key, IRT `a`/`b`/`c`                            | Target exceeded                                                            |
| Coding Probes (`content/packs/coding-probes.json`)   | 6 probes with >= 8 test cases each + Python reference executed offline                            | 6 probes (2 per diagnostic track), 8 test cases each (48 total), Python 3 reference verified                | Target met                                                                 |
| Machine Coding (`content/packs/machine-coding.json`) | 2 reference specs (Rate Limiter, Splitwise), excluded from mastery                                | 2 specs (`mc.rate-limiter`, `mc.splitwise`), `excluded_from_mastery: true`                                  | Target met                                                                 |

## 2. DSA Sub-Skills Below Ideal 4-Item Target

Per the URL Honesty rule (§7), unverified or uncertain LeetCode slugs were omitted rather than guessed. These 5 DSA sub-skills meet the minimum (`>= 3` items and `>= 2` archetypes) and remain 1 item shy of 4:

| Sub-Skill ID                    | Count | Gap vs. 4 |
| ------------------------------- | ----- | --------- |
| `sw.variable_shortest_cover`    | 3     | 1         |
| `tr.construction_serialization` | 3     | 1         |
| `hp.two_heaps`                  | 3     | 1         |
| `bt.grid_search`                | 3     | 1         |
| `gr.cycle_bipartite`            | 3     | 1         |

## 3. External URL Verification (`verified_at: null`)

- All external problem URLs in `content/packs/dsa-problems.json` ship with `"verified_at": null` in accordance with §7 (no unverified claims of live HTTP verification during offline authoring).
- The UI renders an explicit unverified badge for any item where `verified_at === null`.
- Live verification against LeetCode's `question(titleSlug:)` GraphQL query can be run by an operator with network access via:

```bash
npm run content:verify-live
```
