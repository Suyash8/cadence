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
