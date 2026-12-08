# Skill-map ranker: subject gate and title filler (7 December 2026)

Branch `fix/rank-no-fit` off `main` at `9dd8351`. Not committed, not pushed, not deployed. Node v22.22.3.
Trigger: Sarah Chardonnens' committee test, where a "discovering French basics" lesson came out about ancient Egypt.

## Cause

- Marble has no subject for learning a new language. "Français" has four topics written for native speakers; the
  map holds 28 Ancient Egypt topics.
- The ranking prompt (`buildRankPrompt`) said "pick the topics that best fit". It had no way to answer "nothing
  fits", so it reached across subjects. At ages 5 to 7 the old prompt sent the French lesson to Tsunamis and
  Volcanoes in one run and to Naming Basic Emotions in another (table below). Egypt is the same failure.
- Lexical search scored filler: "basics" matched "Naming Basic Emotions" and "Basic Body Needs". The missing-word
  hint named "discovering" as the word missing from the map.

## Change

| File | Change |
|---|---|
| `host/worker.mjs` | The ranking prompt has two steps. Step 1: name the lesson's subject from "Subjects on the map", or `"none"`. Step 2: topics in that subject, always the closest ones. |
| `host/marble/rank-map.mjs` | `declaredSubject()`. `validateRanking` returns nothing for `"none"` and drops suggestions outside a named subject. A missing or unknown subject means no gate (the old behaviour; the scripted fixtures send none). |
| `host/handler.mjs` | Reason `NO_FIT` when the subject is `"none"` or the list is explicitly empty. Otherwise `NO_VALID_SUGGESTIONS` as before. |
| `frontend/src/studio/MapStep.tsx` | `NO_FIT` lede: "The skill map has no topic for this lesson. That is fine: skip the map, or search it." |
| `host/marble/marble-graph.mjs` | Stop words for title filler: basic(s), intro, introduction(s), introductory, introducing, discover(ing), fundamental(s), beginner(s), overview. "unit" and "class" are left out because they are real topic words. |
| `host/test/m1-skill-map.test.mjs` | 4 tests: prompt shape, the subject gate, the handler reasons, and search/hint filler. The first versions failed on the old code (3 of 3 red), and the gate test was added after. |
| `eval/rank-map/probe.mjs` | A paid live probe (old/new A/B harness). |

## Deterministic suites (this branch, un-piped exit 0)

host 490/490 · api 119/119 · confirm-gate 52/52 · frontend vitest 648/648, build OK. The studio and browser-mode
smoke scripts were not run.

## Live probe (paid, `~/.silicus/worker.env` route: OpenRouter DeepSeek preset, ZDR on)

The model sees topic names only. Each row is one call. The old prompt was run from a `git archive` of `HEAD`.

| Prompt | Lesson | Ages | Subject named | Top 3 kept |
|---|---|---|---|---|
| old | Discovering French basics | 5–7 | – | Tsunamis; What Is an Earthquake; What Is a Volcano |
| old | Discovering French basics | 5–7 | – | Triggers and Causes of Feelings; Naming Basic Emotions; Expressing Feelings with Words |
| old | Discovering French basics | 6–8 | – | Écrire de mémoire les mots français familiers; Mémoriser et réemployer le vocabulaire; Articuler les consonnes |
| old | Discovering French basics | 10–12 | – | Mémoriser…; Écrire de mémoire…; Articuler les consonnes |
| old | Discovering French basics | 10–12 | – | French-speaking communities in Ontario; …in Quebec; …in Canada |
| old | Introduction to Spanish: greetings | 7–9 | – | Listening and responding; Describing Aloud; Blending Sounds to Read Words |
| old | Why is the grass green? | 4–10 | – | Comparing groups: more or fewer; Animal Body Groups; Sunlight warms things up |
| old | Why is the grass green? (×3 more) | 4–10 | – | Sunlight warms things up; plant topics |
| new | Discovering French basics (×2) | 5–7 | Français | Mémoriser…; Articuler les consonnes; Distinguer les voyelles nasales |
| new | Discovering French basics | 10–12 | Français | same four Français topics |
| new | Introduction to Spanish: greetings (×2) | 7–9 | none | (NO_FIT) |
| new | Why is the grass green? (×3) | 4–10 | Science | Seasonal changes; Parts of a Plant; What Plants Need to Grow |
| new | Pyramids of ancient Egypt | 7–9 | History | Pyramids and the Great Sphinx; Building the Pyramids; Egypt, the Nile, and the Desert |
| new | Fractions basics (×2) | 7–9 | Mathematics | Halves & Quarters of Shapes; What Is a Half?; … |
| new | Solving linear equations | 11–14 | Mathematics | Solving Linear Equations; Two-Step Equations; Writing Algebraic Equations |
| new | Smart versus not-smart devices | 5–8 | Computing | Smart Versus Not-Smart Devices; AI in Daily Life; Real-World Robots |
| new | AI in daily life | 5–12 | Computing | AI in Daily Life; Smart Versus Not-Smart Devices; Voice Assistants… |

Final prompt: 14 of 14 calls named the right subject and kept only on-subject topics. Two intermediate prompt
wordings (a prose "fit or empty" rule) were tried and rejected. They fixed French but returned an empty map for
"Why is the grass green?" in 3 of 7 calls.

## Limits

- 14 calls, one model, hand-judged. This is not a reliability estimate.
- The gate hard-drops cross-subject topics. A lesson that truly spans two subjects now gets topics from its main
  subject only.
- "Français" topics are for native speakers. For a beginner French class they are a loose fit, labelled by subject.
  The teacher still decides whether to anchor (nothing is pre-anchored).
- The Egypt run itself was not reproduced: Sarah's exact title and ages are unknown.
