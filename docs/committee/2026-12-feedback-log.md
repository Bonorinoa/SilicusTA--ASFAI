# Committee feedback log (from 7 December 2026)

One row per observation, written as reported. Do not fix anything from here until the row has a reproduction.
Status: `new` → `reproduced` / `not reproduced` → `fixed in <sha>` / `parked (why)`.

| # | Date | From | What they did (title, ages, materials, step) | What they saw | What they expected | Status |
|---|---|---|---|---|---|---|
| 1 | 2026-12 (email) | Sarah Chardonnens | New course, "discovering French basics", no materials | A lesson about ancient Egypt | French basics | **fixed in `b0d7593`** for the skill-map step (subject gate). Her exact ages and whether she clicked "Anchor here" are unknown: ask. |
| 2 | 2026-12 (email) | Sarah Chardonnens | Algebra lesson | Good exercises and plan | – | no action |
| 3 | 2026-12 (email) | Sarah Chardonnens | Transactional analysis, university level, web sources | Good | – | no action. Note: the map covers ages 3–15, so an adult course skips it. |
| 4 | 2026-12 (email) | Sarah Chardonnens | Questions: does the teacher enter everything? write objectives? can the system suggest them? textbooks? | – | – | answered by Augusto's reply. Design follow-up: co-design the intake with her (NEXT.md, 7 Dec box). |

## Triage rules

- **Skill-map wrong subject or drift:** add the lesson to `eval/rank-map/cases-heldout.json` (same shape as
  `cases.json`), labelled **before** running anything. Never add it to `cases.json`: the landing figures are measured
  on that set. Run with `node eval/rank-map/run.mjs --cases eval/rank-map/cases-heldout.json …` and score with the
  same `--cases`.
- **Plan or objective quality:** compare against the rubric work (P1/R1/R2 records) before you change a prompt.
- **Student helper:** add the question to `eval/student-helper/questions.json` only through a new labelled
  category, and run the paid eval.
- **Copy or UI:** screenshot it. The owner decides copy.
