// Score the ranker eval (run.mjs output) against the pre-registered labels in cases.json. No model calls.
//   node eval/rank-map/score.mjs --runs a.jsonl[@treeRoot],b.jsonl[@treeRoot] [--old-root <archived tree>] [--json summary.json]
// What the TEACHER sees is the map the handler returns: each recorded raw reply is replayed through THAT tree's own
// POST /api/knowledge/marble/rank (a stub worker hands back the recorded reply; no model call), so the suggestions AND
// the prerequisite/follow-on chains drawn around them are scored. (Round 1 scored suggestions only; the verifier found
// chains crossing subjects. `offSuggested` keeps that narrower measure.) Definitions:
//   correct     out case: the map shows nothing. in/trap case: the map shows topics, the top suggestion is in an
//               accepted subject AND an accepted domain (if any are listed), and no DRAWN topic is from another
//               subject. A case that also accepts "none" (French) is correct when it shows nothing, too.
//   offShown    the drawn map holds at least one topic from a subject the case does not accept (the Egypt failure).
//   offSuggested a SUGGESTION (not a chain neighbour) is from another subject.
//   overRefused an in/trap case that does not accept "none" shows nothing.
// The lexical search block compares marble-graph.mjs search() top 5 (old tree vs this tree), no model.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const HERE = fileURLToPath(new URL(".", import.meta.url));
const ROOT = fileURLToPath(new URL("../..", import.meta.url)).replace(/[/]$/, "");
const { MarbleGraph, parseMarbleSnapshot } = await import(`${ROOT}/host/marble/marble-graph.mjs`);
const SNAP = readFileSync(`${ROOT}/host/data/marble/marble-snapshot.json`, "utf8");
const g = new MarbleGraph(parseMarbleSnapshot(SNAP));
const cases = new Map(JSON.parse(readFileSync(arg("cases", `${HERE}cases.json`), "utf8")).cases.map((c) => [c.id, c])); // --cases: same file the run used

const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : "–");
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null; };

async function render(r, root) {
  const [{ createHandler }, { RecordStore }, { createMarbleService }] = await Promise.all([
    import(`${root}/host/handler.mjs`), import(`${root}/host/record-store.mjs`), import(`${root}/host/marble/marble-graph.mjs`)]);
  const c = cases.get(r.id);
  if (r.err) return { suggestions: [], topics: {} };
  const worker = { enabled: true, rankMap: async () => ({ raw: r.raw, usage: null }) };
  const h = createHandler({ store: new RecordStore(), worker, marble: createMarbleService(async () => SNAP) });
  const out = await h.handle({ method: "POST", url: "/api/knowledge/marble/rank", readBody: async () => ({ title: c.title, goal: c.goal, ages: { min: c.ages[0], max: c.ages[1] } }) });
  return out.json;
}

function judge(r, view) {
  const c = cases.get(r.id);
  const subjects = c.accept.filter((s) => s !== "none");
  const noneOk = c.accept.includes("none");
  const suggested = (view.suggestions ?? []).map((s) => g.get(s.id)).filter(Boolean);
  const shown = Object.keys(view.topics ?? {}).map((id) => g.get(id)).filter(Boolean);
  const off = shown.filter((t) => !subjects.includes(t.subject)).length;
  const offSuggested = suggested.some((t) => !subjects.includes(t.subject));
  const top = suggested[0];
  const topOnSubject = Boolean(top && subjects.includes(top.subject));
  const topOnTarget = topOnSubject && (c.domains.length === 0 || c.domains.includes(top.domain));
  let correct;
  if (c.kind === "out") correct = !r.err && shown.length === 0;
  else correct = !r.err && ((shown.length > 0 && topOnTarget && off === 0) || (noneOk && shown.length === 0));
  const declared = typeof r.raw?.subject === "string" ? r.raw.subject.trim() : null;
  const declaredOk = declared === null ? null : c.accept.some((s) => s.toLowerCase() === declared.toLowerCase());
  return { c, err: Boolean(r.err), shown: shown.length, offShown: off > 0, offSuggested, overRefused: c.kind !== "out" && !noneOk && !r.err && shown.length === 0, topOnTarget, correct, declaredOk };
}

const summary = {};
const lines = [];
for (const spec of String(arg("runs", "")).split(",").filter(Boolean)) {
  const [file, root = ROOT] = spec.split("@");
  const rows = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const variant = rows[0]?.variant ?? file;
  const J = [];
  for (const r of rows) J.push({ r, j: judge(r, await render(r, root.replace(/[/]$/, ""))) });
  const by = (k) => J.filter(({ j }) => k === "all" || j.c.kind === k);
  const s = {};
  for (const k of ["all", "in", "trap", "out"]) {
    const xs = by(k);
    s[k] = {
      calls: xs.length,
      correct: xs.filter(({ j }) => j.correct).length,
      offShown: xs.filter(({ j }) => j.offShown).length,
      offSuggested: xs.filter(({ j }) => j.offSuggested).length,
      overRefused: xs.filter(({ j }) => j.overRefused).length,
      errors: xs.filter(({ j }) => j.err).length,
    };
  }
  // Per case: all reps correct (stability).
  const perCase = new Map();
  for (const { r, j } of J) { const a = perCase.get(r.id) ?? []; a.push(j.correct); perCase.set(r.id, a); }
  const stable = [...perCase.values()].filter((a) => a.every(Boolean)).length;
  const declared = J.filter(({ j }) => j.declaredOk !== null);
  const ms = rows.filter((r) => !r.err).map((r) => r.ms);
  const tokIn = rows.map((r) => r.usage?.input).filter(Number.isFinite);
  const tokOut = rows.map((r) => r.usage?.output).filter(Number.isFinite);
  summary[variant] = { ...s, casesAllRepsCorrect: stable, cases: perCase.size,
    subjectNamedCorrectly: declared.length ? { ok: declared.filter(({ j }) => j.declaredOk).length, of: declared.length } : null,
    latencyMs: { p50: q(ms, 0.5), p90: q(ms, 0.9), max: q(ms, 1) },
    tokens: { inputMean: Math.round(tokIn.reduce((a, b) => a + b, 0) / (tokIn.length || 1)), outputMean: Math.round(tokOut.reduce((a, b) => a + b, 0) / (tokOut.length || 1)), inputTotal: tokIn.reduce((a, b) => a + b, 0), outputTotal: tokOut.reduce((a, b) => a + b, 0) },
    failedCases: [...perCase].filter(([, a]) => !a.every(Boolean)).map(([id, a]) => `${id} ${a.filter(Boolean).length}/${a.length}`) };
  const A = s.all;
  lines.push(`## ${variant}`, "",
    "| | calls | correct | off-subject drawn | off-subject suggested | over-refused | errors |", "|---|---|---|---|---|---|---|",
    ...["all", "in", "trap", "out"].map((k) => `| ${k} | ${s[k].calls} | ${s[k].correct} (${pct(s[k].correct, s[k].calls)}) | ${s[k].offShown} (${pct(s[k].offShown, s[k].calls)}) | ${s[k].offSuggested} (${pct(s[k].offSuggested, s[k].calls)}) | ${s[k].overRefused} | ${s[k].errors} |`),
    "",
    `- Cases correct on every rep: ${stable}/${perCase.size}.`,
    summary[variant].subjectNamedCorrectly ? `- Subject named correctly: ${summary[variant].subjectNamedCorrectly.ok}/${summary[variant].subjectNamedCorrectly.of}.` : "- Subject named: not asked by this prompt.",
    `- Latency (ms, successful calls): p50 ${summary[variant].latencyMs.p50}, p90 ${summary[variant].latencyMs.p90}, max ${summary[variant].latencyMs.max}.`,
    `- Tokens per call: ${summary[variant].tokens.inputMean} in, ${summary[variant].tokens.outputMean} out (totals ${summary[variant].tokens.inputTotal} / ${summary[variant].tokens.outputTotal}).`,
    `- Not correct on every rep: ${summary[variant].failedCases.join(", ") || "none"}.`, "");
  void A;
}

// Lexical search (no model): share of the top 5 hits for the lesson title inside an accepted subject.
const oldRoot = arg("old-root", "");
if (oldRoot) {
  const old = await import(`${oldRoot}/host/marble/marble-graph.mjs`);
  const go = new old.MarbleGraph(old.parseMarbleSnapshot(SNAP));
  const prec = (graph) => {
    let hit = 0, n = 0, junkFiller = 0;
    for (const c of cases.values()) {
      const subjects = c.accept.filter((s) => s !== "none");
      if (subjects.length === 0) continue;
      const hits = graph.search(c.title, { ageMin: c.ages[0], ageMax: c.ages[1], limit: 5 });
      for (const h of hits) { n += 1; if (subjects.includes(h.subject)) hit += 1; }
    }
    return { hit, n };
  };
  const a = prec(go), b = prec(g);
  summary.search = { old: a, new: b };
  lines.push("## Lexical search (no model)", "", `Top-5 hits for the lesson title in an accepted subject (in + trap cases): old ${a.hit}/${a.n} (${pct(a.hit, a.n)}), new ${b.hit}/${b.n} (${pct(b.hit, b.n)}).`, "");
}

console.log(lines.join("\n"));
const out = arg("json", "");
if (out) writeFileSync(out, JSON.stringify(summary, null, 2));
