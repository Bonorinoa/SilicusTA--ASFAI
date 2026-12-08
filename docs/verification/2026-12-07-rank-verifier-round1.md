# Skill-map ranker: verifier round 1 BLOCK, and the fix (7 December 2026)

Supersedes the figures in [`2026-12-07-rank-broad-eval.md`](2026-12-07-rank-broad-eval.md) where they differ. That
record is kept as written.

## Round 1 (commit `43ff1c0`)

The verifier was Codex `gpt-5.6-sol`, a different model family from the producer (Claude Opus). Its full report:
`~/.hermes/cache/scratch/verifier-rank-final.md`. **VERDICT: BLOCK.**

1. **Upheld.** The subject gate filtered the *suggestions*, but `mapLanes` then drew each suggestion's real
   prerequisite and follow-on edges with no subject check. Reproduction: `m-time` rep 2 (a Mathematics time lesson)
   drew "Timelines of past events" and "Ancient Egypt on the Timeline" [History]. Replaying all recorded replies, the
   verifier counted off-subject topics drawn in old 86/144 and new 32/144.
2. **Upheld.** The scorer counted suggestions only, so the landing's "6 of 144 showed a topic from another subject"
   described the suggestions, not the drawn map.
3. **Not a defect.** The full suites failed in the verifier's sandbox with `listen EPERM 127.0.0.1` (loopback denied).
   The producer's runs on the same commit passed. Round 2 grants the sandbox loopback.

## Fix

- `host/marble/rank-map.mjs`: `mapLanes(graph, suggestions, ages, subject)`. With a named subject, chain neighbours
  and off-chain notes stay inside it; a column with no same-subject neighbour stays empty. "Your pick" (a topic the
  teacher found by search) is not gated: the teacher chose it.
- `host/handler.mjs`: passes the declared subject to `mapLanes`.
- `host/test/m1-skill-map.test.mjs`: replays every recorded live reply (`2026-12-07-new.jsonl`) through the real
  handler and asserts that nothing drawn falls outside the named subject. Red on `43ff1c0`
  (`m-time rep 2: Timelines of past events [History]`), green after the fix.
- `eval/rank-map/score.mjs`: now scores the handler's output for each recorded reply, using that tree's own handler
  (suggestions plus drawn chains). "Off-subject suggested" is kept as a second column.

## Re-scored (same 288 recorded replies, no new model calls)

| | old (`9dd8351`, live) | new (this fix) |
|---|---|---|
| Correct | 51/144 (35%) | 131/144 (91%) |
| Off-subject topic drawn | 86/144 (60%) | 6/144 (4%) |
| Off-subject topic suggested | 68/144 (47%) | 6/144 (4%) |
| Not covered: says "not on the map" | 0/27 | 22/27 (81%) |

The old figures are worse than round 1 reported. The new figures are unchanged, because the 6 remaining are the
model's own wrong-subject picks (for example German numbers → Mathematics), which the gate cannot catch.

Landing "before" notes updated: 35% and 60%. Suites (Node v22.22.3): host 491/491, api 119/119, confirm-gate 52/52,
frontend 652/652, build OK.
