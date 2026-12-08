// Broad live eval of the skill-map ranker (M1). PAID: about 22k input tokens per call.
//   node eval/rank-map/run.mjs --root <repo or archived tree> --variant <label> [--reps 3] [--conc 4] [--out file.jsonl]
// One JSON line per call: the case, the raw reply, the host-judged suggestions (that tree's own validateRanking),
// latency and token counts. Credentials come from ~/.silicus/worker.env exactly as `npm run start:worker` reads them.
// Nothing is written by the host; the out file is the only artefact.
import { readFileSync, appendFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const HERE = fileURLToPath(new URL(".", import.meta.url));
const ROOT = arg("root", fileURLToPath(new URL("../..", import.meta.url))).replace(/[/]$/, "");
const VARIANT = arg("variant", "run");
const REPS = Number(arg("reps", 3));
const CONC = Number(arg("conc", 4));
const OUT = arg("out", `${process.env.TMPDIR ?? "/tmp"}/rank-map-${VARIANT}.jsonl`);
const ONLY = arg("only", "");

const { parseEnvText, selectWorkerEnv } = await import(`${ROOT}/host/scripts/worker-env.mjs`);
const { workerFromEnv } = await import(`${ROOT}/host/server.mjs`);
const { MarbleGraph, parseMarbleSnapshot } = await import(`${ROOT}/host/marble/marble-graph.mjs`);
const { rankInput, validateRanking } = await import(`${ROOT}/host/marble/rank-map.mjs`);

const env = { ...process.env, ...selectWorkerEnv(parseEnvText(readFileSync(`${homedir()}/.silicus/worker.env`, "utf8"))) };
const worker = workerFromEnv(env);
const g = new MarbleGraph(parseMarbleSnapshot(readFileSync(`${ROOT}/host/data/marble/marble-snapshot.json`, "utf8")));
let cases = JSON.parse(readFileSync(arg("cases", `${HERE}cases.json`), "utf8")).cases; // --cases: e.g. a held-out set
if (ONLY) cases = cases.filter((c) => ONLY.split(",").includes(c.id));

const jobs = cases.flatMap((c) => Array.from({ length: REPS }, (_, rep) => ({ c, rep })));
writeFileSync(OUT, "");
let done = 0;
async function one({ c, rep }) {
  const ages = { min: c.ages[0], max: c.ages[1] };
  const t0 = Date.now();
  let raw = null, usage = null, err = null;
  try { ({ raw, usage } = await worker.rankMap({ title: c.title, goal: c.goal, ages, topics: rankInput(g, ages) })); }
  catch (e) { err = e?.code ?? String(e?.message ?? e); }
  const ms = Date.now() - t0;
  const kept = err ? [] : validateRanking(raw, g, ages).map((s) => s.id);
  appendFileSync(OUT, JSON.stringify({ variant: VARIANT, id: c.id, rep, ms, err, usage, raw, kept }) + "\n");
  done += 1;
  if (done % 10 === 0 || done === jobs.length) console.error(`${VARIANT}: ${done}/${jobs.length}`);
}
const queue = [...jobs];
await Promise.all(Array.from({ length: CONC }, async () => { while (queue.length) await one(queue.shift()); }));
console.error(`${VARIANT}: wrote ${OUT}`);
