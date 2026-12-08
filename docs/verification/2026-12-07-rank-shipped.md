# Skill-map ranker and landing metrics: shipped (7 December 2026)

The owner said "let's get this live" (chat, 7 Dec). Product code `b0d7593` on `main`, pushed `9dd8351..b0d7593`.

## Gate

The verifier was Codex `gpt-5.6-sol`, a different model family from the producer (Claude Opus). Reports and briefs:
[`2026-12-07-rank-verifier-reports/`](2026-12-07-rank-verifier-reports/).

| Round | Commit | Verdict | What |
|---|---|---|---|
| 1 | `43ff1c0` | BLOCK | Lanes drew cross-subject chain topics. The scorer counted suggestions only. Fixed in `c34a063`; see [`2026-12-07-rank-verifier-round1.md`](2026-12-07-rank-verifier-round1.md). |
| 2 | `c34a063` | BLOCK | Code and suites pass (host 491, api 119, confirm-gate 52, frontend 652, build; Node v22.22.3), and the independent replay matches. Two landing-copy precision findings (B1, B2). |
| 3 | `b0d7593` | **ACCEPT** | Narrow check: B1 and B2 resolved, and no MEASURES sentence overclaims. |

The contract allows the PM two rebuttal rounds. Round 3 was a narrow, copy-only re-check of the round-2 fixes, not
a rebuttal.

## Deployment

- GitHub commit status for `b0d7593`: Vercel `success`, environment Production. Deployment URL
  `https://silicus-ea8vjq04m-augusto-gonzalez-bonorinos-projects.vercel.app`, alias `https://silicus-ta.vercel.app`.
- **Bundle parity:** `cd frontend && VITE_SILICUS_MODE=browser npm run build` (the `vercel.json` build command) on
  `b0d7593` produces `index-CAuS-XjL.js` and `StudioApp-Cuuv41xr.js`, byte-identical (`cmp`) to the files served at
  `silicus-ta.vercel.app`. The live studio chunk contains the two-step ranking prompt, `NO_FIT`, and the "The skill
  map has no topic for this lesson" lede. The live landing contains "Measured so far".
- **Not checked live:** a ranking call on production. The AI steps need the demo passcode, which this session does
  not hold. The browser build runs the same handler in the page, and the bundle is identical to the tested build. The
  live model route is the one the eval used (OpenRouter DeepSeek). That is parity plus an offline eval, not a live
  production run.

## What changed for users

- Skill-map step: the model names the lesson's subject or "none". Suggestions and the chains drawn around them stay in
  that subject. A lesson the map does not cover gets "The skill map has no topic for this lesson. That is fine: skip
  the map, or search it."
- Search ignores title filler (basics, introduction, discovering ...).
- Landing: "Measured so far" (91% / 4% / 81% / 0, each tied to its record by `Landing.test.tsx`).
