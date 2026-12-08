Round-1 blockers are resolved. The independent replay used the `9dd8351` tree for old replies and `c34a063` for new replies, matching the scoring contract in [score.mjs:28-55](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/eval/rank-map/score.mjs:28).

```text
node v22.22.3
old: correct=51/144 off-subject-shown=86/144 not-covered-correct=0/27
new: correct=131/144 off-subject-shown=6/144 not-covered-correct=22/27
EXIT_CODE=0
```

The former `m-time` failure now rendered fourteen Mathematics topics and no History topic (`EXIT_CODE=0`). The fix filters chain neighbours and off-chain notes by subject in [rank-map.mjs:82](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/host/marble/rank-map.mjs:82), [rank-map.mjs:121](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/host/marble/rank-map.mjs:121), and [rank-map.mjs:146](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/host/marble/rank-map.mjs:146).

1. PASS — required suites

All commands ran from the repository root, with no `--test-force-exit`, under Node `v22.22.3`.

```text
(cd host && node --test)
EXIT_CODE=0 — tests 491, pass 491, fail 0

(cd api && node --test)
EXIT_CODE=0 — tests 119, pass 119, fail 0

(cd confirm-gate && node --test)
EXIT_CODE=0 — tests 52, pass 52, fail 0

(cd frontend && npx vitest run && npm run build)
EXIT_CODE=0 — 73 files, 652 tests passed; Vite build completed
```

2. PASS — gate behaviour and tests

The tests exercise:

- `"none"` → empty map and `NO_FIT`: [m1-skill-map.test.mjs:206](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/host/test/m1-skill-map.test.mjs:206).
- Named subject drops Egypt: [m1-skill-map.test.mjs:192](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/host/test/m1-skill-map.test.mjs:192).
- Absent/unknown subject leaves the old ungated behaviour: [m1-skill-map.test.mjs:198](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/host/test/m1-skill-map.test.mjs:198).
- Filler words are removed while real terms such as “unit” remain: [m1-skill-map.test.mjs:228](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/host/test/m1-skill-map.test.mjs:228).
- Rendered topics and named off-chain notes remain in the declared subject: [m1-skill-map.test.mjs:245](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/host/test/m1-skill-map.test.mjs:245).

A deliberately unknown subject still permits Egypt-style drift:

```text
none: reason=NO_FIT suggestions=(none) drawn-subjects=(none)
Français: reason=null suggestions=mt_Winq7Tu99m drawn-subjects=Français
French as a foreign language: reason=null suggestions=mt_Winq7Tu99m,mt_IR8kIjZn_V drawn-subjects=Français,History
EXIT_CODE=0
```

That is disclosed, not hidden: [rank-subject-gate.md:21](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/docs/verification/2026-12-07-rank-subject-gate.md:21) and [rank-map.mjs:37-45](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/host/marble/rank-map.mjs:37). The remaining wrong-but-valid subject classification is also disclosed in [rank-broad-eval.md:40-48](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/docs/verification/2026-12-07-rank-broad-eval.md:40). The single-subject loss for interdisciplinary lessons is disclosed at [rank-subject-gate.md:61-67](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/docs/verification/2026-12-07-rank-subject-gate.md:61). I found no additional undisclosed silent-drop or drift path.

3. PASS — independent metrics and student-helper record

The independent figures exactly match [2026-12-07-summary.json:2](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/eval/rank-map/results/2026-12-07-summary.json:2), [2026-12-07-summary.json:91](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/eval/rank-map/results/2026-12-07-summary.json:91), and the numerical values in [Landing.tsx:44](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/frontend/src/landing/Landing.tsx:44): old `51/144`, `86/144`, `0/27`; new `131/144`, `6/144`, `22/27`.

The helper card’s scoped figures match the record: `65 of 68`, three network losses, zero measured-outcome misses, and zero invalid citations—[scorecard-paid-2026-11-18-n5.md:3-5](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/eval/student-helper/scorecard-paid-2026-11-18-n5.md:3), [scorecard-paid-2026-11-18-n5.md:34-35](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/eval/student-helper/scorecard-paid-2026-11-18-n5.md:34), and [scorecard-paid-2026-11-18-n5.md:62-64](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/eval/student-helper/scorecard-paid-2026-11-18-n5.md:62). The source scorecard’s overall verdict remains `FAIL`, but the landing explicitly limits the claim to 65 measured replies and discloses the three errors at [Landing.tsx:67-71](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/frontend/src/landing/Landing.tsx:67).

4. FAIL — landing copy overstates two metrics

Blocker B1: the `91%` sentence says all 131 successful runs “put a topic from the right area first” [Landing.tsx:46-49](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/frontend/src/landing/Landing.tsx:46). But “correct” includes not-covered cases precisely when the rendered map is empty [score.mjs:39-55](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/eval/rank-map/score.mjs:39); 22 of the 131 successes are such empty-map cases [2026-12-07-summary.json:116-122](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/eval/rank-map/results/2026-12-07-summary.json:116). Those runs did not put any topic first.

Blocker B2: the card is titled “Off-subject suggestions” but its `60%` before figure is the broader rendered/drawn metric [Landing.tsx:52-57](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/frontend/src/landing/Landing.tsx:52). The scorer explicitly separates drawn topics from model suggestions [score.mjs:10-11](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/eval/rank-map/score.mjs:10): old drawn was `86/144 = 60%`, while old suggested was `68/144 = 47%` [2026-12-07-summary.json:3-9](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/eval/rank-map/results/2026-12-07-summary.json:3). The landing test compares this card to `offShown`, so it preserves rather than detects the label mismatch [Landing.test.tsx:173-182](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/frontend/src/landing/Landing.test.tsx:173).

The October percentage restriction itself is narrowed only around the measured section: [Landing.test.tsx:107-119](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/frontend/src/landing/Landing.test.tsx:107) and [landing.md:67-71](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/docs/design/landing.md:67).

5. PASS — project locks

`git diff --name-only 9dd8351 HEAD` exited 0 and shows no changes to `confirm-gate/`, `host/course.mjs`, `host/store.mjs`, or `host/student.mjs`. The handler change is confined to the read-only ranking response [handler.mjs:180-206](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/host/handler.mjs:180). Selection remains distinct from anchoring, and anchoring still requires the teacher action in [MapStep.tsx:68-72](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/frontend/src/studio/MapStep.tsx:68) and [MapStep.tsx:100-104](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/frontend/src/studio/MapStep.tsx:100). Nothing in the diff stores material text or changes grading/refusal behaviour.

6. PASS — prompt trust boundary

Every instruction, output rule, and subject-gating rule appears before the `---` delimiter at [worker.mjs:951-960](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/host/worker.mjs:951). The teacher’s title, goal, ages, subject names and topic names follow it at [worker.mjs:961-966](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/host/worker.mjs:961). The boundary is asserted in [m1-skill-map.test.mjs:181-190](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/host/test/m1-skill-map.test.mjs:181).

No paid model calls were made, and no worker environment file was read. The only pre-existing worktree changes remain the two deleted `docs/cards/2026-11-14` files.

VERDICT: BLOCK (B1: the 91% sentence falsely says empty-map successes put a topic first; B2: the 60% drawn-topic baseline is mislabeled as off-subject suggestions)