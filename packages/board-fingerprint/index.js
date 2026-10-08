// @lumilang/board-fingerprint: the board fingerprint record v1, its matcher, the setup questions, the library
// loader and the setup payload builder. No dependencies, no DOM, nothing Node-specific. python/board_fingerprint.py
// is its twin; both are held to vectors/*.json. @req HW-34 @req HW-35 @req HW-36 @req HW-38

export const VERSION = "0.1.0";
/** Record version, question-set version and setup-record schema this build speaks. */
export const RECORD_V = 1;
export const QS = 1;
export const SETUP_SCHEMA = "setup/1";
/** The one line beside "Identify my board" (probe/FINGERPRINT.md §5.2); it links to the explanation. */
export const IDENTIFY_LINK_TEXT = "What identification records";
/** The terms-of-service usage sentence (§5.2). [lawyer] */
export const TOS_SENTENCE =
  "Submitted fingerprints and board configurations may be stored, used to improve detection and published as part of the board library.";
/** The contribution step's required tick box (§5.7); `{operator}` is filled in by the client. [lawyer] */
export const CONTRIBUTION_LICENCE_VERSION = "contribution-licence-1";
export const CONTRIBUTION_LICENCE_TEXT =
  "No personal data is in the photo or the text. I took this photo, and I license it and the text to {operator} under CC0 1.0.";
export const EXPERIMENTAL =
  "Board identification is experimental: it only gets better with real setups, so it often says a board is new.";

/** Matcher constants (probe/FINGERPRINT.md §2.2). A change is a minor version. */
export const K = Object.freeze({
  T_PINS: 0.4, T_DECAY: 0.8, T_UNIT: 0.15, MARGIN_X: 1.5, MARGIN_ADD: 0.1, MIN_LOADED: 4, MIN_DECAY: 6,
  ANSWER_PENALTY: 1.0, MV_DIFF: 3, W_DECAY: 0.5, W_I2C: 0.3, W_USB: 0.1, W_STRAP: 0.05,
  Q_MIN_GAIN: 0.2, Q_MAX: 3, Q_MAX_OPTIONS: 8, Q_TAU: 0.2, MAX_CANDIDATES: 10, RECORD_MAX_BYTES: 1536,
});

export const CHIPS = ["ESP32", "ESP32-S2", "ESP32-S3", "ESP32-C3", "ESP32-C5", "ESP32-C6", "ESP32-H2", "ESP32-P4"];
const MEASURED = "FHLAXU";
const CLASSES = "FHLAXUORBN";
const PSRAM_MODES = ["oct", "quad", "hex", "none"];
const PSRAM_SRC = ["efuse", "mr", "none"];
const RECORD_KEYS = ["t", "v", "src", "fw", "chip", "rev", "cores", "pkg", "blk", "strap", "rst", "flash", "psram",
  "con", "usb", "pins", "decay", "i2c"];
const HEX2 = /^[0-9a-f]{2}$/;
const HEX4 = /^[0-9a-f]{4}$/;
const PRINTABLE = /^[\x20-\x7e]*$/;
const PIN_ENTRY = /^(\d{1,2})=([FHLAXUORBN])([01-])([01-])(?::(\d{1,2}|-),(\d{1,2}|-))?$/;
const DECAY_ENTRY = /^(\d{1,2})=([bsvhd])([umn])([umn])$/;

/** floor(x * 1e6 + 0.5) / 1e6: the one rounding both implementations use. */
export const r6 = (x) => Math.floor(x * 1e6 + 0.5) / 1e6;
const isInt = (x) => typeof x === "number" && Number.isInteger(x);
const isObj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const intOrNull = (x, lo, hi) => x === null || (isInt(x) && x >= lo && x <= hi);

// ---------------------------------------------------------------------------------------------- the record

/**
 * Record compatibility (v1): fields may only be added within v1, and every added field is optional. A reader
 * ignores a field it does not know and reports it as a warning, never an error; anything else is v2, which a v1
 * reader refuses. -> {errors, warnings}, `field:code` strings in a fixed order.
 */
export function checkRecord(r) {
  const e = [];
  if (!isObj(r)) return { errors: ["record:type"], warnings: [] };
  const w = unknownKeys(r);
  if ("t" in r && r.t !== "fp") e.push("t:value");
  if (r.v !== RECORD_V) e.push("v:version");
  if (!["probe", "panel"].includes(r.src)) e.push("src:value");
  if (typeof r.fw !== "string" || r.fw.length < 1 || r.fw.length > 40 || !PRINTABLE.test(r.fw)) e.push("fw:value");
  if (!CHIPS.includes(r.chip)) e.push("chip:value");
  if (!isInt(r.rev) || r.rev < 0 || r.rev > 9999) e.push("rev:value");
  if ("cores" in r && !intOrNull(r.cores, 1, 8)) e.push("cores:value");
  for (const k of ["pkg", "blk", "strap", "rst"]) if (k in r && !intOrNull(r[k], 0, 0xffffffff)) e.push(`${k}:value`);
  if (!isObj(r.flash)) e.push("flash:type");
  else {
    const f = r.flash;
    if (typeof f.mb !== "number" || !(f.mb > 0) || f.mb > 256) e.push("flash.mb:value");
    if ("mfr" in f && f.mfr !== null && !(typeof f.mfr === "string" && HEX2.test(f.mfr))) e.push("flash.mfr:value");
    if ("dev" in f && f.dev !== null && !(typeof f.dev === "string" && HEX4.test(f.dev))) e.push("flash.dev:value");
  }
  if ("psram" in r) {
    const p = r.psram;
    if (!isObj(p)) e.push("psram:type");
    else {
      if ("mb" in p && p.mb !== null && !(typeof p.mb === "number" && p.mb >= 0 && p.mb <= 256)) e.push("psram.mb:value");
      if ("mode" in p && p.mode !== null && !PSRAM_MODES.includes(p.mode)) e.push("psram.mode:value");
      if ("vid" in p && p.vid !== null && !(typeof p.vid === "string" && HEX2.test(p.vid))) e.push("psram.vid:value");
      if (!PSRAM_SRC.includes(p.src)) e.push("psram.src:value");
    }
  }
  if ("con" in r) {
    const c = r.con;
    if (!isObj(c)) e.push("con:type");
    else {
      for (const k of ["u0", "usj"]) if (k in c && typeof c[k] !== "boolean") e.push(`con.${k}:value`);
    }
  }
  if ("usb" in r) {
    const u = r.usb;
    if (!isObj(u)) e.push("usb:type");
    else {
      for (const k of ["vid", "pid"]) if (!(isInt(u[k]) && u[k] >= 0 && u[k] <= 0xffff)) e.push(`usb.${k}:value`);
    }
  }
  if ("pins" in r && parsePins(r.pins) === null) e.push("pins:syntax");
  if ("decay" in r && parseDecay(r.decay) === null) e.push("decay:syntax");
  if ("i2c" in r && parseI2c(r.i2c) === null) e.push("i2c:syntax");
  if (e.length === 0 && serialise(r).length > K.RECORD_MAX_BYTES) e.push("record:size");
  return { errors: e, warnings: w };
}

/** The errors of checkRecord(): empty means a v1 reader accepts the record. */
export const validateRecord = (r) => checkRecord(r).errors;

const NESTED = { flash: ["mb", "mfr", "dev"], psram: ["mb", "mode", "vid", "src"], con: ["u0", "usj"], usb: ["vid", "pid"] };
const I2C_KEYS = ["sda", "scl", "a", "id", "src"];

/** Unknown keys at the top, in the nested objects and in i2c entries, as `path:unknown`, sorted and unique. */
function unknownKeys(r) {
  const w = new Set();
  for (const k of Object.keys(r)) if (!RECORD_KEYS.includes(k)) w.add(`${k}:unknown`);
  for (const [n, keys] of Object.entries(NESTED)) {
    if (isObj(r[n])) for (const k of Object.keys(r[n])) if (!keys.includes(k)) w.add(`${n}.${k}:unknown`);
  }
  if (Array.isArray(r.i2c)) for (const p of r.i2c) if (isObj(p)) for (const k of Object.keys(p)) if (!I2C_KEYS.includes(k)) w.add(`i2c.${k}:unknown`);
  return [...w].sort();
}

/** The record with only the fields this version knows, in their order: what is stored and sent on. */
export function knownRecord(r) {
  const o = {};
  for (const k of RECORD_KEYS) {
    if (!(k in r)) continue;
    if (k in NESTED && isObj(r[k])) {
      o[k] = {};
      for (const n of NESTED[k]) if (n in r[k]) o[k][n] = r[k][n];
    } else if (k === "i2c" && Array.isArray(r.i2c)) {
      o.i2c = r.i2c.map((p) => Object.fromEntries(I2C_KEYS.filter((n) => n in p).map((n) => [n, p[n]])));
    } else o[k] = r[k];
  }
  return o;
}

/** Compact JSON as the firmware writes it; the size budget is measured on this. */
export const serialise = (r) => JSON.stringify(r);

function ascending(keys) {
  for (let i = 1; i < keys.length; i++) if (keys[i] <= keys[i - 1]) return false;
  return true;
}

/** `pins` string -> {gpio: {c, up, dn, mvu, mvd}} with string keys in ascending GPIO order, or null. */
export function parsePins(s) {
  if (typeof s !== "string" || s.length === 0) return null;
  const out = {};
  const gs = [];
  for (const part of s.split(" ")) {
    const m = PIN_ENTRY.exec(part);
    if (!m) return null;
    const g = Number(m[1]);
    if (g > 63) return null;
    gs.push(g);
    const mv = (x) => (x === undefined || x === "-" ? null : Number(x));
    const mvu = mv(m[5]), mvd = mv(m[6]);
    if ((mvu !== null && mvu > 31) || (mvd !== null && mvd > 31)) return null;
    const bit = (x) => (x === "-" ? null : Number(x));
    out[String(g)] = { c: m[2], up: bit(m[3]), dn: bit(m[4]), mvu, mvd };
  }
  return ascending(gs) ? out : null;
}

/** `decay` string -> {gpio: "bmn"}, or null. */
export function parseDecay(s) {
  if (typeof s !== "string" || s.length === 0) return null;
  const out = {};
  const gs = [];
  for (const part of s.split(" ")) {
    const m = DECAY_ENTRY.exec(part);
    if (!m) return null;
    const g = Number(m[1]);
    if (g > 63) return null;
    gs.push(g);
    out[String(g)] = m[2] + m[3] + m[4];
  }
  return ascending(gs) ? out : null;
}

/** `i2c` array -> normalised copy, or null. */
export function parseI2c(a) {
  if (!Array.isArray(a) || a.length > 16) return null;
  const out = [];
  for (const p of a) {
    if (!isObj(p)) return null;
    if (!isInt(p.sda) || !isInt(p.scl) || p.sda < 0 || p.sda > 63 || p.scl < 0 || p.scl > 63) return null;
    if (!Array.isArray(p.a) || p.a.length > 32 || !p.a.every((x) => typeof x === "string" && HEX2.test(x))) return null;
    if (!ascending(p.a)) return null;
    const id = p.id === undefined ? {} : p.id;
    if (!isObj(id)) return null;
    for (const [k, v] of Object.entries(id)) {
      if (!HEX2.test(k) || !p.a.includes(k) || typeof v !== "string" || v.length < 1 || v.length > 16 || !PRINTABLE.test(v)) return null;
    }
    if ("src" in p && p.src !== "driver") return null;
    const q = { sda: p.sda, scl: p.scl, a: [...p.a], id: {} };
    for (const k of Object.keys(id).sort()) q.id[k] = id[k];
    if (p.src) q.src = p.src;
    out.push(q);
  }
  return out;
}

/**
 * A console line (any prefix before the JSON), a JSON text or an object -> {ok, errors, record}.
 * `record` is the normalised form the matcher reads: `pins`, `decay` parsed, absent optional fields null.
 */
export function parseRecord(input) {
  let obj = input;
  if (typeof input === "string") {
    const at = input.indexOf('{"t":"fp"');
    const from = at >= 0 ? at : input.indexOf("{");
    if (from < 0) return { ok: false, errors: ["record:json"], warnings: [], record: null };
    try {
      obj = JSON.parse(input.slice(from).trim());
    } catch {
      return { ok: false, errors: ["record:json"], warnings: [], record: null };
    }
  }
  const { errors, warnings } = checkRecord(obj);
  if (errors.length) return { ok: false, errors, warnings, record: null };
  return { ok: true, errors: [], warnings, record: normalise(obj) };
}

function normalise(r) {
  const n = {
    v: r.v, src: r.src, fw: r.fw, chip: r.chip, rev: r.rev,
    cores: r.cores ?? null, pkg: r.pkg ?? null, blk: r.blk ?? null, strap: r.strap ?? null, rst: r.rst ?? null,
    flash: { mb: r.flash.mb, mfr: r.flash.mfr ?? null, dev: r.flash.dev ?? null },
    psram: r.psram ? { mb: r.psram.mb ?? null, mode: r.psram.mode ?? null, vid: r.psram.vid ?? null, src: r.psram.src } : null,
    con: r.con ? { u0: r.con.u0 ?? null, usj: r.con.usj ?? null } : null,
    usb: r.usb ? { vid: r.usb.vid, pid: r.usb.pid } : null,
    pins: "pins" in r ? parsePins(r.pins) : null,
    decay: "decay" in r ? parseDecay(r.decay) : null,
    i2c: "i2c" in r ? parseI2c(r.i2c) : null,
  };
  return n;
}

// ---------------------------------------------------------------------------------------------- the distance

const loaded = (c) => c !== "F";
const soft = (c) => (c === "U" ? "X" : c);

/**
 * PCB distance between two normalised records (probe/FINGERPRINT.md §2.1). Capacity is not in it.
 * -> {d, pins, decay, i2c, board, loaded, compared, decayCompared}; d is Infinity across chip families.
 */
export function distance(a, b) {
  if (a.chip !== b.chip) {
    return { d: Infinity, pins: 0, decay: 0, i2c: 0, board: 0, loaded: 0, compared: 0, decayCompared: false };
  }
  const pa = a.pins || {}, pb = b.pins || {};
  const G = Object.keys(pa).filter((g) => MEASURED.includes(pa[g].c) && pb[g] && MEASURED.includes(pb[g].c))
    .sort((x, y) => Number(x) - Number(y));
  let cost = 0, nload = 0;
  for (const g of G) {
    const x = soft(pa[g].c), y = soft(pb[g].c);
    if (loaded(x) || loaded(y)) nload += 1;
    if (x === y) {
      if ((x === "A" || x === "X") && pa[g].mvu !== null && pb[g].mvu !== null && Math.abs(pa[g].mvu - pb[g].mvu) >= K.MV_DIFF) cost += 0.5;
    } else if (x === "X" || y === "X") cost += 0.5;
    else if (x === "F" || y === "F") cost += 1;
    else cost += 0.5;
  }
  const pins = cost / Math.max(1, nload);
  let decay = 0, decayCompared = false;
  if (a.decay && b.decay) {
    const D = G.filter((g) => g in a.decay && g in b.decay);
    if (D.length >= K.MIN_DECAY) {
      decayCompared = true;
      decay = (K.W_DECAY * D.filter((g) => a.decay[g] !== b.decay[g]).length) / D.length;
    }
  }
  let i2c = 0;
  if (a.i2c && b.i2c) {
    const pairs = new Map(b.i2c.map((p) => [`${p.sda}/${p.scl}`, p]));
    const A = new Set(), B = new Set();
    for (const p of a.i2c) {
      const q = pairs.get(`${p.sda}/${p.scl}`);
      if (!q) continue;
      const tok = (x, own, other) => (x in own.id && x in other.id ? `${p.sda}/${p.scl}/${x}:${own.id[x]}` : `${p.sda}/${p.scl}/${x}`);
      for (const x of p.a) A.add(tok(x, p, q));
      for (const x of q.a) B.add(tok(x, q, p));
    }
    const union = new Set([...A, ...B]);
    if (union.size) {
      let diff = 0;
      for (const t of union) if (A.has(t) !== B.has(t)) diff += 1;
      i2c = (K.W_I2C * diff) / union.size;
    }
  }
  let board = 0;
  if (a.usb && b.usb && a.usb.vid !== b.usb.vid) board += K.W_USB;
  if (a.strap !== null && b.strap !== null && a.strap !== b.strap) board += K.W_STRAP;
  return {
    d: r6(pins + decay + i2c + board), pins: r6(pins), decay: r6(decay), i2c: r6(i2c), board: r6(board),
    loaded: nload, compared: G.length, decayCompared,
  };
}

/** Module variant: same / other / unknown, from flash size, PSRAM size and PSRAM mode known on both. */
export function variant(a, b) {
  const pairs = [[a.flash.mb, b.flash.mb], [a.psram?.mb ?? null, b.psram?.mb ?? null], [a.psram?.mode ?? null, b.psram?.mode ?? null]]
    .filter(([x, y]) => x !== null && y !== null);
  if (!pairs.length) return "unknown";
  return pairs.every(([x, y]) => x === y) ? "same" : "other";
}

// ---------------------------------------------------------------------------------------------- the library

/** A library JSON object -> {ok, errors, library}. Samples are parsed records; a bad sample is an error, never skipped. */
export function loadLibrary(json) {
  const errors = [];
  if (!isObj(json) || json.format !== "board-fingerprint-library" || json.v !== 1) {
    return { ok: false, errors: ["library:format"], library: null };
  }
  const boards = {};
  for (const id of Object.keys(json.boards || {}).sort()) {
    boards[id] = { samples: [] };
    for (const s of json.boards[id].samples || []) {
      const p = parseRecord(s.fp);
      if (!p.ok) {
        errors.push(`${id}/${s.sample}:${p.errors.join(",")}`);
        continue;
      }
      boards[id].samples.push({ sample: s.sample, unit: s.unit, prov: s.prov, fp: p.record });
    }
  }
  const catalogue = {};
  for (const c of json.catalogue || []) catalogue[c.id] = c;
  return {
    ok: errors.length === 0, errors,
    library: { version: json.version, sha256: json.sha256 ?? null, boards, catalogue },
  };
}

// ---------------------------------------------------------------------------------------------- setup questions

const DIAG = [["lt2", 0, 2], ["2to3", 2, 3], ["3to4", 3, 4], ["4to5", 4, 5], ["5to6", 5, 6], ["6to8", 6, 8], ["gt8", 8, 1000]];

/** The question set (qs 1). `pdk`: estimated share of people who cannot answer. Ids are a contract. */
export const QUESTIONS = Object.freeze([
  { id: "shape", text: "What shape is the screen?", answers: ["rect", "square", "round"], pdk: 0.02 },
  { id: "tech", text: "What kind of screen is it?", answers: ["epaper", "colour"], pdk: 0.05 },
  { id: "touch", text: "Does the screen react to touch?", answers: ["yes", "no"], pdk: 0.1 },
  { id: "diagonal", text: "How big is the screen, corner to corner?", answers: DIAG.map((x) => x[0]), pdk: 0.3 },
  { id: "resolution", text: "What resolution is the screen?", answers: null, pdk: 0.9 },
]);
export const ANSWER_TEXT = Object.freeze({
  rect: "Rectangular", square: "Square", round: "Round", epaper: "E-paper (keeps its picture without power)",
  colour: "A lit colour screen", yes: "Yes", no: "No", lt2: "Under 2 in", "2to3": "2 to 3 in", "3to4": "3 to 4 in",
  "4to5": "4 to 5 in", "5to6": "5 to 6 in", "6to8": "6 to 8 in", gt8: "Over 8 in", dont_know: "Don't know",
});

/** A candidate's answer to a question from its catalogue attributes, or null when unknown. */
export function outcome(qid, attrs) {
  if (!attrs) return null;
  if (qid === "shape") return attrs.shape ?? null;
  if (qid === "tech") return attrs.tech ?? null;
  if (qid === "touch") return attrs.touch === true ? "yes" : attrs.touch === false ? "no" : null;
  if (qid === "diagonal") {
    if (typeof attrs.diag_in !== "number") return null;
    for (const [id, lo, hi] of DIAG) if (attrs.diag_in >= lo && attrs.diag_in < hi) return id;
    return null;
  }
  if (qid === "resolution") return attrs.res ?? null;
  return null;
}

/** Whether an answer contradicts a candidate's known attribute (diagonal tolerates 0.2 in past the bucket). */
export function contradicts(qid, answer, attrs) {
  if (answer === "dont_know" || answer === null || answer === undefined) return false;
  const o = outcome(qid, attrs);
  if (o === null) return false;
  if (qid === "diagonal") {
    const b = DIAG.find((x) => x[0] === answer);
    if (!b) return false;
    return !(attrs.diag_in >= b[1] - 0.2 && attrs.diag_in < b[2] + 0.2);
  }
  return o !== answer;
}

const entropy = (ws) => {
  const t = ws.reduce((s, w) => s + w, 0);
  let h = 0;
  for (const w of ws) if (w > 0) h -= (w / t) * Math.log2(w / t);
  return h;
};

/** The answers a question offers over a candidate pool (resolution: the pool's own), always ending in dont_know. */
function answersFor(q, pool) {
  if (q.answers) return q.answers;
  const seen = [];
  for (const c of pool) {
    const o = outcome(q.id, c.attrs);
    if (o !== null && !seen.includes(o)) seen.push(o);
  }
  return seen.length > K.Q_MAX_OPTIONS ? [] : seen.sort();
}

/** Expected information gain of a question over a weighted pool [{attrs, w}], in bits, rounded to 6 decimals. */
export function gain(q, pool) {
  const answers = answersFor(q, pool);
  if (answers.length < 2) return 0;
  const W = pool.reduce((s, c) => s + c.w, 0);
  if (!(W > 0)) return 0;
  const H = entropy(pool.map((c) => c.w));
  let cond = 0;
  for (const a of answers) {
    const ws = pool.map((c) => {
      const o = outcome(q.id, c.attrs);
      return o === null ? c.w / answers.length : o === a ? c.w : 0;
    });
    const pa = ws.reduce((s, w) => s + w, 0) / W;
    if (pa > 0) cond += pa * entropy(ws);
  }
  return r6(H - cond);
}

/**
 * The question to ask next, or null: the highest gain × (1 − pdk) over questions not yet asked, if ≥ Q_MIN_GAIN
 * and fewer than Q_MAX were asked. `pool` is a match result's `pool`.
 */
export function chooseQuestion(pool, asked = []) {
  if (!pool || pool.length < 2 || asked.length >= K.Q_MAX) return null;
  let best = null;
  for (const q of QUESTIONS) {
    if (asked.includes(q.id)) continue;
    const g = r6(gain(q, pool) * (1 - q.pdk));
    if (g >= K.Q_MIN_GAIN && (best === null || g > best.gain)) {
      best = { id: q.id, text: q.text, answers: [...answersFor(q, pool), "dont_know"], gain: g };
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------- the matcher

/**
 * Match a normalised record against a loaded library (probe/FINGERPRINT.md §2.2-2.3, §4).
 * opts: {answers: {qid: answer}, asked: [qid], can: ["decay","i2c"]} — `can` is what this client may still collect.
 */
export function match(record, library, opts = {}) {
  const answers = opts.answers || {};
  const asked = opts.asked || Object.keys(answers);
  const can = (opts.can || ["decay", "i2c"]).filter((s) => record[s] === null);
  const cat = library.catalogue || {};
  const penalty = (id) => {
    let p = 0;
    for (const q of QUESTIONS) if (contradicts(q.id, answers[q.id], cat[id]?.attrs)) p += K.ANSWER_PENALTY;
    return p;
  };
  const base = { matcher: VERSION, qs: QS, v: RECORD_V, library: library.version ?? null };
  const cands = [];
  let chipKnown = false;
  for (const id of Object.keys(library.boards).sort()) {
    let best = null;
    for (const s of library.boards[id].samples) {
      if (s.fp.chip !== record.chip || !s.fp.pins) continue;
      chipKnown = true;
      if (!record.pins) continue;
      const c = distance(record, s.fp);
      if (best === null || c.d < best.c.d) best = { c, s };
    }
    if (!best) continue;
    const p = penalty(id);
    cands.push({
      board: id, d: r6(best.c.d + p), pcb: best.c.d, penalty: p, loaded: best.c.loaded, decay: best.c.decayCompared,
      variant: variant(record, best.s.fp), sample: best.s.sample,
    });
  }
  cands.sort((x, y) => x.d - y.d || (x.board < y.board ? -1 : 1));
  const top = cands.slice(0, K.MAX_CANDIDATES);
  const done = (decision, extra, next) => {
    const pool = questionPool(record, library, cands, decision, extra.group || []);
    let n = next;
    let question = null;
    if (n === "questions") {
      question = chooseQuestion(pool, asked);
      if (!question) n = null;
    }
    return { ...base, decision, ...extra, candidates: top, next: n, question, pool };
  };
  const collect = (fallback) => (can.includes("decay") ? "decay" : fallback);
  if (!record.pins) return done("insufficient", { reason: "pins", best: null }, "pins");
  if (!chipKnown) return done("new", { reason: "chip", best: null }, "questions");
  const b = cands[0];
  if (b.loaded < K.MIN_LOADED) return done("insufficient", { reason: "evidence", best: b.board }, collect("questions"));
  const T = b.decay ? K.T_DECAY : K.T_PINS;
  if (b.d >= T) {
    const more = b.d < K.T_DECAY && can.includes("decay");
    return done("new", { reason: "distance", best: b.board }, more ? "decay" : "questions");
  }
  const lim = Math.max(K.MARGIN_X * b.d, b.d + K.MARGIN_ADD);
  const group = cands.filter((c) => c.d < lim).map((c) => c.board);
  if (group.length > 1) {
    const next = can.includes("decay") ? "decay" : can.includes("i2c") ? "i2c" : "questions";
    return done("ambiguous", { best: b.board, group }, next);
  }
  return done("match", { best: b.board, d: b.d, unit: b.d < K.T_UNIT ? "seen" : "new", variant: b.variant }, null);
}

/**
 * Weighted candidates for questions: an ambiguous group, else (insufficient) the boards within T_DECAY when two or
 * more are, else the catalogue entries of the record's chip. A confident match asks nothing.
 */
function questionPool(record, library, cands, decision, group) {
  if (decision === "match") return [];
  const cat = library.catalogue || {};
  const weigh = (cs) => cs.map((c) => ({ id: c.board, attrs: cat[c.board]?.attrs ?? null, w: Math.exp(-c.d / K.Q_TAU) }));
  if (decision === "ambiguous") return weigh(cands.filter((c) => group.includes(c.board)));
  if (decision === "insufficient") {
    const inPlay = cands.filter((c) => c.d < K.T_DECAY);
    if (inPlay.length >= 2) return weigh(inPlay);
  }
  return Object.keys(cat).sort().filter((id) => cat[id].chip === record.chip)
    .map((id) => ({ id, attrs: cat[id].attrs ?? null, w: 1 }));
}

// ---------------------------------------------------------------------------------------------- labels

const chars = (...cs) => cs.map((c) => (Array.isArray(c) ? String.fromCharCode(c[0]) + "-" + String.fromCharCode(c[1]) : String.fromCharCode(c))).join("");
// Whitespace and control characters by code point, the same sets as the Python twin (no \s: the two languages differ).
const WS = new RegExp("[" + chars(0x20, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0xa0, [0x2000, 0x200a], 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff) + "]+", "g");
const CONTROL = new RegExp("[" + chars([0x00, 0x1f], [0x7f, 0x9f], 0x3c, 0x3e) + "]", "g");
const LINKISH = /(https?:\/\/|www\.|[^\s@]+@[^\s@]+\.[^\s@]+|\.[a-z]{2,}\/)/i;

/** Brand or model as typed -> a safe short string, or null (empty, a URL or an e-mail address). */
export function normaliseLabel(s) {
  if (typeof s !== "string") return null;
  const t = Array.from(s.replace(CONTROL, "").replace(WS, " ").trim()).slice(0, 64).join("").trim();
  if (!t || LINKISH.test(t)) return null;
  return t;
}

/** Suggestions for the brand and model fields from the catalogue entries of the candidates, in candidate order. */
export function suggestLabels(boardIds, library) {
  const cat = library.catalogue || {};
  const brands = [], models = [];
  for (const id of boardIds) {
    const c = cat[id];
    if (!c) continue;
    if (c.vendor && !brands.includes(c.vendor)) brands.push(c.vendor);
    if (c.name || c.sku) models.push({ board: id, name: c.name ?? null, sku: c.sku ?? null });
  }
  return { brands, models };
}

// ---------------------------------------------------------------------------------------------- the setup record

const SECRET_TOKENS = new Set(["wifi", "ssid", "pass", "password", "passwd", "psk", "secret", "token", "key", "apikey",
  "api", "ota", "mqtt", "broker", "host", "hostname", "ip", "mac", "user", "username", "email", "url", "nvs", "cert", "auth"]);
const IMPORT_FORMATS = ["esphome", "openhasp", "tft_espi", "platformio", "tasmota"];
const HOWS = ["accepted", "picked", "imported", "none"];
const STAGES = ["connect", "detect", "questions", "flash", "setup", "wifi", "screen", "other"];

/** Whether an object key names something secret-like (tokens of the key, camelCase and separators split). */
export function secretKey(k) {
  return String(k).replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).some((t) => SECRET_TOKENS.has(t));
}

/** A board configuration with secret-like keys dropped at any depth; strings cut to 128, depth 8, arrays 256. */
export function scrubConfig(x, depth = 0) {
  if (depth > 8) return null;
  if (typeof x === "string") return x.slice(0, 128);
  if (typeof x === "number") return Number.isFinite(x) ? x : null;
  if (typeof x === "boolean" || x === null) return x;
  if (Array.isArray(x)) return x.slice(0, 256).map((v) => scrubConfig(v, depth + 1));
  if (isObj(x)) {
    const o = {};
    for (const k of Object.keys(x).sort()) if (!secretKey(k)) o[k] = scrubConfig(x[k], depth + 1);
    return o;
  }
  return null;
}

const str = (x, n) => (typeof x === "string" && PRINTABLE.test(x) ? x.slice(0, n) : null);
const ms = (x) => (isInt(x) && x >= 0 && x <= 86400000 ? x : null);
const boardId = (x) => (typeof x === "string" && /^[a-z0-9:_.-]{1,64}$/.test(x) ? x : null);

/**
 * The identify session's setup-record body (`schema: setup/1`) by allowlist: anything not named here is dropped,
 * never passed on. in: {client:{kind, version, instance}, record, result, asked, answers, outcome, import, versions,
 * timing}. `client.instance` is for rate limits only: the service drops it before storing.
 * -> {ok, errors, payload}. The record must validate; a forbidden field anywhere is simply not copied.
 */
export function buildSetupPayload(input) {
  const errors = [];
  const i = isObj(input) ? input : {};
  const p = { schema: SETUP_SCHEMA, qs: QS };
  const cl = isObj(i.client) ? i.client : {};
  p.client = {
    kind: ["page", "ha"].includes(cl.kind) ? cl.kind : null, version: str(cl.version, 40),
    instance: typeof cl.instance === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(cl.instance) ? cl.instance : null,
  };
  if (p.client.kind === null) errors.push("client.kind:value");
  if ("record" in i) {
    const errs = validateRecord(i.record);
    if (errs.length) errors.push(...errs.map((e) => `record.${e}`));
    else p.record = JSON.parse(serialise(knownRecord(i.record)));
  } else errors.push("record:missing");
  if (isObj(i.result)) {
    const r = i.result;
    p.detection = {
      matcher: str(r.matcher, 20), library: str(r.library, 40),
      decision: ["match", "ambiguous", "new", "insufficient"].includes(r.decision) ? r.decision : null,
      best: boardId(r.best),
      candidates: (Array.isArray(r.candidates) ? r.candidates : []).slice(0, 5)
        .map((c) => ({ board: boardId(c?.board), d: typeof c?.d === "number" && Number.isFinite(c.d) ? r6(c.d) : null,
          variant: ["same", "other", "unknown"].includes(c?.variant) ? c.variant : null })),
    };
  }
  p.asked = (Array.isArray(i.asked) ? i.asked : []).filter((q) => QUESTIONS.some((x) => x.id === q)).slice(0, K.Q_MAX + 2);
  p.answers = {};
  if (isObj(i.answers)) {
    for (const q of QUESTIONS) {
      const a = i.answers[q.id];
      if (typeof a === "string" && (a === "dont_know" || (q.answers ? q.answers.includes(a) : /^\d{2,5}x\d{2,5}$/.test(a)))) p.answers[q.id] = a;
    }
  }
  if (isObj(i.outcome)) {
    const o = i.outcome;
    const cf = isObj(o.confirmed) ? o.confirmed : {};
    p.outcome = {
      confirmed: { board: boardId(cf.board), variant: ["same", "other", "unknown"].includes(cf.variant) ? cf.variant : null,
        how: HOWS.includes(cf.how) ? cf.how : null },
      success: typeof o.success === "boolean" ? o.success : null,
      failed_stage: o.success === false && STAGES.includes(o.failed_stage) ? o.failed_stage : null,
    };
  }
  if (isObj(i.import)) {
    const im = i.import;
    let board = isObj(im.board) ? scrubConfig(im.board) : null;
    if (board !== null && JSON.stringify(board).length > 8192) board = null;
    p.import = {
      format: IMPORT_FORMATS.includes(im.format) ? im.format : null, importer: str(im.importer, 40), board,
      unmapped: Array.isArray(im.unmapped) ? im.unmapped.length : isInt(im.unmapped) ? im.unmapped : null,
      warnings: Array.isArray(im.warnings) ? im.warnings.length : isInt(im.warnings) ? im.warnings : null,
    };
  }
  if (isObj(i.versions)) {
    p.versions = {};
    for (const k of ["page", "probe", "panel", "library", "ha"]) if (str(i.versions[k], 40) !== null) p.versions[k] = str(i.versions[k], 40);
  }
  if (isObj(i.timing)) {
    p.timing = {};
    for (const k of STAGES) if (ms(i.timing[k]) !== null) p.timing[k] = ms(i.timing[k]);
  }
  return { ok: errors.length === 0, errors, payload: p };
}

/** The brand/model update body: `{label: {brand, model}}`, or `{label: null}` for skip. */
export function buildLabel(brand, model) {
  const b = normaliseLabel(brand), m = normaliseLabel(model);
  return { label: b === null && m === null ? null : { brand: b, model: m } };
}

// ---------------------------------------------------------------------------------------------- the contribution

export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const PHOTO_MAX_BYTES = 10 * 1024 * 1024;
export const PHOTO_MAX_SIDE = 8000;
const SHOP_URL = /^https:\/\/([a-z0-9-]+\.)+[a-z]{2,63}(:[0-9]{1,5})?(\/[^\s<>"'\\]*)?$/i;

/** The raw text as stored beside its normalised form: only when non-empty, cut to 128 code points. */
const raw128 = (s) => (typeof s === "string" && s.trim() ? Array.from(s).slice(0, 128).join("") : null);

/**
 * The optional contribution (probe/FINGERPRINT.md §5.7) -> {ok, errors, meta}. `meta` is null when nothing was
 * given (skip). Any content needs the current licence version accepted. The photo's bytes travel separately; only its
 * declared type and size are checked here, the service re-encodes it.
 * in: {maker, model, shop_url, licence:{version, accepted}, photo:{type, bytes}}
 */
export function buildContribution(input) {
  const i = isObj(input) ? input : {};
  const errors = [];
  const maker = normaliseLabel(i.maker), model = normaliseLabel(i.model);
  let shop = null;
  if (typeof i.shop_url === "string" && i.shop_url.trim()) {
    const u = i.shop_url.trim();
    if (u.length <= 300 && SHOP_URL.test(u)) shop = u;
    else errors.push("shop_url:value");
  }
  let photo = null;
  if (isObj(i.photo)) {
    if (!PHOTO_TYPES.includes(i.photo.type)) errors.push("photo.type:value");
    if (!(isInt(i.photo.bytes) && i.photo.bytes > 0 && i.photo.bytes <= PHOTO_MAX_BYTES)) errors.push("photo.bytes:value");
    photo = { type: i.photo.type, bytes: i.photo.bytes };
  }
  const any = maker !== null || model !== null || shop !== null || photo !== null;
  if (!any && errors.length === 0) return { ok: true, errors: [], meta: null };
  const lic = isObj(i.licence) ? i.licence : {};
  if (!(lic.accepted === true && lic.version === CONTRIBUTION_LICENCE_VERSION)) errors.push("licence:required");
  const meta = {
    maker, maker_raw: maker === null ? null : raw128(i.maker), model, model_raw: model === null ? null : raw128(i.model),
    shop_url: shop, photo, licence: { version: CONTRIBUTION_LICENCE_VERSION, accepted: lic.accepted === true },
  };
  return { ok: errors.length === 0, errors, meta };
}

// ---------------------------------------------------------------------------------------------- promotion

/** Soft-confirmation weights and the promotion rule (probe/FINGERPRINT.md §5.5); `v` is the rule's version. */
export const PROMOTE = Object.freeze({
  v: 1, W_QR: 1.0, W_DIGITS: 0.5, W_NONE: 0.25, W_FAILED: -1.0, SCORE: 3.0, SESSIONS: 3, DAYS: 2, PER_BOARD: 20,
});

/**
 * One confirmation's weight. c: {success, proof: "qr"|"digits"|"none", plausible, digits_ok}.
 * A failure counts against; a QR scan counts only when it passed the plausibility check.
 */
export function confirmationWeight(c) {
  if (!isObj(c) || c.success !== true) return isObj(c) && c.success === false ? PROMOTE.W_FAILED : 0;
  if (c.proof === "qr") return c.plausible === true ? PROMOTE.W_QR : 0;
  if (c.proof === "digits") return c.digits_ok === true ? PROMOTE.W_DIGITS : 0;
  if (c.proof === "none") return PROMOTE.W_NONE;
  return 0;
}

/**
 * Cluster confirmations per board and say which clusters may enter the library.
 * confirmations: [{id, board, variant, fp (raw record), success, proof, plausible, digits_ok, day, approved}]
 * library: a loaded library (for the `first` and `outlier` flags), or null.
 * -> [{board, rep, fp, variant, score, sessions, days, qr, approved, first, outlier, promotable}] sorted by board, then
 * cluster order. A single confirmation is never promotable without a maintainer's approval.
 */
export function promote(confirmations, library = null) {
  const byBoard = {};
  for (const c of confirmations || []) {
    if (!isObj(c) || typeof c.board !== "string") continue;
    const p = parseRecord(c.fp);
    if (!p.ok || !p.record.pins) continue;
    (byBoard[c.board] ||= []).push({ ...c, rec: p.record, w: confirmationWeight(c) });
  }
  const out = [];
  for (const board of Object.keys(byBoard).sort()) {
    const items = byBoard[board].sort((a, b) => b.w - a.w || (a.day < b.day ? -1 : a.day > b.day ? 1 : 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const clusters = [];
    for (const it of items) {
      const cl = clusters.find((x) => distance(it.rec, x.rep.rec).d < K.T_PINS);
      if (cl) cl.items.push(it);
      else clusters.push({ rep: it, items: [it] });
    }
    const samples = library?.boards?.[board]?.samples.filter((s) => s.fp.pins) || [];
    for (const cl of clusters) {
      const score = r6(cl.items.reduce((s, x) => s + x.w, 0));
      const sessions = new Set(cl.items.filter((x) => x.w > 0).map((x) => x.id)).size;
      const days = new Set(cl.items.filter((x) => x.w > 0).map((x) => x.day)).size;
      const qr = cl.items.filter((x) => x.w === PROMOTE.W_QR).length;
      const approved = cl.items.some((x) => x.approved === true);
      const first = samples.length === 0;
      const outlier = !first && Math.min(...samples.map((s) => distance(cl.rep.rec, s.fp).d)) > 2 * K.T_DECAY;
      const byRule = score >= PROMOTE.SCORE && sessions >= PROMOTE.SESSIONS && days >= PROMOTE.DAYS && qr >= 1 && !outlier;
      out.push({
        board, rep: cl.rep.id, fp: isObj(cl.rep.fp) ? knownRecord(cl.rep.fp) : null, variant: cl.rep.variant ?? null, score, sessions, days, qr,
        approved, first, outlier, promotable: byRule || (approved && qr >= 1),
      });
    }
  }
  return out;
}
