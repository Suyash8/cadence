# PROMPT.md entries — content rebuild series (0100+)

Entries for the design-series `PROMPT.md` convention. Kept inside `content/` so this file
cannot collide with the UI lane; lift the text into `PROMPT.md` at assembly.

## 0100 — content(lessons): give all 120 DAG skills their own micro-lesson

The pack shipped 36 lessons for 120 skills, and `getMicroLessonForSkill` fell back to a
prefix-family lesson and then to a domain fallback, so 84 skills opened a lesson written for
a different skill. Adds 84 lessons, one per uncovered DAG node (18 dsa, 11 sql, 55 core_cs and
staff), each with the invariant, a worked trace, the failure mode that actually bites, and a
four-option check probe with an explanation.

Behaviour change: once every skill has its own lesson the prefix-family and domain fallbacks
in `src/lib/content/microLessonsSeed.ts` stop firing. No code changed; the fallback simply
never reaches step 3 or 4 any more.

## 0102 — content(core-cs): lift every thin Core CS skill to at least six cards

198 cards covered 44 skills, but 22 of them had exactly one card, so half the Core CS surface
was a single question. Adds 110 cards: the 19 `staff.*` design skills and the three `found.*`
skills go from one card to six each. Each card asks a real question with a real answer, key
points and tags, at a difficulty that reflects the interview.

## 0101 — content(sql): 60 PGlite-verified drills, four per SQL skill

43 drills left seven skills with a single drill, including all four `staff.postgres_*`
skills, so the operational half of the SQL surface was one question deep. Adds 17 drills to
reach 60, every one executed in PGlite against its own schema and seed, with expected rows
generated from the reference query rather than typed by hand.

New coverage: MVCC snapshot visibility and dead-tuple accounting, estimate-versus-actual plan
errors and correlated selectivity, join-algorithm choice, partition pruning and why a
non-key filter cannot prune, the unique-constraint rule on partitioned tables, WAL lag,
synchronous-commit quorum survival, logical replication eligibility, and NULL-safe filtering
plus a left-join count, a HAVING threshold, a running balance and an aggregate subquery.

Known integration-time edit, not in this patch: `src/lib/copy/dictionary.ts` `hero.kicker`
still says "43 SQL drills", and `tests/unit/copy-counts.test.ts` compares it with the live
count. That string must become 60 in the assembled tree; the pack and the content test here
are already consistent.

## 0103 / 0104 / 0105 — content(dsa): cadence-original problems for thin skills

78 problems covered 61 DSA skills, 30 of which held exactly one. Each batch adds problems for
skills at the floor: full statement with constraints and the edge cases the hidden tests
exercise, four-language starter code, eight cases (three public, five hidden), and every case
executed against a reference implementation before it landed. Cases whose expected values
were typed from memory rather than run were wrong three times in the first two batches, which
is why the reference run stays mandatory.

Covered so far: tr.traversals, gr.topo_sort, hp.two_heaps, tb.bit_ops, gr.union_find,
gr.shortest_path, dp.knapsack, gi.intervals, sw.fixed, ll.reversal_pointers, tb.trie.

## 0106 — content(mcq): every skill reaches two diagnostic items

The bank held 60 items across 120 skills, so 66 skills could not be diagnosed at all and the
rest had one item each. Adds 180 items to reach 240: at least two per skill, each with four
distinct options, one key and a rationale that explains why the other three are wrong. The
second item on a skill tests a different facet from the first, so two correct answers mean
something the adaptive model can use.

## 0107 — content(dsa): four problems on every tier-0 and tier-1 skill

The skills a learner meets in the first fortnight held three problems each. Adds 21 more so
each of the twenty early skills holds four, with the same bar as the rest of the pack: full
statement, constraints, edge cases the hidden tests exercise, four-language starter code and
eight cases executed against a reference.
