/**
 * handler.mjs — the Silicus API, independent of the transport that carries it.
 *
 * One API, two hosts. The route table, the intents-only request shapes, the per-course lock, the
 * verified replay per request and the error-to-status mapping live HERE and nowhere else:
 *
 *   - server.mjs wraps it in node:http (the local app: a disk log, the host's own ASFAI credential,
 *     a worker configured from the environment, the host's own guarded URL fetch);
 *   - the browser host (frontend/src/browser/) calls it in-page (the online app: the log in IndexedDB,
 *     ASFAI off, the worker and the URL fetch behind the site's two functions).
 *
 * The hosts differ only in the DEPENDENCIES they inject. Neither has its own copy of a route or a
 * policy, so a rule tightened here is tightened for both.
 *
 * The request shape is the trust boundary: clients send INTENTS only ({ verb, proposalId, statement,
 * text }). No field anywhere in this API accepts provenance, a turnRef, decidedBy or a channel — the
 * course session mints the teacher turn itself (course.mjs), and cuts every decision verb down to the
 * fields it uses before anything is logged. See server.mjs for the route list.
 */
import { CourseSession } from "./course.mjs";
import { agesError } from "./ages.mjs";
import { lessonMinutesError } from "./lesson-length.mjs";
import { askStudent, packageOf } from "./student.mjs";
import { DEFAULT_TYPICAL_SECONDS } from "./worker-config.mjs";
import { overlaps } from "./marble/marble-graph.mjs";
import { declaredSubject, lane, mapLanes, mapSourceText, missingTitleWord, rankInput, validateRanking } from "./marble/rank-map.mjs";

export const MAX_BODY = 1 << 20;

export class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    Object.assign(this, extra);
  }
}

/** A worker state maps to an honest status: not configured is 501, an outage or bad output is 502. */
function planStatus(code) {
  if (code === "WORKER_NOT_CONFIGURED") return 501;
  if (["NO_CONFIRMED_OBJECTIVES", "ALREADY_PROPOSED", "MATERIAL_ROUND_PENDING", "ROUND_NOTHING_NEW", "NO_TEACHER_OUTCOMES", "SUGGESTIONS_PENDING", "OBJECTIVES_CONFIRMED", "CHECKPOINT_ORDER", "PROPOSE_FIRST"].includes(code)) return 409;
  if (code === "NO_MATERIALS") return 422;
  return 502;
}

/** The teacher's words: their text, or their per-question answers rendered as text. */
function answerText(b) {
  if (typeof b.text === "string" && b.text.trim()) return b.text;
  if (b.answers && typeof b.answers === "object") {
    return Object.entries(b.answers).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join("; ") : v}`).join("\n");
  }
  return b.text;
}

/**
 * A percent-encoded path segment the CLIENT sent. A malformed `%` makes decodeURIComponent
 * throw, and that is the client's fault: 400, never a 500 (verifier L1; the same house pattern
 * now holds on the marble topic route, the course id route and the archive ref route).
 */
function decodeSegment(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    throw new HttpError(400, "BAD_URI", "malformed percent-encoding in the uri");
  }
}

/** Every refusal, as a status and a JSON body. Shared, so both hosts answer a failure identically. */
export function errorResponse(err) {
  const send = (status, json) => ({ status, json });
  if (err instanceof HttpError) return send(err.status, { ok: false, code: err.code, message: err.message, ...(err.blockers ? { blockers: err.blockers } : {}) });
  if (err && err.name === "PublishBlockedError") return send(409, { ok: false, code: "PUBLISH_BLOCKED", message: err.message, blockers: err.blockers });
  if (err && err.name === "PlanEditError") return send(err.code === "BAD_EDIT" ? 422 : 409, { ok: false, code: err.code, message: err.message });
  if (err && err.name === "StatementError") return send(422, { ok: false, code: err.code, message: err.message });
  if (err && err.name === "FabricatedConfirmationError") return send(403, { ok: false, code: err.code, message: err.message });
  if (err && err.name === "StudentError") return send(err.code === "NO_QUESTION" ? 422 : err.code === "WORKER_NOT_CONFIGURED" ? 501 : 502, { ok: false, code: err.code, message: err.message });
  if (err && err.name === "MaterialError") return send(err.code === "URL_UNREACHABLE" ? 502 : 422, { ok: false, code: err.code, message: err.message });
  if (err && err.name === "AsfaiAuthError") return send(401, { ok: false, code: err.code, message: err.message });
  if (err && err.name === "AsfaiCallError") return send(502, { ok: false, code: err.code, message: err.message });
  if (err && err.code) return send(409, { ok: false, code: err.code, message: err.message });
  // A network failure reaching ASFAI is an outage, not a bug in the host.
  if (err && err.name === "TypeError" && /fetch/i.test(String(err.message))) return send(502, { ok: false, code: "ASFAI_UNREACHABLE", message: "ASFAI could not be reached; the course still works locally" });
  return send(500, { ok: false, code: "INTERNAL", message: String(err && err.message ? err.message : err) });
}

/**
 * The dependencies a host injects. Everything that differs between the Node host and the browser host is here.
 *   store            CourseStore (disk) or RecordStore (memory written through to IndexedDB)
 *   asfai            the ASFAI service, or a stand-in that says it is off
 *   worker           the PlanWorker every model call goes through
 *   workerStatus     what /worker/status reports (default: the worker's own config)
 *   typicalSeconds   expected wait ranges for objectives, plans and answers
 *   sources          knowledge sources (config, never a request field)
 *   marble           the Marble service ({search, topic}), or null where none is wired
 *   archives         a LocalArchive, or null where there is no archive folder
 *   prepareMaterials how the teacher's material items become named plain text
 *   guard            transport checks run right after the /api match (Node: loopback host + origin + JSON)
 *
 * @typedef {object} HandlerDeps
 * @property {any} store
 * @property {any} asfai
 * @property {any} worker
 * @property {(() => any) | null} [workerStatus]
 * @property {any} [typicalSeconds]
 * @property {any[]} [sources]
 * @property {any} [marble]               the read-only Marble graph service, or absent/null when not wired
 * @property {any} [archives]
 * @property {(items: any) => Promise<{materials: any[], skipped: any[]}>} prepareMaterials
 * @property {((raw: any, pathname: string) => void) | null} [guard]
 */

/** @param {HandlerDeps} deps */
export function createHandler({ store, asfai: asfaiSvc, worker: planWorker, workerStatus = null, typicalSeconds = DEFAULT_TYPICAL_SECONDS, sources: knowledgeSources = [], marble = null, archives = null, prepareMaterials, guard = null }) {
  const reportWorker = workerStatus ?? (() => ({ configured: planWorker.enabled, zdr: planWorker.zdr, provider: planWorker.provider, model: planWorker.model, typicalSeconds }));

  /**
   * Load per request. The event log is the source of record, so a fresh verified
   * replay per request IS the correct read — and it means a tampered log is
   * refused on the very request that would have served it (fail closed) instead
   * of being masked by an in-memory copy.
   */
  function session(courseId) {
    if (!store.has(courseId)) throw new HttpError(404, "UNKNOWN_COURSE", `no such course: ${courseId}`);
    return CourseSession.load(store, courseId);
  }

  function requireArchives() {
    if (!archives) {
      const e = new Error("archiving to a folder needs the local Silicus app; export your courses instead");
      e.code = "LOCAL_APP_ONLY";
      throw e;
    }
    return archives;
  }

  // One in-flight mutation per course. Two requests that both load the same log head
  // and then append (the intake call awaits ASFAI in between) would each write seq N+1
  // and leave a chain verify() rejects — the course becomes unreadable. The lock makes
  // the second request load AFTER the first has landed.
  const courseLocks = new Map();
  function withCourse(courseId, fn) {
    const prev = courseLocks.get(courseId) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    courseLocks.set(courseId, run.then(() => {}, () => {}));
    return run;
  }

  /**
   * @param {{method?: string, url: string, readBody: () => Promise<any>, raw?: any}} req
   *   `readBody` is called only by routes that read a body, exactly when they read it (the Node host
   *   parses lazily, and a route that takes no body must not fail on one). `raw` is the transport's own
   *   request object, handed to `guard`.
   */
  async function route({ method: m, url: rawUrl, readBody: body, raw }) {
    const url = new URL(rawUrl, "http://localhost");
    const parts = url.pathname.split("/").filter(Boolean); // ["api","courses",id,...]
    const method = m ?? "GET";

    if (parts[0] !== "api") throw new HttpError(404, "NOT_FOUND", "not found");
    if (guard) guard(raw, url.pathname);

    if (parts[1] === "health" && method === "GET") return { status: 200, json: { ok: true, courses: store.list().length } };
    // Whether a drafting worker is configured. Config, never a credential.
    if (parts[1] === "worker" && parts[2] === "status" && method === "GET") {
      return { status: 200, json: await reportWorker() };
    }
    // Which knowledge sources are in play. Config and capability only: no URL, no path, no credential.
    if (parts[1] === "knowledge" && parts[2] === "status" && method === "GET") {
      return { status: 200, json: { sources: knowledgeSources.map((k) => ({ id: k.id, label: k.label, enabled: k.enabled, canVerify: k.canVerify })) } };
    }
    // Marble, read-only. Same routes on BOTH hosts (handler.mjs is shared): a studio card (G2)
    // builds the alignment picker on these. They write nothing, take no course id and never touch
    // the course log. The shapes are documented in host/README.md.
    // M1 · the skill-map step. One model call ranks the topics that fit the ages; the host judges the reply against
    // the snapshot and lays it out as lanes of real edges. Nothing is written. Any failure is an EMPTY map with a
    // reason code, never an error page: the step then offers search.
    if (parts[1] === "knowledge" && parts[2] === "marble" && parts[3] === "rank" && method === "POST") {
      if (!marble) throw new HttpError(501, "MARBLE_NOT_CONFIGURED", "the Marble graph is not wired on this host");
      const b = (await body()) ?? {};
      if (!b.ages || agesError(b.ages) !== null) throw new HttpError(400, "BAD_AGES", agesError(b.ages ?? null) ?? "ranking needs the learners' ages");
      const g = await marble.graph();
      const topics = rankInput(g, b.ages);
      let suggestions = [];
      let usage = null;
      let reason = null;
      let lastRaw = null;
      if (!planWorker?.enabled) reason = "WORKER_NOT_CONFIGURED";
      else if (topics.length === 0) reason = "NO_TOPICS";
      else {
        try {
          const r = await planWorker.rankMap({ title: String(b.title ?? ""), goal: String(b.goal ?? ""), ages: b.ages, topics });
          usage = r.usage;
          lastRaw = r.raw;
          suggestions = validateRanking(r.raw, g, b.ages);
          // NO_FIT: the model said nothing on the map fits (subject "none", or an explicit empty list), e.g. a
          // language-learning lesson the map has no subject for. A correct answer, not a failure.
          const noFit = declaredSubject(r.raw, g, b.ages) === "none" || (Array.isArray(r.raw?.suggestions) && r.raw.suggestions.length === 0);
          if (suggestions.length === 0) reason = noFit ? "NO_FIT" : "NO_VALID_SUGGESTIONS";
        } catch (e) {
          reason = e?.code ?? "WORKER_FAILED";
        }
      }
      if (usage) console.info(`rankMap usage: input_tokens=${usage.input ?? "?"} output_tokens=${usage.output ?? "?"} topics=${topics.length}`);
      const gate = suggestions.length > 0 ? declaredSubject(lastRaw, g, b.ages) : null;
      return { status: 200, json: { ...mapLanes(g, suggestions, b.ages, gate === "none" ? null : gate), counts: { fit: topics.length, total: g.topicCount }, usage, reason } };
    }
    if (parts[1] === "knowledge" && parts[2] === "marble" && method === "GET") {
      if (!marble) throw new HttpError(501, "MARBLE_NOT_CONFIGURED", "the Marble graph is not wired on this host");
      if (parts[3] === "search") {
        const q = String(url.searchParams.get("q") ?? "").trim().slice(0, 300);
        if (!q) throw new HttpError(400, "BAD_INPUT", "search needs a q");
        const num = (v, d) => { const raw = url.searchParams.get(v); if (raw === null || raw === "") return d; const n = Number(raw); return Number.isFinite(n) ? n : d; };
        const ageMin = num("ageMin", 3);
        const ageMax = num("ageMax", 15);
        const limit = Math.max(1, Math.min(50, Math.trunc(num("limit", 10))));
        const { hits } = await marble.search(q, { ageMin, ageMax, limit });
        return { status: 200, json: { query: { q, ageMin, ageMax, limit }, hits } };
      }
      if (parts[3] === "topics" && parts[4]) {
        const id = decodeSegment(parts[4]);
        const topic = await marble.topic(id);
        if (!topic) throw new HttpError(404, "UNKNOWN_TOPIC", `no such Marble topic: ${id}`);
        return { status: 200, json: topic };
      }
      // The wizard's histogram strip (G2a): how many topics overlap a course age range, and how
      // many topics are live at each single age 3..25. Read-only, no log write, same host both
      // sides. `perAge` is always the full 3..25 strip so the UI can draw it without a second call.
      if (parts[3] === "coverage" && method === "GET") {
        const num = (v, d) => { const raw = url.searchParams.get(v); if (raw === null || raw === "") return d; const n = Number(raw); return Number.isInteger(n) ? n : NaN; };
        const min = num("min", 3);
        const max = num("max", 15);
        if (!Number.isInteger(min) || !Number.isInteger(max) || min < 3 || max > 99 || min > max) {
          throw new HttpError(400, "BAD_INPUT", "coverage needs integer min and max with 3 <= min <= max <= 99");
        }
        // M1: the total, and (when a title is given) the first title word no topic NAME at these ages contains.
        const g = await marble.graph();
        const title = String(url.searchParams.get("title") ?? "").slice(0, 200);
        return { status: 200, json: { query: { min, max }, ...(await marble.coverage({ min, max })), total: g.topicCount, ...(title ? { missingWord: missingTitleWord(g, { min, max }, title) } : {}) } };
      }
      // M1: one lane around a topic the teacher found by search ("Your pick"): real edges only, no rank, no why.
      if (parts[3] === "lane" && parts[4]) {
        const id = decodeSegment(parts[4]);
        const min = Number(url.searchParams.get("min")), max = Number(url.searchParams.get("max"));
        const ages = Number.isInteger(min) && Number.isInteger(max) && min <= max ? { min, max } : null;
        const l = lane(await marble.graph(), id, ages);
        if (!l) throw new HttpError(404, "UNKNOWN_TOPIC", `no such Marble topic: ${id}`);
        return { status: 200, json: l };
      }
      // The anchor's neighbourhood (G2a): prerequisites two hops up, dependents one hop down,
      // each row with id, name, ages, subject, domain, strength, reason, evidence and hop count.
      // Read-only, no log write. Extends the topics route instead of duplicating it.
      if (parts[3] === "neighbourhood" && parts[4]) {
        const id = decodeSegment(parts[4]);
        const neighbourhood = await marble.neighbourhood(id);
        if (!neighbourhood) throw new HttpError(404, "UNKNOWN_TOPIC", `no such Marble topic: ${id}`);
        return { status: 200, json: neighbourhood };
      }
      throw new HttpError(404, "NOT_FOUND", "no such marble route");
    }
    if (parts[1] === "asfai") {
      if (parts[2] === "status" && method === "GET") return { status: 200, json: asfaiSvc.status() };
      if (parts[2] === "connect" && method === "POST") return { status: 200, json: await asfaiSvc.oauth.beginAuthorization() };
      if (parts[2] === "callback" && method === "GET") {
        const q = Object.fromEntries(url.searchParams);
        try {
          console.error(`[asfai] callback received: params=${Object.keys(q).sort().join(",")}`);
          await asfaiSvc.oauth.handleCallback({ code: q.code, state: q.state, iss: q.iss, error: q.error });
          return { status: 200, html: "<!doctype html><meta charset=utf-8><title>Connected</title><body style='font:18px Georgia;max-width:32rem;margin:4rem auto'><p>ASFAI is connected. You can close this tab and return to Silicus.</p>" };
        } catch (e) {
          console.error(`[asfai] callback refused: ${e.code ?? "error"} — ${String(e.message).slice(0, 160)}`);
          return { status: 400, html: `<!doctype html><meta charset=utf-8><title>Not connected</title><body style='font:18px Georgia;max-width:32rem;margin:4rem auto'><p>ASFAI was not connected (${String(e.code ?? "error").replace(/[^A-Z_]/g, "")}). Close this tab and start again from Silicus.</p>` };
        }
      }
      throw new HttpError(404, "NOT_FOUND", "no such asfai route");
    }
    if (parts[1] === "archives" && method === "GET") return { status: 200, json: { refs: archives ? archives.list() : [] } };

    if (parts[1] === "courses") {
      // /api/courses
      if (parts.length === 2) {
        if (method === "GET") {
          // The library: enough to choose a course and to see, honestly, which one needs attention.
          // A course whose record does not verify says so here instead of silently disappearing.
          const courses = store.list().map((m) => {
            let progress;
            try {
              const v = CourseSession.load(store, m.courseId).view();
              const cps = Object.values(v.checkpoints);
              progress = { confirmed: cps.filter((c) => c.status === "confirmed").length, total: cps.length, versions: v.versions.length };
            } catch (e) {
              progress = { error: e?.code ?? "UNREADABLE" };
            }
            return { courseId: m.courseId, owner: m.owner, title: m.title, createdAt: m.createdAt, progress };
          }).sort((a, b) => b.createdAt - a.createdAt);
          return { status: 200, json: { courses } };
        }
        if (method === "POST") {
          const b = await body();
          // A JSON null, an array or a scalar is a clean refusal, not a 500 from reading `.owner` off it (E3).
          if (!b || typeof b !== "object" || Array.isArray(b)) throw new HttpError(400, "BAD_INPUT", "a course needs an owner and a title");
          if (!b.owner || !b.title) throw new HttpError(400, "BAD_INPUT", "owner and title are required");
          // Structured ages (G2a): whole years 3..99, min <= max, plain-message refusals. Absent is
          // a legacy course and stays absent. The same rule runs again inside CourseSession.create,
          // so no caller can persist a bad block even by calling the session directly.
          const agesMsg = agesError(b.ages);
          if (agesMsg !== null) throw new HttpError(400, "BAD_AGES", agesMsg);
          // K2: the lesson length, whole minutes 10-180; absent is a course without one. Checked again in create.
          const minutesMsg = lessonMinutesError(b.lessonMinutes);
          if (minutesMsg !== null) throw new HttpError(400, "BAD_LESSON_MINUTES", minutesMsg);
          // The skill-map anchor (G2a): an mt_* id that EXISTS in the pinned snapshot. It is a
          // pointer (the node this lesson is about), never an objective id, never confirmed. When
          // the graph is not wired the anchor cannot be checked and is refused (fail closed);
          // changing it after creation is out of scope. A non-string value is a 400 (G2V L2), not
          // silently dropped; an anchor whose ages do not overlap the course's is refused (G2V L1).
          if (b.marbleAnchor !== undefined && b.marbleAnchor !== null && typeof b.marbleAnchor !== "string") {
            throw new HttpError(400, "BAD_ANCHOR", "a marbleAnchor must be an mt_* topic id string from the snapshot");
          }
          const anchor = typeof b.marbleAnchor === "string" && b.marbleAnchor ? b.marbleAnchor : null;
          if (anchor) {
            if (!/^mt_[A-Za-z0-9_-]+$/.test(anchor)) throw new HttpError(400, "BAD_ANCHOR", "a marbleAnchor must be an mt_* topic id from the snapshot");
            if (!marble) throw new HttpError(501, "MARBLE_NOT_CONFIGURED", "the Marble graph is not wired on this host, so an anchor cannot be checked");
            const t = await marble.get(anchor);
            if (!t) throw new HttpError(400, "UNKNOWN_ANCHOR", `no such Marble topic in the snapshot: ${anchor}`);
            const anchorAges = { min: Number(t?.ageRangeStart), max: Number(t?.ageRangeEnd) };
            if (b.ages && Number.isFinite(anchorAges.min) && Number.isFinite(anchorAges.max) && !overlaps(anchorAges, b.ages)) {
              throw new HttpError(400, "BAD_ANCHOR", `the anchor's ages (${anchorAges.min}–${anchorAges.max}) do not overlap the course ages (${b.ages.min}–${b.ages.max})`);
            }
          }
          // M1: one connected topic, a pointer like the anchor (never an objective id). It needs an anchor, must differ
          // from it, exist in the snapshot and overlap the course ages. "From another thread" is the map step's rule:
          // threads are a ranking view and are not recorded, so the host checks what it can.
          let connected = null;
          if (b.marbleConnected !== undefined && b.marbleConnected !== null) {
            if (typeof b.marbleConnected !== "string" || !/^mt_[A-Za-z0-9_-]+$/.test(b.marbleConnected)) throw new HttpError(400, "BAD_CONNECTED", "a marbleConnected must be an mt_* topic id string from the snapshot");
            if (!anchor) throw new HttpError(400, "BAD_CONNECTED", "a connected topic needs an anchor");
            if (b.marbleConnected === anchor) throw new HttpError(400, "BAD_CONNECTED", "the connected topic must differ from the anchor");
            const t = await marble.get(b.marbleConnected);
            if (!t) throw new HttpError(400, "UNKNOWN_CONNECTED", `no such Marble topic in the snapshot: ${b.marbleConnected}`);
            if (b.ages && !overlaps({ min: Number(t.ageRangeStart), max: Number(t.ageRangeEnd) }, b.ages)) throw new HttpError(400, "BAD_CONNECTED", "the connected topic's ages do not overlap the course ages");
            connected = b.marbleConnected;
          }
          const s = CourseSession.create(store, {
            owner: String(b.owner), title: String(b.title),
            description: b.description ? String(b.description) : "",
            materials: Array.isArray(b.materials) ? b.materials : [],
            // Checkpoint 3's mode (R4). Only the exact value "explicit" is stored; anything else (missing,
            // "auto", a typo) is a normal auto course. CourseSession.create is the one place that decides it.
            objectivesConfirm: b.objectivesConfirm,
            ages: b.ages ?? null,
            marbleAnchor: anchor,
            marbleConnected: connected,
            lessonMinutes: b.lessonMinutes ?? null,
          });
          return { status: 201, json: { ok: true, courseId: s.courseId, view: s.view() } };
        }
        throw new HttpError(405, "METHOD_NOT_ALLOWED", `${method} not allowed`);
      }

      const courseId = decodeSegment(parts[2]);

      // A student asks about the PUBLISHED course. Read-only and outside the course lock: it writes
      // nothing, and a slow model call must not hold up the teacher. Only {question, history} are read.
      if (parts[3] === "student" && parts[4] === "ask" && parts.length === 5) {
        if (method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED", `${method} not allowed`);
        const s = session(courseId);
        const sealed = s.latestSealedVersionForStudent();
        if (!sealed) throw new HttpError(409, "NOT_PUBLISHED", "this course has not been published yet");
        // N4: the course's recorded ages (G2a) set the helper's mode; a legacy course falls back to the plan's audience.
        return { status: 200, json: await askStudent({ pkg: packageOf(sealed, { ages: s.recordedAges() }), worker: planWorker, body: await body() }) };
      }

      return withCourse(courseId, async () => {
      const s = session(courseId);
      const tail = parts.slice(3).join("/");

      if (!tail && method === "GET") return { status: 200, json: s.view() };
      if (tail === "export" && method === "GET") return { status: 200, json: s.export() };
      if (tail === "verify" && method === "GET") return { status: 200, json: s.verifyLog() };
      // Checkpoint 2's intake gate: consult BEFORE a prepare_outline call, report
      // the observed result AFTER it, and record the teacher's reply in between.
      if (tail === "intake" && method === "GET") return { status: 200, json: s.intakeStatus() };
      // The anchor a client PINS on the teacher's device (see frontend/src/gate/pin.ts).
      if (tail.startsWith("anchor/") && method === "GET") {
        const version = Number(tail.slice("anchor/".length));
        if (!Number.isInteger(version) || version < 1) {
          throw new HttpError(400, "BAD_VERSION", "an anchor needs a positive integer version");
        }
        return { status: 200, json: { anchor: s.publishAnchor(version) } };
      }
      if (tail.startsWith("archive/") && method === "GET") {
        const ref = decodeSegment(tail.slice("archive/".length));
        const record = requireArchives().load(ref);
        const ver = archives.verify(ref, record.digest);
        return { status: 200, json: { verified: ver.verified, ref, digest: record.digest, archivedAt: record.archivedAt, export: record.payload } };
      }
      if (method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED", `${method} not allowed for ${tail}`);

      // The worker SUGGESTS from the teacher's recorded words. It reads NO request body: not even to ignore it.
      if (tail === "objectives/suggest") {
        const r = await s.suggestObjectives({ worker: planWorker });
        if (!r.ok) throw new HttpError(planStatus(r.code), r.code, r.reason);
        return { status: 200, json: { proposals: r.proposals } };
      }

      const b = await body();
      switch (tail) {
        case "checkpoints":  return { status: 200, json: s.confirmCheckpoint({ id: b.id, text: b.text, note: b.note ?? null }) };
        case "intake/call":     return { status: 200, json: await asfaiSvc.runIntake(s) };
        case "intake/answer":
          return { status: 200, json: s.answerIntake({ text: answerText(b), answers: b.answers ?? null }) };
        case "plan/validate":   return { status: 200, json: { validation: await asfaiSvc.validate(s) } };
        case "archive": {
          // save() carries the absolute path for in-process callers. It must not leave over HTTP.
          const { path: _path, ...saved } = requireArchives().save(b.ref ?? s.courseId, s.export());
          return { status: 200, json: saved };
        }
        case "objectives": {
          // The host DERIVES from its own record of the teacher's answers. The request
          // body is read and ignored: a client cannot supply an objective statement, so
          // no objective content is forgeable — the same narrowness as intake/call.
          const r = s.proposeObjectivesFromAnswers({});
          if (!r.ok) throw new HttpError(409, r.code, r.reason);
          return { status: 200, json: { proposals: r.proposals } };
        }
        case "materials/propose": {
          // Content comes IN here, because material is the teacher's input. Objective TEXT never does:
          // the proposals are written by the worker from the material, labelled with the names the
          // teacher supplied, and every one still waits for the teacher. Only `materials` is read.
          // The text is returned to nobody and kept nowhere; the log gets names, digests and sizes.
          // M1: `useMap: true` adds the anchor's (and connected topic's) Marble description and evidence lines as a
          // credited, TRANSIENT source. The client sends only the intent; the host reads the snapshot itself.
          const course = s.view().course;
          const mapIds = b.useMap === true && marble ? [course.marbleAnchor, course.marbleConnected].filter(Boolean) : [];
          const mapMaterials = [];
          for (const id of mapIds) {
            const t = await marble.get(id);
            if (t) mapMaterials.push({ id, name: `Skill map: ${t.name}`, text: mapSourceText(t) });
          }
          const files = Array.isArray(b.materials) && b.materials.length > 0;
          const prepared = files || mapMaterials.length === 0 ? await prepareMaterials(b.materials) : { materials: [], skipped: [] };
          const r = await s.proposeObjectivesFromMaterials({ worker: planWorker, materials: prepared.materials, mapMaterials });
          if (!r.ok) throw new HttpError(planStatus(r.code), r.code, r.reason);
          return { status: 200, json: {
            proposals: r.proposals,
            materials: prepared.materials.map(({ name, chars, digest, kind, truncated }) => ({ name, chars, digest, kind, truncated })),
            skipped: prepared.skipped,
          } };
        }
        case "decisions":    return { status: 200, json: { decisions: s.decideObjectives({ decisions: b.decisions, text: b.text }) } };
        // Checkpoint 3 in explicit mode: the teacher confirms the objectives. Body is { text } only; the
        // session mints the teacher turn and the gate refuses OBJECTIVES_AUTO / OBJECTIVES_PENDING / NO_OBJECTIVES.
        case "objectives/confirm": return { status: 200, json: s.confirmObjectives({ text: b.text }) };
        case "plan": {
          // The WORKER drafts from the confirmed objectives. The body is read and ignored:
          // a client cannot supply a plan any more than it can supply an objective.
          const r = await s.draftPlanFromObjectives({ worker: planWorker, sources: knowledgeSources });
          if (!r.ok) throw new HttpError(planStatus(r.code), r.code, r.reason);
          return { status: 200, json: r.plan };
        }
        // N3: the teacher edits the plan's text in place. Intents only: {planId?, edits: [{path, value}], text}.
        case "plan/edit": return { status: 200, json: s.editPlan({ planId: b.planId ?? null, edits: b.edits, text: b.text }) };
        case "plan/confirm": return { status: 200, json: s.confirmLessonPlan({ text: b.text, planId: b.planId ?? null }) };
        case "publish":      return { status: 200, json: { version: s.publish({ text: b.text, note: b.note ?? null }) } };
        default: throw new HttpError(404, "NOT_FOUND", `no route: ${url.pathname}`);
      }
      });
    }
    throw new HttpError(404, "NOT_FOUND", "not found");
  }

  return {
    /**
     * Handle one request. Never throws: every failure is a {status, json} refusal.
     * @returns {Promise<{status: number, json?: any, html?: string}>}
     */
    async handle(req) {
      try {
        return await route(req);
      } catch (err) {
        return errorResponse(err);
      }
    },
  };
}
