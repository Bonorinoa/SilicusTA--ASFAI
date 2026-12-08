## Findings

1. **BLOCK — the gate does not cover the map actually rendered to the teacher.** `validateRanking` filters ranked suggestions by subject, but `mapLanes` then adds prerequisite/dependent topics without a subject constraint, and the UI renders every resulting chain node ([rank-map.mjs](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/host/marble/rank-map.mjs:49), [rank-map.mjs](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/host/marble/rank-map.mjs:77), [MapStep.tsx](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/frontend/src/studio/MapStep.tsx:157)). Using the committed `m-time`, rep 2 reply ([2026-12-07-new.jsonl](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/eval/rank-map/results/2026-12-07-new.jsonl:4)), an exact handler reproduction returned:

   ```text
   status 200, declared/ranked subject Mathematics
   offSubjectTopicsReturnedToUI:
     Timelines of past events [History]
     Ancient Egypt on the Timeline [History]
   EXIT_CODE=0
   ```

   Replaying all raw results through the actual `validateRanking` + `mapLanes` path produced:

   ```text
   old: keptOff=68, renderedOff=86
   new: keptOff=6, renderedOff=32
   EXIT_CODE=0
   ```

2. **BLOCK — landing copy therefore overstates user-visible performance.** The scorer defines what “the teacher sees” as only `r.kept`, omitting lane expansion ([score.mjs](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/eval/rank-map/score.mjs:24)). The landing says only 6/144 runs “showed a topic from another subject” ([Landing.tsx](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/frontend/src/landing/Landing.tsx:53)); the rendered route shows off-subject topics in 32/144 committed new runs.

## Acceptance criteria

1. **FAIL — required full matrix did not pass here.** Node was explicitly **v22.22.3**.

   - `(cd host && node --test)` → exit 1; 490 tests, 246 pass, 242 fail, 2 cancelled. Failures report `listen EPERM: operation not permitted 127.0.0.1`.
   - `(cd api && node --test)` → exit 0; 119/119.
   - `(cd confirm-gate && node --test)` → exit 0; 52/52.
   - `(cd frontend && npx vitest run && npm run build)` → exit 1; 650/652, with both failures caused by the same sandbox `EPERM`; `&&` therefore did not reach build.
   - Separate diagnostic `(cd frontend && npm run build)` → exit 0, 173 modules built.

   These are infrastructure-denied loopback tests, not observed assertion regressions, but the requested independent green matrix was not obtained.

2. **FAIL.** The four new behaviors are directly asserted at [m1-skill-map.test.mjs](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/host/test/m1-skill-map.test.mjs:181), and the targeted file passes 12/12 under Node v22.22.3. However, it checks only filtered suggestions; it never checks the subsequently expanded lane for subject purity. That misses the Ancient-Egypt reproduction above.

3. **PASS for the formal recorded definitions.** My independent `$TMPDIR/verify-rank-43ff1c0.mjs` produced, exit 0:

   ```text
   old: calls=144 correct=67 offSubjectShown=68 outCorrect=0/27
   new: calls=144 correct=131 offSubjectShown=6 outCorrect=22/27
   ```

   These match [2026-12-07-summary.json](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/eval/rank-map/results/2026-12-07-summary.json:2) and the 47%/47%/0% → 91%/4%/81% landing figures. The helper card also literally matches 65/68 measured, three network errors, zero expected-outcome misses, and zero invalid citations ([scorecard-paid-2026-11-18-n5.md](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/eval/student-helper/scorecard-paid-2026-11-18-n5.md:3), [scorecard-paid-2026-11-18-n5.md](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/eval/student-helper/scorecard-paid-2026-11-18-n5.md:34), [scorecard-paid-2026-11-18-n5.md](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/eval/student-helper/scorecard-paid-2026-11-18-n5.md:62)). No paid calls were made.

4. **FAIL for honesty**, due to the unsupported “6 of 144 showed” sentence above. The October percentage restriction itself is correctly narrowed only by excluding the measured section from that assertion ([Landing.test.tsx](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/frontend/src/landing/Landing.test.tsx:107)); its targeted suite passes 31/31.

5. **PASS.** The locks require teacher confirmation, transient material text, and no AI grading ([AGENTS.md](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/AGENTS.md:15)). The relevant diff changes only rank prompting/filtering, `NO_FIT` presentation, and lexical filler; it changes no confirmation, persistence, or student-assessment path. `MapStep` still states nothing is pre-anchored ([MapStep.tsx](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/frontend/src/studio/MapStep.tsx:9)).

6. **PASS.** All ranking rules are before the `---` delimiter; course title, goal, ages, subjects, and topics follow it ([worker.mjs](/Users/bonorinoa/Hermes/Projects/silicus-asfai-handoff/host/worker.mjs:952)).

No tracked repository files were changed; status retained only the two pre-existing deleted card files.

VERDICT: BLOCK (subject-gated suggestions expand into off-subject rendered lanes; the landing’s 4% user-visible claim is unsupported; the required Node 22 full-suite pass was not obtained)