import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
// Live probe of the skill-map ranker (M1) on the configured worker route (~/.silicus/worker.env). PAID: about
// 22k input tokens per case. Usage: node eval/rank-map/probe.mjs [repoRoot] [label]   (CASES='[[title,goal,min,max],...]' overrides)
// Writes <TMPDIR>/rank-map-<label>.json with the raw replies. Nothing is recorded by the host.
import { fileURLToPath } from "node:url";
const ROOT = process.argv[2] || fileURLToPath(new URL("../..", import.meta.url)).replace(/[/]$/, ""), LABEL = process.argv[3] || "run";
const { parseEnvText, selectWorkerEnv } = await import(`${ROOT}/host/scripts/worker-env.mjs`);
const { workerFromEnv } = await import(`${ROOT}/host/server.mjs`);
const { MarbleGraph, parseMarbleSnapshot } = await import(`${ROOT}/host/marble/marble-graph.mjs`);
const { rankInput, validateRanking, declaredSubject } = await import(`${ROOT}/host/marble/rank-map.mjs`);
const env = { ...process.env, ...selectWorkerEnv(parseEnvText(readFileSync(`${homedir()}/.silicus/worker.env`, "utf8"))) };
const w = workerFromEnv(env);
const g = new MarbleGraph(parseMarbleSnapshot(readFileSync(`${ROOT}/host/data/marble/marble-snapshot.json`, "utf8")));
const CASES = process.env.CASES ? JSON.parse(process.env.CASES) : [
  ["Discovering French basics", "", 10, 12],
  ["Discovering French basics", "", 10, 12],
  ["Introduction to Spanish: greetings", "Say hello and introduce yourself in Spanish", 7, 9],
  ["Why is the grass green?", "", 4, 10],
  ["Solving linear equations", "Solve one-step and two-step equations", 11, 14],
  ["Pyramids of ancient Egypt", "", 7, 9],
  ["Fractions basics", "", 7, 9],
];
const out = [];
for (const [title, goal, min, max] of CASES) {
  const ages = { min, max };
  let raw, err = null, usage = null;
  try { ({ raw, usage } = await w.rankMap({ title, goal, ages, topics: rankInput(g, ages) })); } catch (e) { err = e?.code ?? String(e); }
  const s = err ? [] : validateRanking(raw, g, ages);
  const empty = !err && Array.isArray(raw?.suggestions) && raw.suggestions.length === 0;
  const subj = declaredSubject ? declaredSubject(raw, g, ages) : null;
  const row = { label: LABEL, subj, raw, title, ages: `${min}-${max}`, err, empty, n: s.length, usage, picks: s.map((x) => `${g.get(x.id).name} [${g.get(x.id).subject}]`) };
  out.push(row);
  console.log(`${LABEL} | ${title} ${min}-${max} | ${err ?? (empty ? "EMPTY" : s.length)} | subj=${row.subj} rawSubj=${raw?.subject} | ${row.picks.slice(0, 5).join("; ")}`);
}
writeFileSync(`${process.env.TMPDIR ?? "/tmp"}/rank-map-${LABEL}.json`, JSON.stringify(out, null, 2));
