# Skill-map ranker: broad eval, old vs new prompt (7 December 2026)

Branch `fix/rank-no-fit` (working tree, uncommitted) against `main` at `9dd8351` (the "old" tree, `git archive HEAD`).
Node v22.22.3. Route: `~/.silicus/worker.env` (OpenRouter preset, DeepSeek, ZDR on). Follows
[`2026-12-07-rank-subject-gate.md`](2026-12-07-rank-subject-gate.md).

## Method

- **Cases:** `eval/rank-map/cases.json`. 48 lessons: 31 covered by the map, 9 not covered (new languages, sport,
  chess, knitting, sign language), and 8 traps whose title shares words with another subject (Python, Mercury, Roman
  numerals, a volcano cake). The labels were written from the Marble snapshot **before any model call**:
  sha256 `5525a4a8ca19fac01d30d3327c44b8e6ea44b7eff8fd6f0e9b763ae0884b44df` at 21:41 MST. Each case has the
  subjects a correct answer may name (`none` = not on the map) and the domains its top suggestion should fall in.
- **Runs:** `eval/rank-map/run.mjs`, 3 reps × 48 cases × 2 prompts = 288 calls, concurrency 4. Raw replies:
  `eval/rank-map/results/2026-12-07-{old,new}.jsonl`.
- **Scoring:** `eval/rank-map/score.mjs`, written before the results were read. It scores what the teacher sees (the
  host-judged suggestions). *Correct*: a not-covered lesson shows nothing; a covered or trap lesson shows topics, the
  top one in an accepted subject and domain, and none from another subject. Output:
  `eval/rank-map/results/2026-12-07-scorecard.md` and `-summary.json`.

## Results

| | old prompt | new prompt (subject gate) |
|---|---|---|
| Correct, all 144 calls | 67 (47%) | **131 (91%)** |
| Covered lessons (93) | 56 (60%) | 87 (94%) |
| Trap lessons (24) | 11 (46%) | 22 (92%) |
| Not covered (27): says "not on the map" | 0 (0%) | **22 (81%)** |
| Calls showing an off-subject topic | 68 (47%) | **6 (4%)** |
| Over-refused (covered lesson, empty map) | 3 | 2 |
| Worker errors | 1 | 1 (`WORKER_BAD_OUTPUT`, chess) |
| Cases correct on all 3 reps | 14/48 | 39/48 |
| Subject named correctly (new only) | – | 135/143 |
| Latency p50 / p90 / max (ms) | 2692 / 3867 / 22215 | 2689 / 4349 / 6456 |
| Tokens per call, in / out | 21,548 / 338 | 21,713 / 249 |

Lexical search (no model, top 5 hits for the title within an accepted subject): old 130/189 (69%), new 132/189 (70%).
The stop-word patch fixes the filler cases, but those are a small share. It does not move search quality overall.

## The 13 calls the new prompt got wrong (labels not changed after the run)

- **German numbers 1 to 10 → Mathematics, 3/3.** The model names a real subject, so the code-side gate passes it. This
  is the remaining form of the Egypt failure.
- Introduction to Spanish → Français (1/3). Spanish weather words → Science (1/3). The water cycle → Geography (1/3).
- Over-refused: Managing anger (1/3), Starting a lemonade stand (1/3).
- Why is the grass green? (3/3) and Roman numerals (1/3): the subject and topics are right, but the top topic ("Seasonal
  changes"; "Roman-numeral clock faces", Measurement) falls outside the pre-registered domain. These are arguably label
  strictness. They are still counted as wrong.
- One malformed reply (chess).

## Limits

- One model, one route, 3 reps. The 48 cases were written by the same agent that wrote the prompt. The prompt was not
  tuned on these cases after the run, but there is no held-out set. A fix for the German-numbers case should be
  measured on new cases.
- "Correct" is a structural check (subject, domain, no off-subject topic). It does not judge whether the topics are the
  best ones for the lesson.
- These are not classroom results.

## Landing page

`frontend/src/landing/Landing.tsx` gains "Measured so far", with four figures: 91%, 4% and 81% from this record, and
0 student-helper misses (65 measured of 68, 3 lost to network errors) from
`eval/student-helper/scorecard-paid-2026-11-18-n5.md`. `Landing.test.tsx` re-reads both records and fails on any drift.
The October no-numbers rule (`docs/design/landing.md`) is amended for that section only, by the owner's instruction.
The stale "44 student questions" line under "Under the hood" is replaced. Rendered at 1440 px and at 390 px in Chrome
(390: `scrollWidth` 390, no overflow).

Suites after the change: host 490/490, api 119/119, confirm-gate 52/52, frontend 652/652, build OK.
