// @lumilang/board-fingerprint: the board fingerprint record (v3, and v2 as stored), its matcher, the setup
// questions, the library loader and the setup payload builder. No dependencies, no DOM, nothing Node-specific.
// python/board_fingerprint.py is its twin; both are held to vectors/*.json. @req HW-34 @req HW-35 @req HW-36 @req HW-38 @req SRV-65

export const VERSION = "0.6.0";
/** Record version, question-set version and setup-record schema this build speaks. */
export const RECORD_V = 4;
/** Record versions this build reads: v2 and v3 are what older firmware and the panel send and what is stored. */
export const RECORD_VERSIONS = [2, 3, 4];
export const QS = 2;
/** Pins a test or an unvetted setup line never drives, per chip: boot straps whose level at reset matters, beyond what the record marks reserved. */
export const RISKY_STRAPS = Object.freeze({ "ESP32-S3": [0, 3, 45, 46], "ESP32-S2": [0, 45, 46], ESP32: [0, 2, 5, 12, 15], "ESP32-C3": [2, 8, 9], "ESP32-C6": [8, 9, 15], "ESP32-P4": [34, 35, 36, 37, 38] });
/** Question-set versions this build reads; qs 1 answers are a subset of qs 2's and mean the same. */
export const QS_READ = [1, 2];
export const SETUP_SCHEMA = "setup/1";
/** The one line beside "Identify my board" (probe/FINGERPRINT.md §5.2); it links to the explanation. */
export const IDENTIFY_LINK_TEXT = "What identification records";
/** The terms-of-service usage sentence (§5.2). [lawyer] */
export const TOS_SENTENCE =
  "Submitted fingerprints and board configurations may be stored, used to improve detection and published as part of the board library.";
/** The contribution step's required tick box (§5.7). CC0 is a dedication: no operator is named. [lawyer] */
export const CONTRIBUTION_LICENCE_VERSION = "contribution-licence-2";
export const CONTRIBUTION_LICENCE_TEXT =
  "No personal data is in the photo or the text. The photo is only used to verify the settings and is deleted afterwards. The text is released under CC0 1.0.";
export const EXPERIMENTAL =
  "Board identification is experimental: it only gets better with real setups, so it often says a board is new.";

/** Matcher constants (probe/FINGERPRINT.md §2.2). A change is a minor version. */
export const K = Object.freeze({
  T_PINS: 0.4, T_DECAY: 0.8, T_UNIT: 0.15, MARGIN_X: 1.5, MARGIN_ADD: 0.1, MIN_LOADED: 4, MIN_DECAY: 6,
  MV_DIFF: 3, W_DECAY: 0.5, W_I2C: 0.3, W_USB: 0.1, W_STRAP: 0.05,
  Q_MIN_GAIN: 0.1, Q_MAX: 4, Q_MAX_OPTIONS: 8, SIZE_SIGMA: 0.29, SIZE_FLOOR: 0.1, SIZE_SNAP: 0.03, SIZE_HARD: 0.1, DRIVE_TOP: 3, MAX_CANDIDATES: 10, RECORD_MAX_BYTES: 3584,
});

export const CHIPS = ["ESP32", "ESP32-S2", "ESP32-S3", "ESP32-C3", "ESP32-C5", "ESP32-C6", "ESP32-H2", "ESP32-P4"];
const MEASURED = "FHLAXU";
const CLASSES = "FHLAXUORBN";
const PSRAM_MODES = ["oct", "quad", "hex", "none"];
const PSRAM_SRC = ["efuse", "mr", "none"];
const RECORD_KEYS = ["t", "v", "src", "fw", "fwk", "build", "chip", "rev", "cores", "cpu_mhz", "pkg", "blk", "strap", "rst", "flash", "psram",
  "con", "usb", "pins", "adc", "temp_dc", "decay", "race", "i2c", "user"];
const DECAY_KEYS = ["sweep", "cap_us", "pull_cap_us", "watch_us", "trials", "order", "scan", "method", "input", "polls",
  "poll_cyc", "floor_cyc", "pins"];
const ADC_KEYS = ["path", "scheme", "atten", "settle_us", "n", "pull_held", "ref"];
const RACE_KEYS = ["n", "pins", "rise", "fall"];
const HEX2 = /^[0-9a-f]{2}$/;
const HEX4 = /^[0-9a-f]{4}$/;
const HEX16 = /^[0-9a-f]{16}$/;
const PRINTABLE = /^[\x20-\x7e]*$/;
const PIN_ENTRY = /^(\d{1,2})=([FHLAXUORBN])([01-])([01-])(?::(\d{1,2}|-),(\d{1,2}|-))?$/;
/** v3: full millivolts under the pull-up, the pull-down and both, and the largest gap between two repeats. */
const PIN_ENTRY_V3 = /^(\d{1,2})=([FHLAXUORBN])([01-])([01-])(?::(\d{1,4}|-),(\d{1,4}|-),(\d{1,4}|-)(?:~(\d{1,4}))?)?$/;
const DECAY_DECLINED = /^(\d{1,2})=dnn$/;
/** A pulled cell `-` and the pull class `-` occur only in a v2 record re-encoded offline (method cfg). */
const DECAY_ENTRY = /^(\d{1,2})=([bsvh-])([umn])([umn])([01-]):(-?\d{1,9}|-),(-?\d{1,9}|-),(-?\d{1,9}),(-?\d{1,9}),(\d{1,6}|-),(\d{1,6}|-),(\d{1,3}|-)(!?)$/;
/** v4 (§1.3): letter-named fields in this order, each written only when measured; a phase that did not cross is absent. */
const DECAY_FIELDS_V4 = [["u", "rpu", 1e9], ["d", "fpd", 1e9], ["r", "rf", 1e9], ["f", "ff", 1e9], ["a", "er", 999999], ["b", "ef", 999999],
  ["s", "sp", 999], ["i", "idle", 1]];
const DECLINED = -3; // the codes a decay cell carries instead of a time: -1 no crossing, -2 could not start, -3 declined

/** floor(x * 1e6 + 0.5) / 1e6: the one rounding both implementations use. */
export const r6 = (x) => Math.floor(x * 1e6 + 0.5) / 1e6;
const isInt = (x) => typeof x === "number" && Number.isInteger(x);
const isObj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const intOrNull = (x, lo, hi) => x === null || (isInt(x) && x >= lo && x <= hi);

// ---------------------------------------------------------------------------------------------- the record

/**
 * Record check: v4, and v3 and v2 as the panel and older firmware send them and as they are stored; any other version is refused. Fields
 * may only be added within a version, and every added field is optional. A reader ignores a field it does not know and
 * reports it as a warning, never an error. -> {errors, warnings}, `field:code` strings in a fixed order.
 */
export function checkRecord(r) {
  const e = [];
  if (!isObj(r)) return { errors: ["record:type"], warnings: [] };
  const w = unknownKeys(r);
  if ("t" in r && r.t !== "fp") e.push("t:value");
  if (!RECORD_VERSIONS.includes(r.v)) e.push("v:version");
  if (!["probe", "panel"].includes(r.src)) e.push("src:value");
  if (typeof r.fw !== "string" || r.fw.length < 1 || r.fw.length > 40 || !PRINTABLE.test(r.fw)) e.push("fw:value");
  if ("fwk" in r && !["probe", "panel"].includes(r.fwk)) e.push("fwk:value");
  if ("build" in r && !(typeof r.build === "string" && HEX16.test(r.build))) e.push("build:value");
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
  if ("pins" in r && parsePins(r.pins, r.v) === null) e.push("pins:syntax");
  if ("adc" in r) e.push(...checkAdc(r));
  if ("cpu_mhz" in r && !(isInt(r.cpu_mhz) && r.cpu_mhz >= 1 && r.cpu_mhz <= 1000)) e.push("cpu_mhz:value");
  if ("decay" in r) e.push(...checkDecay(r));
  else if ("temp_dc" in r) e.push("temp_dc:no_decay");
  if ("race" in r) e.push(...checkRace(r));
  if ("i2c" in r && parseI2c(r.i2c) === null) e.push("i2c:syntax");
  if ("user" in r) {
    if (!isObj(r.user)) e.push("user:type");
    else {
      if (!(isInt(r.user.qs) && r.user.qs >= 1)) e.push("user.qs:value");
      for (const q of USER_QUESTIONS) if (q in r.user && !userAnswerOk(q, r.user[q])) w.push(`user.${q}:value`);
    }
  }
  w.sort();
  if (e.length === 0 && serialise(r).length > K.RECORD_MAX_BYTES) e.push("record:size");
  return { errors: e, warnings: w };
}

/** The errors of checkRecord(): empty means a v1 reader accepts the record. */
export const validateRecord = (r) => checkRecord(r).errors;

const NESTED = {
  flash: ["mb", "mfr", "dev"], psram: ["mb", "mode", "vid", "src"], con: ["u0", "usj"], usb: ["vid", "pid"],
  user: ["qs", "shape", "diagonal", "touch", "tech"], decay: DECAY_KEYS, adc: ADC_KEYS, race: RACE_KEYS,
};

/** A v3 or v4 record's `adc` block (§1.2): how its millivolts were read; path 0 is a v2 record re-encoded offline. */
function checkAdc(r) {
  const a = r.adc;
  if (!(r.v >= 3) || !isObj(a)) return ["adc:type"];
  const e = [];
  if (!(isInt(a.path) && a.path >= 0 && a.path <= 99)) e.push("adc.path:value");
  if (!(Array.isArray(a.scheme) && a.scheme.length === 2 && a.scheme.every((s) => s === null || (typeof s === "string" && s.length <= 40 && PRINTABLE.test(s))))) e.push("adc.scheme:value");
  for (const k of ["atten", "settle_us", "n"]) if (!(isInt(a[k]) && a[k] >= 0 && a[k] <= 1e6)) e.push(`adc.${k}:value`);
  if (![true, false, null].includes(a.pull_held)) e.push("adc.pull_held:value");
  const ref = a.ref;
  const mvOk = (x) => isInt(x) && x >= 0 && x <= 3600;
  if (ref !== null && !(isObj(ref) && isInt(ref.pin) && ref.pin >= 0 && ref.pin <= 63 && mvOk(ref.up) && mvOk(ref.dn) && (ref.both === null || mvOk(ref.both)))) e.push("adc.ref:value");
  if ((ref === null) !== (a.pull_held === null)) e.push("adc.pull_held:ref");
  if (!("pins" in r)) e.push("adc:no_pins");
  return e;
}
/** A record's `race` (§1.6): the raced pins, ascending, and per direction each distinct outcome once. Pins and tallies only. */
function checkRace(r) {
  const race = r.race;
  if (!(r.v >= 3) || !isObj(race)) return ["race:type"];
  const e = [], { n, pins } = race;
  const nOk = isInt(n) && n >= 1 && n <= 64;
  const pinsOk = Array.isArray(pins) && pins.length >= 1 && pins.length <= 64 && pins.every((g) => isInt(g) && g >= 0 && g <= 63) && ascending(pins);
  if (!nOk) e.push("race.n:value");
  if (!pinsOk) e.push("race.pins:value");
  for (const side of ["rise", "fall"]) if (!(nOk && pinsOk && raceOutcomesOk(race[side], n, pins))) e.push(`race.${side}:value`);
  return e;
}

/**
 * Outcomes [repeats, then one array per rank of the pins that flipped in that sample, ascending]: repeats summing to n, each
 * raced pin at most once, a pin that did not flip unlisted, no outcome twice.
 */
function raceOutcomesOk(outcomes, n, pins) {
  if (!Array.isArray(outcomes)) return false;
  const seen = new Set();
  let total = 0;
  for (const outcome of outcomes) {
    if (!Array.isArray(outcome) || !isInt(outcome[0]) || outcome[0] < 1) return false;
    const groups = outcome.slice(1), flat = groups.flat();
    const groupsOk = groups.every((group) => Array.isArray(group) && group.length > 0 && group.every(isInt) && ascending(group));
    if (!groupsOk || flat.some((g) => !pins.includes(g)) || new Set(flat).size !== flat.length) return false;
    const key = JSON.stringify(groups);
    if (seen.has(key)) return false;
    seen.add(key);
    total += outcome[0];
  }
  return total === n;
}
/** The answers a person gave that stay with the fingerprint as attributes (`user`, src user; never firmware). */
const USER_QUESTIONS = ["shape", "diagonal", "touch", "tech"];
const userAnswerOk = (q, a) => answerFits(QUESTIONS.find((x) => x.id === q), a);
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

/** Full millivolts -> the hundreds a v2 record carried (0-31), so the matcher compares both versions alike. */
const hundreds = (mv) => (mv === null ? null : Math.min(31, Math.floor((mv + 50) / 100)));

/**
 * `pins` string -> {gpio: {c, up, dn, mvu, mvd}} with string keys in ascending GPIO order, or null. A v3 entry also
 * carries {mv_up, mv_dn, mv_both, spread} in full mV, and its mvu/mvd are those in hundreds. `v` holds the string to
 * one version's grammar; without it either is read.
 */
export function parsePins(s, v = null) {
  if (typeof s !== "string" || s.length === 0) return null;
  const out = {};
  const gs = [];
  const mv = (x) => (x === undefined || x === "-" ? null : Number(x));
  const bit = (x) => (x === "-" ? null : Number(x));
  for (const part of s.split(" ")) {
    const m2 = v >= 3 ? null : PIN_ENTRY.exec(part), m3 = m2 || v === 2 ? null : PIN_ENTRY_V3.exec(part), m = m2 || m3;
    if (!m) return null;
    const g = Number(m[1]);
    if (g > 63) return null;
    gs.push(g);
    const p = { c: m[2], up: bit(m[3]), dn: bit(m[4]) };
    if (m3) {
      Object.assign(p, { mv_up: mv(m[5]), mv_dn: mv(m[6]), mv_both: mv(m[7]), spread: mv(m[8]) });
      if ([p.mv_up, p.mv_dn, p.mv_both].some((x) => x !== null && x > 3600)) return null;
      Object.assign(p, { mvu: hundreds(p.mv_up), mvd: hundreds(p.mv_dn) });
    } else {
      Object.assign(p, { mvu: mv(m[5]), mvd: mv(m[6]) });
      if ((p.mvu !== null && p.mvu > 31) || (p.mvd !== null && p.mvd > 31)) return null;
    }
    out[String(g)] = p;
  }
  return ascending(gs) ? out : null;
}

/**
 * The external resistance a reading implies (HW-12), the firmware's board_fingerprint_external_pull_ohms(): read under
 * the internal pull-up (`up`) a pin held low has R·V/(top−V) to ground, under the pull-down a pin held high has
 * R·(top−V)/V to the rail; `top` is a free pin's pull-up reading in the same run. -> {ohms, low, high} at the 45k pull and
 * its 30k and 80k ends, rounded half up, -1 within 30 mV of either rail. vectors/external_pull.json is shared.
 */
export function externalPullOhms(millivolts, top, up) {
  if (millivolts < 30 || millivolts > top - 30) return { ohms: -1, low: -1, high: -1 };
  const lower = up ? millivolts : top - millivolts, upper = up ? top - millivolts : millivolts;
  const at = (r) => Math.floor((r * lower + Math.floor(upper / 2)) / upper);
  return { ohms: at(45000), low: at(30000), high: at(80000) };
}

/**
 * `decay.pins` string -> {gpio: {c, idle, rpu, fpd, rf, ff, er, ef, sp, unstable}} with string keys in ascending GPIO
 * order, or null. `c` is the written class (`bmn`), the other fields the raw values (§1.3); a declined pin carries
 * the code -3 in the four cells and null elsewhere. `v` 4 reads the v4 grammar instead (parseDecayPinsV4).
 */
export function parseDecayPins(s, v = 3) {
  if (v === 4) return parseDecayPinsV4(s);
  if (typeof s !== "string" || s.length === 0) return null;
  const out = {};
  const gs = [];
  const num = (x) => (x === "-" ? null : Number(x));
  for (const part of s.split(" ")) {
    const g = Number(/^\d+/.exec(part)?.[0]);
    const m = DECAY_ENTRY.exec(part);
    if (DECAY_DECLINED.test(part)) {
      out[String(g)] = { c: "dnn", idle: null, rpu: DECLINED, fpd: DECLINED, rf: DECLINED, ff: DECLINED, er: null, ef: null, sp: null, unstable: false };
    } else if (m) {
      const cells = [m[6], m[7], m[8], m[9]].map(num);
      if (cells.some((x) => x !== null && x <= DECLINED)) return null; // -3 is the declined pin's alone
      out[String(g)] = { c: m[2] + m[3] + m[4], idle: num(m[5]), rpu: cells[0], fpd: cells[1], rf: cells[2], ff: cells[3],
        er: num(m[10]), ef: num(m[11]), sp: num(m[12]), unstable: m[13] === "!" };
    } else return null;
    if (g > 63) return null;
    gs.push(g);
  }
  return ascending(gs) ? out : null;
}

/**
 * A v4 `decay.pins` string -> {gpio: {rpu, fpd, rf, ff, er, ef, sp, idle, unstable}}, null for a field not written, or
 * null for bad syntax. A pin is written only when one of its four phases crossed; "" is a sweep where none did.
 */
function parseDecayPinsV4(s) {
  if (typeof s !== "string") return null;
  const out = {}, gs = [];
  for (const part of s ? s.split(" ") : []) {
    const m = /^(\d{1,2})=((?:[a-z]\d{1,9})+)(!?)$/.exec(part);
    if (!m || Number(m[1]) > 63) return null;
    const p = { rpu: null, fpd: null, rf: null, ff: null, er: null, ef: null, sp: null, idle: null, unstable: m[3] === "!" };
    let at = 0;
    for (const [, letter, digits] of m[2].matchAll(/([a-z])(\d+)/g)) {
      const index = DECAY_FIELDS_V4.findIndex(([name]) => name === letter);
      if (index < at || Number(digits) > DECAY_FIELDS_V4[index][2]) return null;
      p[DECAY_FIELDS_V4[index][1]] = Number(digits);
      at = index + 1;
    }
    if ([p.rpu, p.fpd, p.rf, p.ff].every((x) => x === null)) return null;
    gs.push(Number(m[1]));
    out[m[1]] = p;
  }
  return ascending(gs) ? out : null;
}

/**
 * The pins a decay sweep and the pin race take, ascending: GPIO 0-48 listed in `pins` and not reserved, owned or busy, and
 * for the quick sweep not held. The one rule: a pin it names that a v4 `decay.pins` leaves out did not cross. A record taken while a
 * panel is driven (pins B) may carry the session's decay: its written pins stand, and a busy pin left out is not known.
 */
export function decayEligible(record, sweep = record?.decay?.sweep ?? "quick") {
  const pins = parsePins(record?.pins, record?.v === 2 ? 2 : 3) ?? {};
  return Object.entries(pins).filter(([g, p]) => Number(g) <= 48 && !"ORB".includes(p.c) && !(sweep === "quick" && "HL".includes(p.c))).map(([g]) => Number(g));
}

/** A record's decay classes {gpio: "bmn"}: v4 from the phases written over decayEligible, absent read as no crossing; v2/v3 as decayClasses. */
export function decayClass(record) {
  const d = record.decay;
  if (record.v !== 4) return decayClasses(d, record.chip);
  const written = parseDecayPins(d.pins, 4) ?? {}, scan = { cap_us: d.cap_us, trials: 1, pins: {} };
  const cell = (x) => (x === null ? -1 : x);
  for (const g of [...new Set([...decayEligible(record), ...Object.keys(written).map(Number)])].sort((a, b) => a - b)) {
    const p = written[String(g)] ?? { rpu: null, fpd: null, rf: null, ff: null };
    scan.pins[String(g)] = { seq: 0, state: "", tr: [[cell(p.rpu), cell(p.fpd), cell(p.rf), cell(p.ff)]] };
  }
  return deriveDecay(scan, record.chip, { padGroups: false });
}

/** The held direction a pin's codes show: H (pulled rise -2, pulled fall -1), L (-1, -2), else "-". */
export const heldDirection = (p) => (p.rpu === -2 && p.fpd === -1 ? "H" : p.rpu === -1 && p.fpd === -2 ? "L" : "-");

/**
 * The sweep's classes per pin, {gpio: "bmn"}, derived from the raw values with the sweep's own ceiling, as the probe does.
 * A v3 sweep (it names its `method`) has one median; v2's gpio_config timing split the S3 into pad groups.
 */
export function decayClasses(decay, chip) {
  const pins = parseDecayPins(decay.pins);
  const scan = { cap_us: decay.cap_us, trials: 1, pins: {} };
  for (const [g, p] of Object.entries(pins)) scan.pins[g] = { seq: 0, state: "", tr: [[p.rpu, p.fpd, p.rf, p.ff]] };
  return deriveDecay(scan, chip, { padGroups: !("method" in decay) });
}

/** The quick sweep cannot tell m from n, so the matcher reads m as n on both sides, at compare time only. */
export const foldDecay = (d) => (d === null ? null : Object.fromEntries(Object.entries(d).map(([g, c]) => [g, c.replace(/m/g, "n")])));

/** A record's `decay` section -> `field:code` strings; empty means complete and consistent. */
function checkDecay(r) {
  const d = r.decay;
  if (!isObj(d)) return ["decay:type"];
  const e = [];
  if (!("cpu_mhz" in r)) e.push("cpu_mhz:missing");
  if (!("temp_dc" in r)) e.push("temp_dc:missing");
  else if (!intOrNull(r.temp_dc, -400, 1500)) e.push("temp_dc:value");
  if (!["quick", "full"].includes(d.sweep)) e.push("decay.sweep:value");
  for (const [k, lo, hi] of [["cap_us", 1, 1e7], ["pull_cap_us", 1, 1e7], ["watch_us", 0, 1e7], ["trials", 1, 9]]) {
    if (!(isInt(d[k]) && d[k] >= lo && d[k] <= hi)) e.push(`decay.${k}:value`);
  }
  if (!["up", "down"].includes(d.order)) e.push("decay.order:value");
  if ("scan" in d && !(isInt(d.scan) && d.scan >= 1)) e.push("decay.scan:value");
  if (r.v >= 3) e.push(...checkDecayMethod(d, r.v));
  const pins = parseDecayPins(d.pins, r.v);
  if (pins === null) return [...e, "decay.pins:syntax"];
  if (r.v === 4) {
    const eligible = new Set(decayEligible(r)), busy = parsePins(r.pins, 3) ?? {};
    if (Object.keys(pins).some((g) => !eligible.has(Number(g)) && busy[g]?.c !== "B")) e.push("decay.pins:eligible");
    if (Object.values(pins).some((p) => [p.rf, p.ff].some((us) => us !== null && us >= d.cap_us))) e.push("decay.pins:cap");
    return e;
  }
  const unread = Object.values(pins).some((p) => p.rpu === null || p.fpd === null);
  if (unread && !(r.v === 3 && d.method === "cfg")) e.push("decay.pins:unread");
  if (d.sweep === "quick" && Object.values(pins).some((p) => p.c.includes("m"))) e.push("decay.pins:alphabet");
  if (e.length === 0) {
    const derived = decayClasses(d, r.chip);
    if (Object.entries(pins).some(([g, p]) => derived[g] !== p.c)) e.push("decay.pins:class");
  }
  return e;
}

/** The pulled-phase method (§1.3): `reg`, or in v3 also `cfg` for a v2 record re-encoded offline; the poll period and floor raw. */
function checkDecayMethod(d, v) {
  const e = [];
  if (!(v === 4 ? ["reg"] : ["reg", "cfg"]).includes(d.method)) e.push("decay.method:value");
  if (![undefined, null, "dedic", "gpio_in"].includes(d.input)) e.push("decay.input:value");
  if (!(isInt(d.polls) && d.polls >= 1 && d.polls <= 1e6)) e.push("decay.polls:value");
  for (const k of ["poll_cyc", "floor_cyc"]) if (!(k in d) || !intOrNull(d[k], 0, 1e9)) e.push(`decay.${k}:value`);
  return e;
}

// ---------------------------------------------------------------------------------------------- the raw scan
// A scan is what a decay sweep measured, per pin and per trial: [pulled rise cycles, pulled fall cycles, first rise
// crossing us, first fall crossing us]; a negative number is a code (-1 no crossing, -2 no start, -3 declined). Classes
// are derived from it with whatever thresholds the reader wants and are never what is stored.

const SCAN_HELD = ["held_high", "held_low"];
const PULL_B_PCT = 105; // percent of the pad group's median pulled rise that still counts as the median's class b

/** The `fpscan` console lines of one sweep (objects) -> the scan, or null when begin or done is missing. */
export function buildScan(lines) {
  let begin = null, done = null;
  const pins = {};
  for (const ln of lines) {
    if (!isObj(ln) || ln.t !== "fpscan") continue;
    if (ln.phase === "begin") begin = ln;
    else if (ln.phase === "done") done = ln;
    else if ("g" in ln) pins[String(ln.g)] = { seq: ln.seq, state: ln.state, tr: ln.tr };
  }
  if (begin === null || done === null) return null;
  const out = { v: 1 };
  for (const k of ["sweep", "cap_us", "trials", "pull_cap_us", "watch_us", "order", "cpu_mhz"]) out[k] = begin[k];
  for (const k of ["input", "polls", "poll_cyc"]) if (k in begin) out[k] = begin[k];   // a register-flip sweep (v3)
  out.temp_dc = [begin.temp_dc ?? null, done.temp_dc ?? null];
  out.ms = done.ms;
  out.pins = Object.fromEntries(Object.entries(pins).sort((a, b) => Number(a[0]) - Number(b[0])));
  return out;
}

/** -> `field:code` strings; empty means a reader accepts the scan. */
export function checkScan(sc) {
  if (!isObj(sc) || sc.v !== 1 || !["quick", "full"].includes(sc.sweep)) return ["scan:type"];
  const e = [];
  for (const k of ["cap_us", "trials", "pull_cap_us", "watch_us", "cpu_mhz", "ms"]) if (!isInt(sc[k])) e.push(`${k}:value`);
  if (!["up", "down"].includes(sc.order)) e.push("order:value");
  const t = sc.temp_dc;
  if (!(Array.isArray(t) && t.length === 2 && t.every((x) => intOrNull(x, -400, 1500)))) e.push("temp_dc:value");
  if (!isObj(sc.pins)) return [...e, "pins:type"];
  for (const [g, p] of Object.entries(sc.pins)) {
    const ok = /^\d+$/.test(g) && Number(g) <= 63 && isObj(p) && isInt(p.seq) && typeof p.state === "string"
      && Array.isArray(p.tr) && p.tr.every((x) => Array.isArray(x) && x.length === 4 && x.every(isInt));
    if (!ok) e.push(`pins.${g}:value`);
  }
  return e;
}

/**
 * Decay classes from a scan, as the record's `decay` string form {gpio: "bmn"}. `capUs` counts a crossing at or after it
 * as none, `trials` uses the first trials only, `skipHeld` leaves out the pins the inventory found held, `padGroups`
 * judges the S3's GPIO 26 and up against their own median (v2 timing; a register-flip scan names its `input`). The
 * defaults are the sweep's own settings, which reproduce what the firmware wrote. A pulled time that is unread (null)
 * gives the pull class `-`.
 */
export function deriveDecay(sc, chip, { capUs = sc.cap_us, trials = sc.trials, skipHeld = false, padGroups = !("input" in sc) } = {}) {
  const obs = {};
  for (const [g, p] of Object.entries(sc.pins)) {
    const tr = p.tr.slice(0, trials);
    if (tr.length === 0 || (skipHeld && SCAN_HELD.includes(p.state))) continue;
    const least = (xs) => (xs.length ? Math.min(...xs) : -1);
    obs[Number(g)] = {
      declined: tr[0][0] === -3,
      rp: tr.some((t) => t[0] === null) ? null : least(tr.map((t) => t[0]).filter((x) => x >= 0)),
      fall: least(tr.map((t) => t[3]).filter((x) => x >= 0 && x < capUs)),
      rise: least(tr.map((t) => t[2]).filter((x) => x >= 0 && x < capUs)),
    };
  }
  const grp = (g) => (padGroups && chip === "ESP32-S3" && g >= 26 ? 1 : 0);
  const med = {};
  for (const gr of [0, 1]) {
    const v = Object.entries(obs).filter(([g, o]) => !o.declined && o.rp !== null && o.rp >= 0 && grp(Number(g)) === gr).map(([, o]) => o.rp)
      .sort((a, b) => a - b);
    const n = v.length;
    med[gr] = n === 0 ? 0 : n % 2 ? v[(n - 1) / 2] : Math.floor((v[n / 2 - 1] + v[n / 2]) / 2);
  }
  const cross = (us) => (us < 0 ? "n" : us < 1000 ? "u" : "m");
  const out = {};
  for (const g of Object.keys(obs).map(Number).sort((a, b) => a - b)) {
    const o = obs[g];
    if (o.declined) {
      out[String(g)] = "dnn";
      continue;
    }
    const m = med[grp(g)];
    const pull = o.rp === null ? "-" : o.rp < 0 ? "h" : o.rp * 100 < m * PULL_B_PCT ? "b" : o.rp < m * 3 ? "s" : "v";
    out[String(g)] = pull + cross(o.fall) + cross(o.rise);
  }
  return out;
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
 * `record` is the normalised form the matcher reads: `pins`, `decay` parsed, `race` as written, absent optional fields null.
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

// ---------------------------------------------------------------------------------------------- the probe's console
// What a probe session uploads is its whole console, line by line, in order. Only a line that carries a credential is
// dropped (and counted); everything else is kept verbatim, JSON or not. The typed lines are indexed, not rewritten.

const CRED_VERB = /^\s*(?:>\s*)?(?:setup|wifi)(?:\s|$)/i;
const CRED_T = /"t"\s*:\s*"(?:setup|wifi)"/;
const CRED_KV = /\b(?:ssid|pass|passwd|password|psk|pwd|token|secret|apikey|api_key|auth|bearer|credentials?)\b["']?\s*[:=]\s*\S/i;
const CRED_JWT = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]*)?/;
export const LOG_MAX_BYTES = 1048576;

/** True for a line that echoes a `setup` or `wifi` verb, holds a credential-shaped `key=value`, or looks like a JWT. */
export const credentialLine = (s) => CRED_VERB.test(s) || CRED_T.test(s) || CRED_KV.test(s) || CRED_JWT.test(s);

/**
 * A console transcript -> {v, log, dropped, truncated, index, records, malformed}. `log` is every line outside the
 * credential rule, verbatim and in order, up to `maxBytes`; `dropped` counts the credential lines. `index` points into
 * `log` at each typed line `{line, t}` (a `fp` line adds `ok`); `records` holds each accepted fp line's record and
 * warnings, so a field the firmware added and this version does not know shows as an `:unknown` warning.
 */
export function sessionFromTranscript(text, { maxBytes = LOG_MAX_BYTES } = {}) {
  const lines = String(text).split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  const out = { v: 1, log: [], dropped: 0, truncated: false, index: [], records: [], malformed: 0 };
  let bytes = 0;
  for (const ln of lines) {
    if (credentialLine(ln)) {
      out.dropped++;
      continue;
    }
    bytes += new TextEncoder().encode(ln).length + 1;
    if (bytes > maxBytes) {
      out.truncated = true;
      break;
    }
    const at = out.log.length;
    out.log.push(ln);
    if (ln.includes('{"t":"fp"')) {
      const p = parseRecord(ln);
      out.index.push({ line: at, t: "fp", ok: p.ok });
      if (p.ok) out.records.push({ line: at, record: p.record, warnings: p.warnings });
      else out.malformed++;
    } else if (ln.trimStart().startsWith("{")) {
      let o = null;
      try {
        o = JSON.parse(ln.trim());
      } catch {
        o = null;
      }
      if (isObj(o) && typeof o.t === "string") out.index.push({ line: at, t: o.t });
    }
  }
  return out;
}

/** `decay_mode` (the sweep that ran), `decay_raw` as written and `decay`, the form the matcher compares: classes derived from the raw values, m as n. */
function normaliseDecay(r) {
  if (!("decay" in r)) return { decay_mode: null, decay_raw: null, decay: null };
  const d = r.decay, raw = parseDecayPins(d.pins, r.v);
  const settings = Object.fromEntries(DECAY_KEYS.filter((k) => k !== "pins" && k in d).map((k) => [k, d[k]]));
  return { decay_mode: d.sweep, decay_raw: { ...settings, cpu_mhz: r.cpu_mhz, temp_dc: r.temp_dc, pins: raw }, decay: foldDecay(decayClass(r)) };
}

function normalise(r) {
  const n = {
    v: r.v, src: r.src, fw: r.fw, chip: r.chip, rev: r.rev,
    cores: r.cores ?? null, cpu_mhz: r.cpu_mhz ?? null, pkg: r.pkg ?? null, blk: r.blk ?? null, strap: r.strap ?? null, rst: r.rst ?? null,
    flash: { mb: r.flash.mb, mfr: r.flash.mfr ?? null, dev: r.flash.dev ?? null },
    psram: r.psram ? { mb: r.psram.mb ?? null, mode: r.psram.mode ?? null, vid: r.psram.vid ?? null, src: r.psram.src } : null,
    con: r.con ? { u0: r.con.u0 ?? null, usj: r.con.usj ?? null } : null,
    usb: r.usb ? { vid: r.usb.vid, pid: r.usb.pid } : null,
    pins: "pins" in r ? parsePins(r.pins, r.v) : null,
    adc: isObj(r.adc) ? { ...r.adc } : null,
    ...normaliseDecay(r),
    temp_dc: r.temp_dc ?? null,
    race: isObj(r.race) ? r.race : null,
    i2c: "i2c" in r ? parseI2c(r.i2c) : null,
    user: isObj(r.user) ? Object.fromEntries(USER_QUESTIONS.filter((q) => userAnswerOk(q, r.user[q])).map((q) => [q, r.user[q]])) : null,
  };
  return n;
}

// ---------------------------------------------------------------------------------------------- the distance

const loaded = (c) => c !== "F";
const soft = (c) => (c === "U" ? "X" : c);

/** The probe's A/F line (bfp_mv_says_analog): a pull-up reading under it, with no analog pull-down reading, is class A. */
export const A_F_LINE_MV = 2900;
/** Half the width of the band round the line where A and F are one class (the 7-inch Elecrow's pins read 2872-2918 mV, repeats within 5 mV); a pin's own `spread` widens it. */
export const A_F_BAND_MV = 50;
const nearLine = (pin) => Number.isFinite(pin.mv_up) && !(pin.mv_dn >= 700 && pin.mv_dn <= 2400) && Math.abs(pin.mv_up - A_F_LINE_MV) <= Math.max(A_F_BAND_MV, pin.spread ?? 0);

/** Two pins' classes to compare: A against F is one class (F) when both read within the band, which needs both millivolts (a v2 sample has none). */
function comparedClasses(first, second) {
  const x = soft(first.c), y = soft(second.c);
  return x !== y && "AF".includes(x) && "AF".includes(y) && nearLine(first) && nearLine(second) ? ["F", "F"] : [x, y];
}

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
    const [x, y] = comparedClasses(pa[g], pb[g]);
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
    for (const raw of a.i2c) {
      const p = foldGoodix(raw), found = pairs.get(`${raw.sda}/${raw.scl}`);
      if (!found) continue;
      const q = foldGoodix(found);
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
/** Sizes a seller prints, in inches; the size question offers those the candidates snap to. */
export const MARKETED_SIZES = Object.freeze([0.96, 1.28, 1.3, 1.5, 1.69, 1.8, 1.9, 2.0, 2.4, 2.8, 3.2, 3.5, 4.0, 4.3, 5.0, 5.5, 6.0, 7.0, 8.0, 9.0, 10.1, 11.6]);
const SIZE_ANSWER = /^\d{1,2}(?:\.\d{1,2})?$/;
/** A diagonal answer is a printed size ("7", "3.5"), "other", or one of the model's bucket ids; the offered ones are the pool's own. */
const answerFits = (q, answer) => (q.id === "diagonal" ? answer === "other" || SIZE_ANSWER.test(answer) || DIAG.some((d) => d[0] === answer) : q.answers.includes(answer));

/** The question set (qs 2: `tech` gains `mono`). `pdk`: estimated share of people who cannot answer. Ids are a contract. */
export const QUESTIONS = Object.freeze([
  { id: "shape", text: "What shape is the screen?", answers: ["rect", "square", "round"], pdk: 0.02 },
  { id: "tech", text: "What kind of screen is it?", answers: ["epaper", "colour", "mono"], pdk: 0.05 },
  { id: "touch", text: "Does the screen react to touch?", answers: ["yes", "no"], pdk: 0.1 },
  { id: "diagonal", text: "How big is the screen, corner to corner?", answers: DIAG.map((x) => x[0]), pdk: 0.3 },
  { id: "resolution", text: "What resolution is the screen?", answers: null, pdk: 0.9 },
]);
export const ANSWER_TEXT = Object.freeze({
  rect: "Rectangular", square: "Square", round: "Round", epaper: "E-paper (keeps its picture without power)",
  colour: "A lit colour screen", mono: "A lit screen in one colour", yes: "Yes", no: "No", lt2: "Under 2 in", "2to3": "2 to 3 in", "3to4": "3 to 4 in",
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

/** A board's recorded diagonal as it is (inches, or null) and the marker of how it was found, for the explain output only. */
export function diagonalFact(attrs) {
  const inches = attrs?.diag_in;
  return { inches: typeof inches === "number" && inches > 0 ? inches : null, source: attrs?.diag_src ?? null };
}

/** The marketed size within `tolerance` (relative) of a diagonal, nearest first, or null. */
function snapSize(inches, tolerance) {
  let best = null;
  for (const size of MARKETED_SIZES) {
    const gap = Math.abs(size - inches) / size;
    if (gap <= tolerance && (best === null || gap < best.gap)) best = { size, gap };
  }
  return best === null ? null : best.size;
}

/** The marketed sizes the pool's trusted diagonals snap to, ascending, at most Q_MAX_OPTIONS - 1; never a measured value like 6.94. */
export function offeredSizes(pool) {
  const found = new Map();
  for (const c of pool) {
    const { inches } = diagonalFact(c.attrs);
    const size = inches === null ? null : snapSize(inches, K.SIZE_SNAP);
    if (size !== null) found.set(size, (found.get(size) ?? 0) + c.w);
  }
  return [...found].sort((x, y) => y[1] - x[1] || x[0] - y[0]).slice(0, K.Q_MAX_OPTIONS - 1).map(([size]) => size).sort((x, y) => x - y);
}

/** How well an answered size fits a board's recorded diagonal, 0.1 to 1: a log-distance bell, never zero; `source` is the diagonal's marker, information only. */
export function sizeScore(answer, attrs) {
  const { inches, source } = diagonalFact(attrs);
  if (inches === null || !SIZE_ANSWER.test(answer ?? "")) return { score: null, source };
  return { score: r6(Math.max(K.SIZE_FLOOR, Math.exp(-((Math.log(+answer / inches)) ** 2) / (2 * K.SIZE_SIGMA ** 2)))), source };
}

const own = (o, k) => o !== null && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);

/** P(the person answers a | the board's attribute is t): the answer channel of the model (rho, adjacency). */
function pAnswer(qid, t, a, answers, model) {
  if (t === null) return 1 / answers.length;
  const A = model.answers[qid];
  const rho = A.rho;
  if (a === t) return rho;
  if (!answers.includes(t)) return (1 - rho) / answers.length;
  if (qid === "diagonal" && own(A, "adjacent")) {
    const i = answers.indexOf(t), j = answers.indexOf(a);
    const near = [i - 1, i + 1].filter((x) => x >= 0 && x < answers.length);
    const far = answers.length - 1 - near.length;
    if (near.includes(j)) return ((1 - rho) * (far ? A.adjacent : 1)) / near.length;
    return ((1 - rho) * (1 - A.adjacent)) / far;
  }
  return (1 - rho) / (answers.length - 1);
}

/** A board's answer to the size question: its snapped size when offered, "other" when it has a trusted size that is not, null when unknown. */
function sizeOutcome(attrs, sizes) {
  const { inches } = diagonalFact(attrs);
  if (inches === null) return null;
  const size = snapSize(inches, K.SIZE_SNAP);
  return size !== null && sizes.includes(size) ? String(size) : "other";
}

/** The answers, each candidate's P(answer), their marginal and the total weight; null when the question cannot split. */
function channel(q, pool, model) {
  const answers = answersFor(q, pool);
  if (answers.length < 2) return null;
  let W = 0;
  for (const c of pool) W += c.w;
  if (!(W > 0)) return null;
  const rows = pool.map((c) => answers.map((a) => pAnswer(q.id, q.sizes ? sizeOutcome(c.attrs, q.sizes) : outcome(q.id, c.attrs), a, answers, model)));
  const marginal = [];
  for (let j = 0; j < answers.length; j++) {
    let s = 0;
    for (let i = 0; i < pool.length; i++) s += (pool[i].w / W) * rows[i][j];
    marginal.push(s);
  }
  return { answers, rows, marginal, total: W };
}

/**
 * Expected information gain of a question over a weighted pool [{attrs, w}], in bits, rounded to 6 decimals: the
 * mutual information between the board and the answer when answers are as reliable as the model says.
 */
export function gain(q, pool, model = MODEL) {
  const split = channel(q, pool, model);
  if (!split) return 0;
  let info = 0;
  for (let i = 0; i < pool.length; i++) {
    for (let j = 0; j < split.answers.length; j++) {
      const p = split.rows[i][j];
      if (p > 0 && split.marginal[j] > 0) info += (pool[i].w / split.total) * p * Math.log2(p / split.marginal[j]);
    }
  }
  return r6(Math.max(0, info));
}

const entropy = (weights) => {
  let total = 0;
  for (const w of weights) total += w;
  let h = 0;
  for (const w of weights) if (w > 0) h -= (w / total) * Math.log2(w / total);
  return h;
};

/** Expected candidates left after the answer: the mean of 2^entropy of the posterior weights. */
export function expectedLeft(q, pool, model = MODEL) {
  const split = channel(q, pool, model);
  if (!split) return r6(2 ** entropy(pool.map((c) => c.w)));
  let left = 0;
  for (let j = 0; j < split.answers.length; j++) {
    if (split.marginal[j] > 0) left += split.marginal[j] * 2 ** entropy(pool.map((c, i) => c.w * split.rows[i][j]));
  }
  return r6(left);
}

/** The probe's measurement settles resolution (panel size) and tech (panel class). */
const settled = (qid, measured) =>
  (qid === "resolution" && Number.isInteger(measured?.width) && Number.isInteger(measured?.height)) ||
  (qid === "tech" && typeof measured?.panel_class === "string");

/**
 * The highest gain × (1 − pdk) over questions not asked or measured, if ≥ Q_MIN_GAIN and under Q_MAX asked.
 * @param {{width?: number | null, height?: number | null, panel_class?: string | null} | null} [measured]
 */
export function chooseQuestion(pool, asked = [], model = MODEL, measured = null) {
  if (!pool || pool.length < 2 || asked.length >= K.Q_MAX) return null;
  let best = null;
  for (const base of QUESTIONS) {
    if (asked.includes(base.id) || settled(base.id, measured)) continue;
    const sizes = base.id === "diagonal" ? offeredSizes(pool) : null;
    const q = sizes ? { ...base, sizes, answers: sizes.length > 1 ? [...sizes.map(String), "other"] : [] } : base;
    const g = r6(gain(q, pool, model) * (1 - model.answers[q.id].pdk));
    if (g >= K.Q_MIN_GAIN && (best === null || g > best.gain)) {
      best = { id: q.id, text: q.text, answers: [...answersFor(q, pool), "dont_know"], gain: g, left: expectedLeft(q, pool, model), ...(sizes ? { sizes } : {}) };
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------- the matcher

function deepFreeze(o) {
  for (const v of Object.values(o)) if (v !== null && typeof v === "object") deepFreeze(v);
  return Object.freeze(o);
}

/** The model the matcher weighs by (model/model.json): integer weights in centibits, thresholds, answer channel. */
// BEGIN MODEL (generated by python/estimate_model.py from model/model.json; do not edit)
export const MODEL = deepFreeze({"answers":{"diagonal":{"adjacent":0.8,"pdk":0.3,"rho":0.75,"w":{"2to3":{"2to3":141,"3to4":-65,"4to5":-336,"5to6":-228,"6to8":-226,"gt8":-76,"lt2":-154},"3to4":{"2to3":-150,"3to4":226,"4to5":-36,"5to6":-228,"6to8":-226,"gt8":-76,"lt2":-454},"4to5":{"2to3":-450,"3to4":-65,"4to5":255,"5to6":72,"6to8":-226,"gt8":-76,"lt2":-454},"5to6":{"2to3":-450,"3to4":-365,"4to5":-36,"5to6":363,"6to8":74,"gt8":-76,"lt2":-454},"6to8":{"2to3":-450,"3to4":-365,"4to5":-336,"5to6":72,"6to8":365,"gt8":224,"lt2":-454},"gt8":{"2to3":-482,"3to4":-397,"4to5":-368,"5to6":-260,"6to8":174,"gt8":515,"lt2":-486},"lt2":{"2to3":-50,"3to4":-397,"4to5":-368,"5to6":-260,"6to8":-258,"gt8":-108,"lt2":137}}},"resolution":{"diff":-174,"pdk":0.9,"rho":0.7,"same":{"1024x600":483,"1168x540":729,"1200x825":670,"1232x568":729,"1280x720":629,"1280x800":548,"128x128":448,"128x64":670,"1360x480":729,"152x152":729,"1600x1200":529,"160x128":729,"160x80":570,"1872x1404":629,"200x200":729,"240x135":448,"240x240":320,"250x122":729,"250x128":729,"280x240":570,"284x240":629,"294x126":729,"296x128":670,"296x240":670,"320x170":496,"320x172":548,"320x240":200,"320x320":670,"360x360":548,"400x300":629,"412x412":729,"416x240":729,"448x368":629,"456x280":629,"466x466":548,"480x222":596,"480x272":496,"480x320":283,"480x480":383,"502x410":596,"536x240":670,"600x448":729,"600x450":629,"640x172":729,"640x180":729,"720x720":629,"72x40":729,"792x272":729,"800x480":243,"800x800":729,"960x376":729,"960x540":570,"_":829}},"shape":{"pdk":0.02,"rho":0.97,"w":{"rect":{"rect":44,"round":-302,"square":-345},"round":{"rect":-557,"round":300,"square":-345},"square":{"rect":-557,"round":-302,"square":256}}},"tech":{"pdk":0.05,"rho":0.95,"w":{"colour":{"colour":6,"epaper":-110,"mono":-49},"epaper":{"colour":-519,"epaper":415,"mono":-49},"mono":{"colour":-519,"epaper":-110,"mono":476}}},"touch":{"pdk":0.1,"rho":0.85,"w":{"no":{"no":38,"yes":-122},"yes":{"no":-212,"yes":129}}}},"decay":{"cap":140,"diff":-70,"diff_mixed":-35,"same":41},"format":"board-fingerprint-model","i2c":{"diff":-272,"same":140},"mv":{"diff":-304,"same":118},"pins":{"diff":{"AF":-268,"AH":-290,"AL":-307,"AX":-236,"FA":-291,"FH":-274,"FL":-301,"FX":-287,"HA":-295,"HF":-268,"HL":-303,"HX":-305,"LA":-303,"LF":-268,"LH":-293,"LX":-244,"XA":-136,"XF":-190,"XH":-295,"XL":-226},"lam":{"ESP32":{"0":[-24,-90],"10":[-16,-115],"12":[-40,-61],"13":[-40,-62],"14":[-42,-60],"15":[-35,-69],"16":[-19,-106],"17":[-17,-113],"18":[-26,-86],"19":[-33,-72],"2":[-40,-61],"21":[-33,-73],"22":[-28,-82],"23":[-37,-66],"25":[-32,-74],"26":[-27,-83],"27":[-40,-62],"32":[-33,-72],"33":[-26,-86],"34":[-16,-115],"36":[-21,-98],"37":[-16,-115],"38":[-17,-112],"39":[-20,-102],"4":[-33,-73],"5":[-31,-75],"9":[-17,-113],"_":[-16,-116]},"ESP32-C3":{"0":[-27,-85],"1":[-24,-91],"10":[-39,-63],"2":[-36,-68],"21":[-19,-107],"3":[-33,-73],"4":[-33,-73],"5":[-50,-50],"6":[-43,-58],"7":[-36,-68],"8":[-30,-79],"9":[-21,-99],"_":[-16,-116]},"ESP32-C5":{"0":[-24,-91],"1":[-24,-91],"10":[-37,-65],"15":[-20,-103],"2":[-20,-103],"23":[-28,-82],"24":[-33,-73],"25":[-24,-91],"26":[-37,-65],"27":[-28,-82],"3":[-24,-91],"4":[-20,-103],"5":[-43,-58],"6":[-43,-58],"7":[-43,-58],"8":[-43,-58],"9":[-28,-82],"_":[-16,-116]},"ESP32-C6":{"0":[-23,-94],"1":[-40,-61],"10":[-27,-84],"11":[-33,-72],"14":[-21,-98],"15":[-29,-80],"16":[-17,-111],"17":[-17,-111],"18":[-29,-80],"19":[-27,-84],"2":[-30,-77],"20":[-27,-84],"21":[-26,-87],"22":[-26,-87],"23":[-19,-106],"3":[-30,-77],"4":[-39,-64],"5":[-39,-64],"6":[-32,-74],"7":[-35,-69],"8":[-33,-72],"_":[-16,-116]},"ESP32-H2":{"_":[-16,-116]},"ESP32-P4":{"0":[-15,-119],"1":[-14,-123],"10":[-25,-89],"11":[-24,-91],"12":[-25,-89],"13":[-24,-91],"14":[-19,-105],"15":[-19,-105],"16":[-19,-105],"17":[-19,-105],"18":[-18,-109],"19":[-18,-109],"2":[-15,-119],"20":[-16,-116],"21":[-30,-78],"22":[-34,-70],"23":[-38,-65],"24":[-16,-116],"25":[-16,-116],"26":[-24,-90],"27":[-26,-85],"28":[-24,-91],"29":[-15,-119],"3":[-15,-119],"30":[-14,-123],"31":[-28,-82],"32":[-25,-89],"33":[-15,-119],"34":[-23,-94],"35":[-23,-94],"36":[-24,-91],"37":[-17,-112],"38":[-17,-112],"39":[-23,-94],"4":[-17,-112],"40":[-27,-84],"41":[-27,-84],"42":[-27,-84],"43":[-23,-94],"44":[-23,-94],"45":[-18,-109],"46":[-18,-109],"47":[-15,-119],"48":[-14,-123],"49":[-14,-123],"5":[-18,-109],"50":[-15,-119],"51":[-15,-119],"52":[-14,-123],"53":[-14,-123],"54":[-16,-116],"6":[-15,-119],"7":[-35,-69],"8":[-45,-55],"9":[-25,-89],"_":[-16,-116]},"ESP32-S2":{"10":[-26,-87],"11":[-33,-73],"12":[-26,-87],"13":[-29,-80],"14":[-26,-87],"15":[-33,-73],"16":[-26,-87],"21":[-22,-96],"3":[-19,-105],"33":[-22,-96],"34":[-22,-96],"35":[-29,-80],"36":[-29,-80],"37":[-22,-96],"38":[-19,-105],"39":[-26,-87],"4":[-19,-105],"40":[-29,-80],"41":[-22,-96],"42":[-19,-105],"45":[-26,-87],"5":[-22,-96],"6":[-26,-87],"7":[-26,-87],"8":[-26,-87],"9":[-26,-87],"_":[-16,-116]},"ESP32-S3":{"0":[-36,-68],"1":[-25,-90],"10":[-35,-69],"11":[-45,-56],"12":[-56,-45],"13":[-52,-48],"14":[-37,-65],"15":[-34,-71],"16":[-32,-73],"17":[-31,-77],"18":[-33,-72],"19":[-32,-74],"2":[-33,-72],"20":[-32,-74],"21":[-21,-99],"26":[-16,-116],"27":[-16,-116],"28":[-16,-116],"29":[-16,-116],"3":[-36,-68],"30":[-16,-116],"31":[-16,-116],"32":[-16,-116],"33":[-17,-113],"34":[-17,-112],"35":[-17,-111],"36":[-17,-111],"37":[-17,-112],"38":[-43,-58],"39":[-27,-84],"4":[-20,-101],"40":[-35,-69],"41":[-25,-88],"42":[-24,-90],"43":[-15,-122],"44":[-16,-118],"45":[-35,-69],"46":[-18,-108],"47":[-35,-69],"48":[-20,-101],"5":[-36,-67],"6":[-35,-69],"7":[-23,-95],"8":[-28,-82],"9":[-30,-79],"_":[-16,-116]}},"phi":{"A":-96,"H":-51,"L":-137,"X":-175},"same":{"A":-7,"F":-6,"H":-5,"L":-7,"X":-24}},"prior":{"new_max":0.9,"new_min":0.1},"strap":{"diff":-487,"same":196},"thresholds":{"MIN_DECAY":6,"MIN_LOADED":4,"T_MARGIN":200,"T_MATCH":300,"T_NEW":0},"unit":"centibit","usb":{"diff":{"1027":-417,"12346":-391,"4292":-400,"6790":-358,"_":-425},"same":{"1027":325,"12346":193,"4292":225,"6790":125,"_":425}},"v":1});
// END MODEL

/** log2(x) in centibits, rounded half up: the one rounding of a probability both implementations use. */
const cb = (x) => Math.floor(100 * Math.log2(x) + 0.5);
const r3 = (x) => Math.floor(x * 1e3 + 0.5) / 1e3;

/** Pins whose decay classes are compared: decay read on both, not declined on either, and not held on both (implied by the pin class). */
export function decayPins(a, b, G) {
  return G.filter((g) => g in a.decay && g in b.decay && a.decay[g][0] !== "d" && b.decay[g][0] !== "d"
    && !((a.pins[g].c === "H" || a.pins[g].c === "L") && a.pins[g].c === b.pins[g].c));
}

/** Whether pin g's decay differs: only the fall and rise letters, as a v2 sweep's pull letter times gpio_config() and carries no board. */
export const decayDiffers = (a, b, g) => a.decay[g].slice(1) !== b.decay[g].slice(1);

/** The decay method a record was taken with; a record without one is the old sweep (null). */
const decayMethod = (r) => r.decay_raw?.method ?? null;

/** A GT911 answers at 0x14 or 0x5D by its INT level at reset: 0x14 reads as 0x5D when its id says "911" or 0x5D did not answer. */
export function foldGoodix(p) {
  if (!p.a.includes("14") || (p.id["14"] !== "911" && p.a.includes("5d"))) return p;
  const id = { ...p.id };
  if ("14" in id && !("5d" in id)) id["5d"] = id["14"];
  delete id["14"];
  return { ...p, a: [...new Set(p.a.map((x) => (x === "14" ? "5d" : x)))].sort(), id };
}

function i2cTokens(p, q) {
  const tok = (x, mine, other) => (x in mine.id && x in other.id ? `${p.sda}/${p.scl}/${x}:${mine.id[x]}` : `${p.sda}/${p.scl}/${x}`);
  return [p.a.map((x) => tok(x, p, q)).sort(), q.a.map((x) => tok(x, q, p)).sort()];
}

/**
 * How much likelier record x is as a scan of the board library sample s was taken from than as a scan of a board not
 * in the library: log2 of the likelihood ratio in centibits, per attribute (probe/FINGERPRINT.md §2). Integer sums
 * only. null across chip families. Capacity (flash, PSRAM) is never in it.
 */
export function evidence(x, s, model = MODEL) {
  if (x.chip !== s.chip) return null;
  const px = x.pins || {}, ps = s.pins || {};
  const G = Object.keys(px).filter((g) => MEASURED.includes(px[g].c) && ps[g] && MEASURED.includes(ps[g].c))
    .sort((a, b) => Number(a) - Number(b));
  const W = model.pins;
  const lam = own(W.lam, x.chip) ? W.lam[x.chip] : {};
  const def = own(lam, "_") ? lam._ : [0, 0];
  let pins = 0, mv = 0, nload = 0;
  for (const g of G) {
    const [r, o] = comparedClasses(ps[g], px[g]);
    if (r !== "F" || o !== "F") nload += 1;
    const bg = own(lam, g) ? lam[g] : def;
    pins += (r === o ? W.same[r] : W.diff[r + o]) - (o === "F" ? bg[0] : bg[1] + W.phi[o]);
    if (r === o && (r === "A" || r === "X") && ps[g].mvu !== null && px[g].mvu !== null) {
      mv += Math.abs(ps[g].mvu - px[g].mvu) < K.MV_DIFF ? model.mv.same : model.mv.diff;
    }
  }
  let decay = 0, decayCompared = false;
  if (x.decay && s.decay) {
    const D = decayPins(x, s, G);
    if (D.length >= model.thresholds.MIN_DECAY) {
      decayCompared = true;
      const each = decayMethod(x) === decayMethod(s) ? model.decay.diff : model.decay.diff_mixed;
      decay = Math.max(-model.decay.cap, each * D.filter((g) => decayDiffers(x, s, g)).length) || 0; // || 0: no -0
    }
  }
  let i2c = 0;
  if (x.i2c && s.i2c) {
    const pairs = new Map(s.i2c.map((p) => [`${p.sda}/${p.scl}`, p]));
    for (const p of x.i2c) {
      const q = pairs.get(`${p.sda}/${p.scl}`);
      if (!q || !p.a.length || !q.a.length) continue;
      const [A, B] = i2cTokens(foldGoodix(p), foldGoodix(q));
      i2c += A.length === B.length && A.every((t, i) => t === B[i]) ? model.i2c.same : model.i2c.diff;
    }
  }
  let usb = 0;
  if (x.usb && s.usb) {
    const k = String(s.usb.vid);
    const t = x.usb.vid === s.usb.vid ? model.usb.same : model.usb.diff;
    usb = own(t, k) ? t[k] : t._;
  }
  let strap = 0;
  if (x.strap !== null && s.strap !== null) strap = x.strap === s.strap ? model.strap.same : model.strap.diff;
  return { e: pins + mv + decay + i2c + usb + strap, pins, mv, decay, i2c, usb, strap, loaded: nload, compared: G.length, decayCompared };
}

/**
 * An answer's evidence for a board with these catalogue attributes, centibits: log2 P(answer | board) / P(answer |
 * a board not in the library). 0 for dont_know, an unknown attribute or an unknown answer. A printed size answer
 * ("7") weighs by sizeScore, never positive: the best fit is 0.
 */
export function answerEvidence(qid, answer, attrs, model = MODEL) {
  if (typeof answer !== "string" || answer === "dont_know" || !own(model.answers, qid)) return 0;
  const t = outcome(qid, attrs);
  if (t === null) return 0;
  const A = model.answers[qid];
  if (own(A, "w")) {
    const row = own(A.w, t) ? A.w[t] : {};
    if (own(row, answer)) return row[answer];
    const { score } = qid === "diagonal" ? sizeScore(answer, attrs) : { score: null };
    return score === null ? 0 : cb(score);
  }
  if (!/^[0-9]{2,5}x[0-9]{2,5}$/.test(answer)) return 0;
  if (answer === t) return own(A.same, answer) ? A.same[answer] : A.same._;
  return A.diff;
}

/**
 * Whether the owner's answer rules a board out on a fact its file states: a round board against a non-round answer (and the reverse; rect and square
 * stand together), e-paper against a known other technology (or the reverse; colour against mono stands), a known touch against the other, a diagonal beyond K.SIZE_HARD of the board's inches (a bucket
 * answer: 0.2 in past its edges). A fact the board does not state, and dont_know, never rule out. @req SRV-85
 */
export function ownerContradicts(qid, answer, attrs) {
  if (typeof answer !== "string" || answer === "dont_know" || !attrs) return false;
  if (qid === "shape") return (answer === "round") !== (attrs.shape === "round") && typeof attrs.shape === "string";
  if (qid === "tech") return QUESTIONS[1].answers.includes(answer) && typeof attrs.tech === "string" && (answer === "epaper") !== (attrs.tech === "epaper");
  if (qid === "touch") return contradicts(qid, answer, attrs);
  if (qid !== "diagonal" || typeof attrs.diag_in !== "number" || attrs.diag_in <= 0) return false;
  if (SIZE_ANSWER.test(answer)) return Math.abs(Math.log(+answer / attrs.diag_in)) > Math.log(1 + K.SIZE_HARD);
  return contradicts(qid, answer, attrs);
}

/** Per candidate and answer {id, question, answer, weight (centibits), class, at?}: soft, or hard-by-owner where ownerContradicts; dont_know adds nothing. */
export function answerEffects(answers, pool, model = MODEL, answeredAt = {}) {
  const effects = [];
  for (const q of QUESTIONS) {
    const answer = answers?.[q.id];
    if (typeof answer !== "string" || answer === "dont_know") continue;
    for (const c of pool) {
      const final = q.id !== "resolution" && ownerContradicts(q.id, answer, c.attrs);
      const weight = answerEvidence(q.id, answer, c.attrs, model);
      if (final || weight !== 0) effects.push({ id: c.id, question: q.id, answer, weight, class: final ? "hard-by-owner" : "soft", ...(answeredAt?.[q.id] ? { at: answeredAt[q.id] } : {}) });
    }
  }
  return effects;
}

/** Drive order: pool weight × 2^(weights / 100), ties by id; `offered` is the first `cap`, `removed` the hard-by-owner ones, never driven. If they would be every board, none is removed and `fallback` is true. */
export function driveOrder(pool, answers, model = MODEL, cap = K.DRIVE_TOP, answeredAt = {}) {
  const effects = answerEffects(answers, pool, model, answeredAt);
  const hard = [...new Set(effects.filter((e) => e.class === "hard-by-owner").map((e) => e.id))].sort();
  const fallback = hard.length > 0 && pool.every((c) => hard.includes(c.id)), removed = fallback ? [] : hard;
  const shift = (id) => effects.filter((e) => e.id === id).reduce((sum, e) => sum + e.weight, 0);
  const order = pool.filter((c) => !removed.includes(c.id)).map((c) => ({ id: c.id, rank: c.w * 2 ** (shift(c.id) / 100) }))
    .sort((x, y) => y.rank - x.rank || (x.id < y.id ? -1 : 1)).map((c) => c.id);
  return { offered: order.slice(0, cap), rest: order.slice(cap), removed, fallback, effects };
}

/** [{question, answer, measured}] when the tech answer and the measured panel class disagree on e-paper: a conflict, never an override. */
export function ownerConflicts(answers, measured) {
  const answer = answers?.tech, panel = measured?.panel_class;
  const tech = QUESTIONS.find((q) => q.id === "tech");
  if (!tech.answers.includes(answer) || typeof panel !== "string" || (answer === "epaper") === (panel === "epaper")) return [];
  return [{ question: "tech", answer, measured: panel }];
}

/**
 * Prior log-odds in centibits: P(new) is the Good-Turing missing mass of the chip family's library (boards with one
 * unit / all units, clipped), and a board's prior is proportional to its units + 1.
 */
function priors(play, model) {
  const units = new Map(play.map(([b, ss]) => [b, new Set(ss.map((s) => s.unit)).size]));
  let n = 0, n1 = 0, z = 0;
  for (const u of units.values()) {
    n += u;
    if (u === 1) n1 += 1;
    z += u + 1;
  }
  const pn = Math.min(Math.max(n1 / n, model.prior.new_min), model.prior.new_max);
  const prior = {};
  for (const [b, u] of units) prior[b] = cb(((1 - pn) * (u + 1)) / z);
  return [prior, cb(pn)];
}

/** A board's best sample by total evidence; one without an I2C scan takes the i2c term of the board's best scanned sample, as unknown is not absent. */
function bestSample(record, samples, model) {
  const rows = samples.map((s) => ({ s, ev: evidence(record, s.fp, model), scanned: record.i2c !== null && s.fp.i2c !== null }));
  let known = null;
  for (const row of rows) if (row.scanned && (known === null || row.ev.e > known.ev.e)) known = row;
  let best = null;
  for (const row of rows) {
    const ev = row.scanned || known === null ? row.ev : { ...row.ev, e: row.ev.e + known.ev.i2c, i2c: known.ev.i2c };
    if (best === null || ev.e > best.ev.e) best = { ev, s: row.s };
  }
  return best;
}

/**
 * Match a normalised record against a loaded library (probe/FINGERPRINT.md §2.2-2.3, §4): each board's log-odds
 * L = prior + evidence of its best sample + evidence of the answers, against an unseen board's prior.
 * opts: {answers: {qid: answer}, asked: [qid], measured: {width, height, panel_class}, can: ["decay","i2c"], model} — `can` is what this client may still
 * collect; `model` defaults to MODEL.
 */
export function match(record, library, opts = {}) {
  const m = opts.model || MODEL;
  const T = m.thresholds;
  const answers = { ...(record.user || {}), ...(opts.answers || {}) };
  const asked = opts.asked || Object.keys(answers);
  const can = (opts.can || ["decay", "i2c"]).filter((s) => record[s] === null);
  const cat = library.catalogue || {};
  const base = { matcher: VERSION, qs: QS, v: RECORD_V, library: library.version ?? null };
  const play = [];
  for (const id of Object.keys(library.boards).sort()) {
    const ss = library.boards[id].samples.filter((s) => s.fp.chip === record.chip && s.fp.pins);
    if (ss.length) play.push([id, ss]);
  }
  const cands = [];
  let pNew = null, lNew = null;
  if (record.pins && play.length) {
    const [prior, ln] = priors(play, m);
    lNew = ln;
    for (const [id, ss] of play) {
      const { ev, s } = bestSample(record, ss, m);
      const attrs = own(cat, id) ? cat[id].attrs ?? null : null;
      let ans = 0;
      for (const q of QUESTIONS) ans += answerEvidence(q.id, answers[q.id], attrs, m);
      cands.push({
        board: id, L: prior[id] + ev.e + ans, p: 0, e: ev.e, prior: prior[id], answers: ans,
        terms: { pins: ev.pins, mv: ev.mv, decay: ev.decay, i2c: ev.i2c, usb: ev.usb, strap: ev.strap },
        d: distance(record, s.fp).d, loaded: ev.loaded, decay: ev.decayCompared, variant: variant(record, s.fp), sample: s.sample,
      });
    }
    cands.sort((x, y) => y.L - x.L || (x.board < y.board ? -1 : 1));
    const top = Math.max(cands[0].L, lNew);
    let z = 2 ** ((lNew - top) / 100);
    for (const c of cands) z += 2 ** ((c.L - top) / 100);
    for (const c of cands) c.p = r3(2 ** ((c.L - top) / 100) / z);
    pNew = r3(2 ** ((lNew - top) / 100) / z);
  }
  const shown = cands.slice(0, K.MAX_CANDIDATES);
  const done = (decision, extra, next) => {
    const pool = questionPool(record, library, cands, decision, extra.group || [], m);
    let n = next;
    let question = null;
    if (n === "questions") {
      question = chooseQuestion(pool, asked, m, opts.measured);
      if (!question) n = null;
    }
    return { ...base, decision, ...extra, p_new: pNew, candidates: shown, next: n, question, pool };
  };
  const collect = (fallback) => (can.includes("decay") ? "decay" : fallback);
  if (!record.pins) return done("insufficient", { reason: "pins", best: null }, "pins");
  if (!play.length) return done("new", { reason: "chip", best: null }, "questions");
  const b = cands[0];
  if (b.loaded < T.MIN_LOADED) return done("insufficient", { reason: "evidence", best: b.board }, collect("questions"));
  if (b.L - lNew < T.T_MATCH) {
    const more = lNew - b.L < T.T_NEW && can.includes("decay");
    return done("new", { reason: "evidence", best: b.board }, more ? "decay" : "questions");
  }
  const group = cands.filter((c) => c.L > b.L - T.T_MARGIN).map((c) => c.board);
  if (group.length > 1) {
    const next = can.includes("decay") ? "decay" : can.includes("i2c") ? "i2c" : "questions";
    return done("ambiguous", { best: b.board, group }, next);
  }
  return done("match", { best: b.board, d: b.d, p: b.p, unit: b.d < K.T_UNIT ? "seen" : "new", variant: b.variant }, null);
}

/**
 * Weighted candidates for questions, weight = posterior relative to the best: an ambiguous group; for insufficient,
 * the boards within T_MATCH of the best when two or more are; else the catalogue entries of the record's chip. A
 * confident match asks nothing.
 */
function questionPool(record, library, cands, decision, group, model) {
  if (decision === "match") return [];
  const cat = library.catalogue || {};
  const weigh = (cs) => cs.map((c) => ({ id: c.board, attrs: cat[c.board]?.attrs ?? null, w: 2 ** ((c.L - cs[0].L) / 100) }));
  if (decision === "ambiguous") return weigh(cands.filter((c) => group.includes(c.board)));
  if (decision === "insufficient" && cands.length) {
    const inPlay = cands.filter((c) => c.L > cands[0].L - model.thresholds.T_MATCH);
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
      if (typeof a === "string" && (a === "dont_know" || (q.answers ? answerFits(q, a) : /^\d{2,5}x\d{2,5}$/.test(a)))) p.answers[q.id] = a;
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
  v: 2, W_GLASS: 1.0, W_QR: 1.0, W_DIGITS: 0.5, W_NONE: 0.25, W_FAILED: -1.0, SCORE: 3.0, SESSIONS: 3, DAYS: 2, PER_BOARD: 20,
});

/** The touch verdicts that let a success count when a touch test is required: a judged pass, the owner's no, an untestable unknown part, a scan-proven absent touch. */
export const TOUCH_COUNTS = Object.freeze(["pass", "no", "untestable", "absent"]);

/** What the proof alone is worth (see confirmationWeight). */
function proofWeight(c) {
  if (c.proof === "glass") return c.plausible === true ? PROMOTE.W_GLASS : 0;
  if (c.proof === "qr") return c.plausible === true ? PROMOTE.W_QR : 0;
  if (c.proof === "digits") return c.digits_ok === true ? PROMOTE.W_DIGITS : 0;
  if (c.proof === "none" || c.proof === "skipped") return PROMOTE.W_NONE;
  return 0;
}

/**
 * One confirmation's weight. c: {success, proof: "glass"|"qr"|"digits"|"none", plausible, digits_ok, touch_required, touch, touch_denied}.
 * A failure counts against; a setup kept on the glass (its check's lines received by the flash tool) or a QR scan counts
 * only when it passed the plausibility check. When a touch test is required (SRV-75)
 * a success weighs nothing unless `touch` is one of TOUCH_COUNTS (a judged pass, the owner's no, an untestable unknown part);
 * `touch_denied` (the owner said no touch to a candidate that declares it) caps the weight at W_NONE.
 */
export function confirmationWeight(c) {
  if (!isObj(c) || c.success !== true) return isObj(c) && c.success === false ? PROMOTE.W_FAILED : 0;
  if (c.touch_required === true && !TOUCH_COUNTS.includes(c.touch)) return 0;
  const weight = proofWeight(c);
  return c.touch_denied === true ? Math.min(weight, PROMOTE.W_NONE) : weight;
}

/**
 * Cluster confirmations per board and say which clusters may enter the library.
 * confirmations: [{id, board, variant, fp (raw record), success, proof, plausible, digits_ok, day, approved}]
 * library: a loaded library (for the `first` and `outlier` flags), or null.
 * -> [{board, rep, fp, variant, score, sessions, days, glass, qr, approved, first, outlier, promotable, members}] sorted by board,
 * then cluster order; `glass` and `qr` count the confirmations at full weight. A single confirmation is never promotable
 * without a maintainer's approval.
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
      const full = (proof, weight) => cl.items.filter((x) => x.proof === proof && x.w === weight).length;
      const glass = full("glass", PROMOTE.W_GLASS), qr = full("qr", PROMOTE.W_QR);
      const approved = cl.items.some((x) => x.approved === true);
      const first = samples.length === 0;
      const outlier = !first && Math.min(...samples.map((s) => distance(cl.rep.rec, s.fp).d)) > 2 * K.T_DECAY;
      const byRule = score >= PROMOTE.SCORE && sessions >= PROMOTE.SESSIONS && days >= PROMOTE.DAYS && glass + qr >= 1 && !outlier;
      out.push({
        board, rep: cl.rep.id, fp: isObj(cl.rep.fp) ? knownRecord(cl.rep.fp) : null, variant: cl.rep.variant ?? null, score, sessions, days, glass, qr,
        approved, first, outlier, promotable: byRule || (approved && glass + qr >= 1), members: cl.items.map((x) => x.id ?? null),
      });
    }
  }
  return out;
}
