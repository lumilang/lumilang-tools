// What a setup attempt saw and what to try next (display-fleet research/setup-sessions-2026-10/DESIGN.md §2, §3):
// the setup line's fields, the `obs/1` observation vocabulary, the rule table from observations to the next line,
// the touch test's raw evidence (HW-75) and the touch transform it implies. No dependencies; python/board_setup.py
// is its twin and both are held to vectors/{setup_line,compose_line,observations,setup_rules,touch_evidence,touch_fit}.json.
// @req SRV-35 @req SRV-36 @req HW-75 @req SRV-89 @req HW-149
import { secretKey } from "./index.js";
import SCHEMA from "./setup_fields.json" with { type: "json" };

export const OBS_SCHEMA = "obs/1";
export const RULES_VERSION = "rules/1";
export const FIT_VERSION = "touch-fit/1";
export const OBS_MAX = 32;
export const OBS_TEXT_MAX = 200;
export const EVENTS_MAX = 24;

// ---------------------------------------------------------------------------------------------- the setup line

/**
 * One row of setup_fields.json: the schema the panel's table, both twins and the composers are held to (HW-149).
 * @typedef {{key: string, kind: string, count?: number, size?: number, words?: string[], word_caps?: Record<string, string>,
 *   range?: number[], min?: Record<string, number>, unit?: string, default?: string | null, default_from?: string, member: string,
 *   nvs: string[], confirm: "confirm" | "free", cap: string, need: string | Record<string, string>, pins?: boolean,
 *   complete?: boolean, lack?: string, req?: string[], note?: string, help: string}} SetupField
 */
/** A line body's limit: the panel's 511 bytes hold the `setup ` verb too. */
export const LINE_MAX = SCHEMA.line_max - SCHEMA.verb.length;
export const BODY_MAX = SCHEMA.body_max;
/** key -> its row, in the panel's table order. */
export const SETUP_FIELDS = Object.freeze(Object.fromEntries(SCHEMA.fields.map((row) => [row.key, Object.freeze(row)])));
const KEYS = Object.keys(SETUP_FIELDS);
/** Fields that hold GPIOs of the chip (-1: none); expander pins (`expio`) are the expander's. */
export const PIN_FIELDS = Object.freeze(SCHEMA.fields.filter((row) => row.pins).map((row) => row.key));
const FORBIDDEN = new Set(["mac", "ssid", "pass"]);
const WORD = /^[\x21-\x7e]{1,64}$/;
const INT = /^-?(?:[0-9]{1,9}|0x[0-9a-fA-F]{1,8})$/;
const BOARD = /^[A-Za-z0-9:_.-]{1,31}$/;

const toInt = (v) => (v.includes("x") ? parseInt(v, 16) : parseInt(v, 10));
/** panel_setup.c's pwr= (board_io_power_parse): 1-4 GPIO:level pairs, GPIO 0-48 without a leading zero, each GPIO once. */
const POWER = /^(?:[0-9]|[1-3][0-9]|4[0-8]):[01](?:,(?:[0-9]|[1-3][0-9]|4[0-8]):[01]){0,3}$/;
const powerOk = (v) => POWER.test(v) && new Set(v.split(",").map((pair) => pair.split(":")[0])).size === v.split(",").length;
/** panel_setup.c's out= (board_io_out_parse): 1-4 `relay:G:L` or `rgb:R:G:B:L` (one rgb at most) with an optional boot word, GPIO 0-48 without a leading zero, each GPIO once;
 * the boot word alone is read tolerantly (an unknown one means off), so any word of 1-8 letters, digits or underscores passes. */
const PIN = "(?:[0-9]|[1-3][0-9]|4[0-8])";
const OUTPUT = new RegExp(`^(?:relay:${PIN}|rgb:${PIN}:${PIN}:${PIN}):[01](?::[A-Za-z0-9_]{1,8})?$`);
const outputPins = (/** @type {string} */ value) => value.split(",").flatMap((item) => item.split(":").slice(1, item.startsWith("rgb") ? 4 : 2));
const outputsOk = (v) => v.split(",").length <= 4 && v.split(",").every((item) => OUTPUT.test(item)) && v.split(",").filter((item) => item.startsWith("rgb")).length <= 1
  && new Set(outputPins(v)).size === outputPins(v).length;
/** panel_setup.c's wake= (wake_line_parse): 1-8 `id.class.pin.level.pull.modes.action` tokens, a pin 0-63 or `-`, each id and each pin once, at most 96 bytes.
 * id 1-8 of a-z 0-9 _; class g gpio, t touch, s serial, n network, x expander, m pmic, r rtc alarm, i motion, p presence, v voice, u ulp, c touch pad;
 * level l low, h high, e edge; pull n none, u up, d down, x external; modes a active, o display off, l light, d deep, h hibernate, p power off alarm, in that order;
 * action c consume press, d display on, s service link, h hold awake, p power off, k check in, i ignore. */
const WAKE_TOKEN = /^[a-z0-9_]{1,8}\.[gtsnxmripvuc]\.(?:[0-9]|[1-5][0-9]|6[0-3]|-)\.[lhe]\.[nudx]\.(?=[aoldhp])a?o?l?d?h?p?\.[cdshpki]$/;
const wakeParts = (/** @type {string} */ value, /** @type {number} */ at) => value.split(",").map((token) => token.split(".")[at]);
const wakePins = (/** @type {string} */ value) => wakeParts(value, 2).filter((pin) => pin !== "-");
const wakeOk = (v) => v.length <= 96 && v.split(",").length <= 8 && v.split(",").every((token) => WAKE_TOKEN.test(token))
  && new Set(wakeParts(v, 0)).size === v.split(",").length && new Set(wakePins(v)).size === wakePins(v).length;
/** An I2C address 0x08-0x77, as part= and exhold= write it. */
const ADDRESS = "0[xX](?:0[89a-fA-F]|[1-6][0-9a-fA-F]|7[0-7])";
/** panel_setup.c's part= (board_io_part_parse): `chip:bus:address:interrupt` then the chip's values, one chip of each purpose and each bus address once;
 * bus touch (the line's tsda/tscl) or `sda.scl` (two different GPIOs 0-48 of another I2C bus), interrupt GPIO 0-48 or `-`; ina226 values: shunt micro-ohms,
 * orientation 1|-1|0, cells 1-8; the clocks, the light sensor and the motion sensor take none. */
const PART_HEAD = `(?:touch|${PIN}\\.${PIN}):${ADDRESS}:(?:${PIN}|-)`;
const PART = new RegExp(`^(?:ina226:${PART_HEAD}:[1-9][0-9]{0,6}:(?:1|-1|0):[1-8]|(?:rx8130|pcf85063|pcf8563|veml7700|bmi270|icm42670|cores3bl|ws206pwr):${PART_HEAD})$`);
const PART_PURPOSE = { ina226: "power monitor", rx8130: "clock", pcf85063: "clock", pcf8563: "clock", veml7700: "light sensor", bmi270: "motion sensor", icm42670: "motion sensor", cores3bl: "panel rail", ws206pwr: "panel rail" };
/** An item's own bus pins, [] on the touch pair. */
const partBus = (/** @type {string} */ item) => { const bus = item.split(":")[1]; return bus === "touch" ? [] : bus.split("."); };
const partPins = (/** @type {string} */ value) => value.split(",").flatMap((item) => [item.split(":")[3], ...partBus(item)]).filter((pin) => pin !== "-");
const partsOk = (v) => {
  const items = v.split(",");
  return items.every((item) => PART.test(item) && new Set(partBus(item)).size === partBus(item).length) && new Set(items.map((item) => PART_PURPOSE[item.split(":")[0]])).size === items.length
    && new Set(items.map((item) => item.toLowerCase().split(":").slice(1, 3).join(":"))).size === items.length;
};
/** panel_setup.c's bsense= (board_io_sense_parse): charging, external power and a fitted cell in that order, 1-3 items, each `G:L` (GPIO 0-48 read at
 * level 0 or 1), `current_sign` (the power monitor's current) or `-` (not read), not all `-`. */
const SENSE = new RegExp(`^(?:${PIN}:[01]|current_sign|-)(?:,(?:${PIN}:[01]|current_sign|-)){0,2}$`);
const SENSE_ROLES = Object.freeze(["charging", "external", "present"]);
const senseOk = (/** @type {string} */ v) => SENSE.test(v) && v.split(",").some((item) => item !== "-");
const sensePins = (/** @type {string} */ value) => value.split(",").filter((item) => item.includes(":")).map((item) => item.split(":")[0]);
/** knob= ends in the changes a click, which are no GPIO. */
const knobPins = (/** @type {string} */ value) => value.split(",").slice(0, 2);
const firstPins = (/** @type {string} */ value) => value.split(",").map((item) => item.split(":")[0]);
/** A pin field's GPIO texts, by key; every other pin field names its pin first in each item. */
const PIN_TEXTS = new Map([["out", outputPins], ["part", partPins], ["wake", wakePins], ["bsense", sensePins], ["knob", knobPins]]);
/** panel_setup.c's exhold= (board_io_expander_holds_parse): 1-4 0xAA:P:L, address 0x08-0x77, pin 0-15, each address and pin once. */
const HOLD = `${ADDRESS}:(?:[0-9]|1[0-5]):[01]`;
const HOLDS = new RegExp(`^${HOLD}(?:,${HOLD}){0,3}$`);
/** panel_setup.c's tcal= (xpt2046_fit.h xpt_cal_ok): x0,x1,y0,y1,swap, each axis spanning 400 counts, swap 0 or 1. */
const fitOk = (v) => {
  const parts = v.split(",");
  if (parts.length !== 5 || !parts.every((p) => INT.test(p))) return false;
  const [x0, x1, y0, y1, swap] = parts.map(toInt);
  return Math.abs(x1 - x0) >= 400 && Math.abs(y1 - y0) >= 400 && (swap === 0 || swap === 1);
};
const holdsOk = (v) => HOLDS.test(v) && new Set(v.toLowerCase().split(",").map((hold) => hold.split(":").slice(0, 2).join(":"))).size === v.split(",").length;

/** A value of its row's kind; the kinds' own checks are code (panel_setup.c's parsers), the sets and limits are the row's. */
function valueOk(row, value) {
  if (row.words) return row.words.includes(value);
  switch (row.kind) {
    case "bool": return value === "0" || value === "1";
    case "int": case "byte": case "aspect": return INT.test(value) && (!row.range || (toInt(value) >= row.range[0] && toInt(value) <= row.range[1]));
    case "power": return powerOk(value);
    case "outputs": return outputsOk(value);
    case "wake": return wakeOk(value);
    case "parts": return partsOk(value);
    case "fit": return fitOk(value);
    case "holds": return holdsOk(value);
    case "sense": return senseOk(value);
    case "list": case "rgb": {
      const parts = value.split(",");
      return (row.kind === "rgb" ? parts.length === row.count : parts.length <= row.count) && parts.every((part) => INT.test(part));
    }
    default: return WORD.test(value) && value.length < row.size && !value.includes('"') && !value.includes("\\");
  }
}

/** HW-40: `tsck` and `tmosi` give the touch chip an SPI bus of its own, which works only whole: both, its data line and its chip select.
 * A line without `id` changes only the fields it names, so the panel judges the whole of that one. */
const TOUCH_BUS = Object.freeze(["tsck", "tmosi", "tmiso", "tcs"]);
/** The touch keys an image that cannot open TOUCH_BUS gets none of: it would look for the touch on the display's pins. */
const TOUCH_KEYS = Object.freeze([...TOUCH_BUS, "tctrl", "tcal"]);
const stated = (/** @type {Record<string, string>} */ fields, /** @type {string} */ key) => Object.hasOwn(fields, key) && toInt(fields[key]) >= 0;
const ownTouchBus = (/** @type {Record<string, string>} */ fields) => stated(fields, "tsck") || stated(fields, "tmosi");

/** A coprocessor's declared lines: its own pins are never `pin_reserved`. */
const COPROCESSOR_FIELDS = new Set(["sdio", "colink"]);

/**
 * A setup line -> {ok, errors, fields, board}: only the panel's own keys, each once, each value of its kind; `mac`,
 * `ssid`, `pass` and secret-like keys are `forbidden`. `pins` (a record's parsed pins) adds the chip's check: a
 * GPIO the chip lacks is `pin_absent`, one the record marks `R` (flash, PSRAM, console, native USB) `pin_reserved`;
 * `sdio` and `colink` are a coprocessor's declared lines, so their own pins are never `pin_reserved` (another field using one still is).
 * @param {unknown} line
 * @param {Record<string, {c: string}> | null} [pins]
 */
export function parseLine(line, pins = null) {
  const errors = [], fields = {};
  // ASCII only, so a length is the same in both languages.
  if (typeof line !== "string" || line.length > LINE_MAX || !/^[\x20-\x7e]*$/.test(line)) return { ok: false, errors: ["line:value"], fields: {}, board: null };
  for (const word of line.split(" ").filter(Boolean)) {
    const at = word.indexOf("="), key = at > 0 ? word.slice(0, at) : word, value = at > 0 ? word.slice(at + 1) : "";
    const k = key.slice(0, 16);
    if (FORBIDDEN.has(key.toLowerCase())) errors.push(`line.${k}:forbidden`);
    else if (!Object.hasOwn(SETUP_FIELDS, key)) errors.push(`line.${k}:${secretKey(key) ? "forbidden" : "unknown"}`);
    else if (Object.hasOwn(fields, key)) errors.push(`line.${key}:repeated`);
    else if (!valueOk(SETUP_FIELDS[key], value)) errors.push(`line.${key}:value`);
    else fields[key] = value;
  }
  if (!fields.id || !BOARD.test(fields.id) || fields.id.length >= SETUP_FIELDS.id.size) errors.push("line.id:required");
  if (fields.id && ownTouchBus(fields)) for (const key of TOUCH_BUS) if (!stated(fields, key) && !errors.includes(`line.${key}:value`)) errors.push(`line.${key}:required`);
  if (pins) {
    for (const key of PIN_FIELDS) {
      if (!Object.hasOwn(fields, key)) continue;
      const gpios = (PIN_TEXTS.get(key) ?? firstPins)(fields[key]).map(toInt).filter((g) => g >= 0);
      if (gpios.some((g) => !Object.hasOwn(pins, String(g)))) errors.push(`line.${key}:pin_absent`);
      else if (!COPROCESSOR_FIELDS.has(key) && gpios.some((g) => pins[String(g)].c === "R")) errors.push(`line.${key}:pin_reserved`);
    }
  }
  const unique = [...new Set(errors)];
  return { ok: unique.length === 0, errors: unique, fields, board: fields.id ?? null };
}

/** The fields in panel_setup.c's order, one space apart: the form a configuration's content address is taken of. */
export function normaliseLine(line) {
  const p = parseLine(line);
  return p.ok ? KEYS.filter((k) => Object.hasOwn(p.fields, k)).map((k) => `${k}=${p.fields[k]}`).join(" ") : null;
}

/** panel.h's `sig` slots per bus; a bus not listed names its slots `sig<n>`. */
const SIG_ROLES = Object.freeze({ spi: ["sck", "mosi", "miso", "cs", "dc", "rst", "bl", "busy"], i80: ["wr", "rd", "dc", "cs", "rst", "bl"],
  rgb: ["de", "vsync", "hsync", "pclk", "bl"], dsi: ["rst", "bl"] });
const ONE_ROLE = Object.freeze({ tsda: "touch_sda", tscl: "touch_scl", trst: "touch_rst", tirq: "touch_int", tcs: "touch_cs", tmiso: "touch_miso", tsck: "touch_sck", tmosi: "touch_mosi" });
const LIST_ROLES = Object.freeze({ ispi: ["ispi_cs", "ispi_sck", "ispi_sda"], expbus: ["exp_sda", "exp_scl"],
  sdio: ["sdio_clk", "sdio_cmd", "sdio_d0", "sdio_d1", "sdio_d2", "sdio_d3", "sdio_reset"], colink: ["colink_tx", "colink_rx"], knob: ["knob_a", "knob_b"] });
const range = (/** @type {string} */ p, /** @type {number} */ n) => Array.from({ length: n }, (_, i) => `${p}${i}`);
/** The roles of the four `out` entries: a relay has one pin, an RGB LED three. */
const OUTPUT_ROLES = range("output", 4).flatMap((name) => [name, `${name}_red`, `${name}_green`, `${name}_blue`]);
/** wake= pads are read, never driven. */
const WAKE_ROLES = range("wake", 8);
/** part= interrupt pins are read, never driven; a part's own bus pins are driven. */
const PART_ROLES = range("part", 4);
const PART_BUS_ROLES = range("part", 4).flatMap((name) => [`${name}_sda`, `${name}_scl`]);
/** Roles the panel only reads; every other role is driven by the chip. */
const READ_ROLES = new Set(["miso", "busy", "touch_int", "touch_miso", "colink_rx", "knob_a", "knob_b", ...range("key", 6), ...WAKE_ROLES, ...PART_ROLES, ...SENSE_ROLES]);
/** Every role `lineRoles` can answer. */
export const PIN_ROLES = Object.freeze([...new Set([...Object.values(SIG_ROLES).flat(), ...range("sig", 8), ...range("d", 16), ...Object.values(ONE_ROLE),
  ...Object.values(LIST_ROLES).flat(), ...range("key", 6), ...range("power", 4), ...OUTPUT_ROLES, ...WAKE_ROLES, ...PART_ROLES, ...PART_BUS_ROLES, ...SENSE_ROLES])]);

/**
 * What each GPIO of a parsed line's fields does: [{field, role, gpio, out}] in field order, `-1` left out; `data` counts to `dw`.
 * `out` is true when the chip drives the pin (every role but the panel's inputs and the keys).
 * @param {Record<string, string>} fields
 * @returns {{field: string, role: string, gpio: number, out: boolean}[]}
 */
export function lineRoles(fields) {
  /** @type {{field: string, role: string, gpio: number, out: boolean}[]} */
  const out = [];
  const add = (/** @type {string} */ field, /** @type {string} */ role, /** @type {string} */ v) => {
    const gpio = toInt(v);
    if (gpio >= 0) out.push({ field, role, gpio, out: !READ_ROLES.has(role) });
  };
  const list = (/** @type {string} */ key) => (Object.hasOwn(fields, key) ? fields[key].split(",") : []);
  const slots = SIG_ROLES[/** @type {keyof typeof SIG_ROLES} */ (fields.bus ?? "spi")] ?? [];
  list("sig").forEach((v, i) => add("sig", slots[i] ?? `sig${i}`, v));
  list("data").slice(0, Math.max(0, Object.hasOwn(fields, "dw") ? toInt(fields.dw) : 0)).forEach((v, i) => add("data", `d${i}`, v));
  for (const [key, role] of Object.entries(ONE_ROLE)) if (Object.hasOwn(fields, key)) add(key, role, fields[key]);
  for (const [key, roles] of Object.entries(LIST_ROLES)) list(key).slice(0, roles.length).forEach((v, i) => add(key, roles[i], v));
  list("keys").forEach((v, i) => add("keys", `key${i}`, v));
  list("pwr").forEach((v, i) => add("pwr", `power${i}`, v.split(":")[0]));
  if (Object.hasOwn(fields, "wake")) wakeParts(fields.wake, 2).forEach((pin, i) => { if (pin !== "-") add("wake", `wake${i}`, pin); });
  list("part").forEach((item, i) => {
    if (item.split(":")[3] !== "-") add("part", `part${i}`, item.split(":")[3]);
    partBus(item).forEach((pin, at) => add("part", `part${i}_${at ? "scl" : "sda"}`, pin));
  });
  list("bsense").forEach((item, i) => { if (item.includes(":")) add("bsense", SENSE_ROLES[i], item.split(":")[0]); });
  list("out").forEach((item, i) => {
    const [kind, ...rest] = item.split(":");
    (kind === "rgb" ? ["red", "green", "blue"] : [""]).forEach((colour, at) => add("out", colour ? `output${i}_${colour}` : `output${i}`, rest[at]));
  });
  return out;
}

/** A line with `edits` ({key: value}) applied, normalised; an absent bool reads as 0 (panel_setup.c's defaults). */
export function applyEdits(line, edits) {
  const p = parseLine(line);
  if (!p.ok) return null;
  return normaliseLine(Object.entries({ ...p.fields, ...edits }).map(([k, v]) => `${k}=${v}`).join(" "));
}

// ---------------------------------------------------------------------------------------------- the composer

const needOf = (/** @type {SetupField} */ row, /** @type {string | undefined} */ bus) =>
  typeof row.need === "string" ? row.need : (bus !== undefined && row.need[bus]) || row.need["*"];
const listOf = (/** @type {Record<string, string>} */ fields, /** @type {string} */ key) => (Object.hasOwn(fields, key) ? fields[key].split(",").map(toInt) : []);
const wired = (/** @type {number[]} */ list, /** @type {number} */ at) => (list[at] ?? -1) >= 0;

/** What the panel refuses of a whole line whose every field passed alone (panel_setup.c config_refused). */
function configProblems(/** @type {Record<string, string>} */ fields, /** @type {string[]} */ problems) {
  const bus = fields.bus, sig = listOf(fields, "sig"), rgb = listOf(fields, "rgb"), expio = listOf(fields, "expio"), link = listOf(fields, "dsi");
  for (const key of ["w", "h", ...(bus === "i80" || bus === "rgb" ? ["dw"] : [])]) if (Object.hasOwn(fields, key) && toInt(fields[key]) <= 0) problems.push(`line.${key}:value`);
  const min = SETUP_FIELDS.sig.min?.[bus];
  if (Object.hasOwn(fields, "sig") && min !== undefined) {
    if (sig.length < min) problems.push("line.sig:too_short");
    else if (bus !== "dsi" && !wired(sig, 0)) problems.push("line.sig:unwired");
  }
  if (bus === "rgb" || bus === "dsi") {
    if (Object.hasOwn(fields, "rgb") && rgb[0] <= 0) problems.push("line.rgb:value");
    if (bus === "dsi" && Object.hasOwn(fields, "dsi") && !(link[0] > 0 && link[1] > 0)) problems.push("line.dsi:value");
  }
  if (bus === "rgb") {
    if (Object.hasOwn(fields, "sig") && !(wired(sig, 1) && wired(sig, 2) && wired(sig, 3))) problems.push("line.sig:unwired");
    const initBus = listOf(fields, "ispi");   // @req HW-201: each init line on a GPIO or on its expander pin
    const lineWired = (/** @type {number} */ at) => (Object.hasOwn(fields, "exp") && wired(expio, 4 + at)) || wired(initBus, at);
    if (/^st7701/i.test(fields.ctrl ?? "") && ![0, 1, 2].every(lineWired)) problems.push("line.ispi:required");
  }
  const expanderPins = listOf(fields, "expbus");
  if (Object.hasOwn(fields, "exp") && !(wired(expanderPins, 0) && wired(expanderPins, 1))) problems.push("line.expbus:required");
  if (fields.epd === "tricolour" && fields.epdopt !== "bwr" && fields.epdopt !== "bwy") problems.push("line.epdopt:required");
}

/** The fields a board should state and the line lacks, with what the panel does without them: [{field, why}]. */
function lacksOf(/** @type {Record<string, string>} */ fields) {
  const lacks = [], grouped = new Set();
  for (const [name, group] of Object.entries(SCHEMA.groups)) {
    group.any.flat().forEach((key) => grouped.add(key));
    if (!group.any.some((keys) => keys.every((key) => Object.hasOwn(fields, key)))) lacks.push({ field: name, why: group.lack });
  }
  for (const row of SCHEMA.fields) {
    if (needOf(row, fields.bus) !== "expected" || grouped.has(row.key)) continue;
    if (!Object.hasOwn(fields, row.key) || (row.complete && listOf(fields, row.key).some((item) => item < 0))) lacks.push({ field: row.key, why: row.lack ?? "" });
  }
  for (const rule of SCHEMA.expect_with) {
    if (!rule.when.some((key) => Object.hasOwn(fields, key))) continue;
    for (const key of rule.keys) if (!Object.hasOwn(fields, key)) lacks.push({ field: key, why: rule.lack });
  }
  return lacks;
}

/**
 * The setup line for a board's fields (key -> string, number, boolean or an array of them): the fields in the schema's order,
 * `dmm` derived whenever a size is stated, every field the bus requires present and the line the panel accepts. `lacks` lists
 * what a board should state and the line omits; `options.caps` (the image's `setup_<key>` capabilities) drops what it does not
 * read into `dropped`. The body is at most BODY_MAX bytes: the sender adds `mac=`, `fp=` and `share=`, then `sealLine`.
 * @param {Record<string, unknown>} input
 * @param {{caps?: string[]}} [options]
 * @returns {{ok: boolean, errors: string[], line: string | null, lacks: {field: string, why: string}[], dropped: string[]}}
 */
export function composeLine(input, options = {}) {
  const words = Object.entries(input).filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => `${key}=${Array.isArray(value) ? value.join(",") : typeof value === "boolean" ? Number(value) : value}`);
  const parsed = parseLine(words.join(" "));
  const refused = (/** @type {string[]} */ errors) => ({ ok: false, errors, line: null, lacks: [], dropped: [] });
  if (!parsed.ok) return refused(parsed.errors);
  const fields = parsed.fields, problems = [], dropped = [];
  const { from: [width, height], tolerance_mm: tolerance, limit_mm: limit } = SCHEMA.derive.dmm;
  for (const key of [width, height]) if (Object.hasOwn(fields, key) && !(toInt(fields[key]) > 0 && toInt(fields[key]) <= limit)) problems.push(`line.${key}:value`);
  if (Object.hasOwn(fields, width) !== Object.hasOwn(fields, height)) problems.push(`line.${Object.hasOwn(fields, width) ? height : width}:required`);
  else if (Object.hasOwn(fields, width) && !problems.length) {
    const derived = Math.floor(Math.sqrt(toInt(fields[width]) ** 2 + toInt(fields[height]) ** 2) + 0.5);
    if (Object.hasOwn(fields, "dmm") && Math.abs(toInt(fields.dmm) - derived) > tolerance) problems.push("line.dmm:size_disagrees");
    fields.dmm = String(derived);
  }
  if (options.caps) {
    const have = new Set(options.caps), own = ownTouchBus(fields);
    for (const key of Object.keys(fields)) {
      const row = SETUP_FIELDS[key], wordCap = row.word_caps?.[fields[key]];
      if ((row.cap !== "baseline" && !have.has(row.cap)) || (wordCap && !have.has(wordCap))) { dropped.push(key); delete fields[key]; }
    }
    if (own && !ownTouchBus(fields)) for (const key of TOUCH_KEYS) if (Object.hasOwn(fields, key)) { dropped.push(key); delete fields[key]; }
  }
  for (const row of SCHEMA.fields) {
    if (needOf(row, fields.bus) === "required" && !Object.hasOwn(fields, row.key)) problems.push(`line.${row.key}:required`);
  }
  if (fields.bus) configProblems(fields, problems);
  const line = KEYS.filter((key) => Object.hasOwn(fields, key)).map((key) => `${key}=${fields[key]}`).join(" ");
  if (new TextEncoder().encode(line).length > BODY_MAX) problems.push("line:too_long");
  const errors = [...new Set(problems)];
  return { ok: errors.length === 0, errors, line: errors.length ? null : line, lacks: errors.length ? [] : lacksOf(fields), dropped };
}

/**
 * `len=N` in front of a composed line, N its UTF-8 bytes: the panel (HW-147) refuses a line that arrives with a different count.
 * @param {string} line
 */
export function sealLine(line) {
  return `len=${new TextEncoder().encode(line).length} ${line}`;
}

// ---------------------------------------------------------------------------------------------- observations

const FLAG = "flag", DEG = "deg", COUNT = "count", BOOLV = "bool", TEXT = "text", OFFSET = "offset", SHAPE = "shape";
const U = ["user"], M = ["measured"], UD = ["user", "derived"];
/** obs/1: kind -> [value type, origins]. A kind is only ever added; its meaning never changes within obs/1. */
export const OBS_KINDS = Object.freeze({
  "screen.blank": [FLAG, U], "screen.white": [FLAG, U], "screen.black": [FLAG, U],
  "backlight.on": [FLAG, U], "backlight.off": [FLAG, U],
  "colour.inverted": [FLAG, U], "colour.swapped": [FLAG, U], "colour.byteswapped": [FLAG, U],
  "image.mirrored_x": [FLAG, U], "image.mirrored_y": [FLAG, U], "image.rotated": [DEG, U],
  "image.shifted": [FLAG, U], "image.garbled": [FLAG, U], "image.partial": [FLAG, U], "image.shape": [SHAPE, U],
  "touch.none": [FLAG, UD], "touch.offset": [OFFSET, UD], "touch.mirrored_x": [FLAG, UD], "touch.mirrored_y": [FLAG, UD],
  "touch.swapped": [FLAG, UD], "ok": [FLAG, U], "text": [TEXT, U],
  "panel.frames": [COUNT, M], "panel.init_errors": [COUNT, M], "panel.flush_errors": [COUNT, M],
  "touch.samples": [COUNT, M], "touch.errors": [COUNT, M], "touch.answering": [BOOLV, M], "test.elapsed_ms": [COUNT, M],
});
const OBS_FIELDS = ["kind", "value", "origin", "rule"];
const RULE_ID = /^[a-z-]{1,24}\/\d{1,4}$/;
const isInt = (x) => typeof x === "number" && Number.isInteger(x);
const isObj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const codePoints = (s) => [...s].length;

function obsValueOk(type, v, origin) {
  if (type === SHAPE) return typeof v === "string" && Object.hasOwn(SHAPES, v);
  if (type === FLAG) return v === true;
  if (type === DEG) return v === 90 || v === 180 || v === 270;
  if (type === COUNT) return isInt(v) && v >= 0 && v <= 2147483647;
  if (type === BOOLV) return typeof v === "boolean";
  if (type === TEXT) return typeof v === "string" && codePoints(v) >= 1 && codePoints(v) <= OBS_TEXT_MAX && !/[\x00-\x1f\x7f]/.test(v);
  if (origin === "user") return v === true;
  return isObj(v) && Object.keys(v).sort().join() === "dx,dy" && [v.dx, v.dy].every((d) => isInt(d) && Math.abs(d) <= 65535);
}

/**
 * An attempt's observations -> {ok, errors, observations}: each `{kind, value, origin, rule?}` of obs/1, `rule`
 * exactly on derived ones; an unknown kind or key is refused, one kind per origin, one free text, at most OBS_MAX.
 */
export function checkObservations(list) {
  if (!Array.isArray(list)) return { ok: false, errors: ["observations:value"], observations: [] };
  if (list.length > OBS_MAX) return { ok: false, errors: ["observations:too_many"], observations: [] };
  const errors = [], out = [], seen = new Set();
  list.forEach((o, i) => {
    if (!isObj(o)) return void errors.push(`${i}:value`);
    const extra = Object.keys(o).filter((k) => !OBS_FIELDS.includes(k)).sort();
    if (extra.length) return void errors.push(`${i}.${extra[0].slice(0, 16)}:unknown`);
    const spec = typeof o.kind === "string" && Object.hasOwn(OBS_KINDS, o.kind) ? OBS_KINDS[o.kind] : null;
    if (!spec) return void errors.push(`${i}.kind:unknown`);
    if (!spec[1].includes(o.origin)) return void errors.push(`${i}.origin:value`);
    if (!obsValueOk(spec[0], o.value, o.origin)) return void errors.push(`${i}.value:value`);
    if ((o.origin === "derived") !== ("rule" in o)) return void errors.push(`${i}.rule:${o.origin === "derived" ? "required" : "unknown"}`);
    if ("rule" in o && !(typeof o.rule === "string" && RULE_ID.test(o.rule))) return void errors.push(`${i}.rule:value`);
    const id = `${o.kind}/${o.origin}`;
    if (seen.has(id)) return void errors.push(`${i}.kind:repeated`);
    seen.add(id);
    out.push({ kind: o.kind, value: o.value, origin: o.origin, ...("rule" in o ? { rule: o.rule } : {}) });
  });
  return { ok: errors.length === 0, errors, observations: errors.length ? [] : out };
}

// ---------------------------------------------------------------------------------------------- the rule table

/**
 * rules/1: an observation (and its value) -> the fields to flip. Every rule names fields the panel has; the touch
 * kinds have no rule, because the panel turns touch with the same three flags as the picture, so flipping one for
 * touch would turn a right picture wrong (BLOCKED says so).
 */
export const RULES = Object.freeze([
  { id: "invert", kind: "colour.inverted", flip: ["invert"] },
  { id: "bgr", kind: "colour.swapped", flip: ["bgr"] },
  { id: "mirror-x", kind: "image.mirrored_x", flip: ["mirror_x"] },
  { id: "mirror-y", kind: "image.mirrored_y", flip: ["mirror_y"] },
  { id: "rotated-90", kind: "image.rotated", value: 90, flip: ["swap_xy", "mirror_x"] },
  { id: "rotated-180", kind: "image.rotated", value: 180, flip: ["mirror_x", "mirror_y"] },
  { id: "rotated-270", kind: "image.rotated", value: 270, flip: ["swap_xy", "mirror_y"] },
  { id: "backlight-off", kind: "backlight.off", flip: ["bl_low"] },
  { id: "blank", kind: "screen.blank", flip: ["bl_low"] },
  { id: "swap-bytes", kind: "image.garbled", bus: ["spi", "qspi", "i80"], flip: ["swap_bytes"] },
  // @req SRV-80 - the four fills named as a byte swap shows them (blue green, red blue, green red): a picture drew, its two bytes the other way.
  { id: "swap-bytes-colour", kind: "colour.byteswapped", bus: ["spi", "qspi", "i80"], flip: ["swap_bytes"] },
]);
/**
 * The shapes a letter F takes on the glass (the probe's `draw letter` answers), as [swap_xy, mirror_x, mirror_y]: the
 * RGB driver swaps the axes first and mirrors the result, so a point lands at mirror(swap(point)).
 */
export const SHAPES = Object.freeze({
  mirror_x: [0, 1, 0], upside_down: [0, 1, 1], mirror_y: [0, 0, 1], turn_cw: [1, 1, 0], turn_ccw: [1, 0, 1], transpose: [1, 0, 0], transpose_anti: [1, 1, 1],
});
const after = (a, b) => [a[0] ^ b[0], a[1] ^ (a[0] ? b[2] : b[1]), a[2] ^ (a[0] ? b[1] : b[2])];
/** The three flags that draw the picture upright, from the flags it was drawn with and the shape the person saw. */
export const shapeFlags = (flags, shape) => after(flags, SHAPES[shape][0] ? [1, SHAPES[shape][2], SHAPES[shape][1]] : SHAPES[shape]);
const SHAPE_KEYS = ["swap_xy", "mirror_x", "mirror_y"];
/** The triple that draws what the shown rotation turns and then `flags` draw: each quarter turn (x, y) -> (max - y, x) is [swap, mirror_x] first (HW-70). */
export function turnedFlags(flags, degrees) {
  return after(flags, [[0, 0, 0], [1, 1, 0], [0, 1, 1], [1, 0, 1]][(((Math.trunc(degrees / 90) % 4) + 4) % 4)]);   // after(a, b): b draws first, then a
}
/** The rotation the panel shows: `rot`, else the mounting `rotm` (HW-70). */
export const shownDegrees = (fields) => Number(fields.rot ?? fields.rotm ?? 0);
const TOUCH_BLOCKED = "touch turns with the picture's swap_xy/mirror_x/mirror_y; the setup line has no touch-only field";
export const BLOCKED = Object.freeze({
  "touch.mirrored_x": TOUCH_BLOCKED, "touch.mirrored_y": TOUCH_BLOCKED, "touch.swapped": TOUCH_BLOCKED, "touch.offset": TOUCH_BLOCKED,
});
const NOT_SYMPTOMS = new Set(["ok", "text"]);

/**
 * The next line to try after an attempt on `line` with these (checked) observations -> {ok, errors, line, rules,
 * flip, blocked, unruled}: every matching rule's fields flipped once (a field two rules name flips once), `line`
 * null when nothing applies; `blocked` the observed kinds no field can fix, `unruled` the symptoms with no rule.
 */
export function nextLine(line, observations) {
  const p = parseLine(line), c = checkObservations(observations);
  const errors = [...p.errors, ...c.errors.map((e) => `observations.${e}`)];
  if (errors.length) return { ok: false, errors, line: null, rules: [], flip: [], blocked: [], unruled: [] };
  const bus = p.fields.bus ?? null;
  const rules = [], flip = new Set(), blocked = [], unruled = [];
  const wired = {};
  for (const o of c.observations) {
    if (OBS_KINDS[o.kind][1] === M || NOT_SYMPTOMS.has(o.kind)) continue;
    if (o.kind === "image.shape") {
      // The probe drew the turned picture through one triple; the shape seen there is undone on that triple, and the wiring is what turns back to it.
      const degrees = shownDegrees(p.fields), drawn = turnedFlags(SHAPE_KEYS.map((k) => (p.fields[k] === "1" ? 1 : 0)), degrees);
      turnedFlags(shapeFlags(drawn, o.value), -degrees).forEach((v, i) => { wired[SHAPE_KEYS[i]] = String(v); });
      rules.push(`shape-${o.value.replaceAll("_", "-")}`);
      continue;
    }
    const hit = RULES.filter((r) => r.kind === o.kind && (r.value === undefined || r.value === o.value) && (!r.bus || r.bus.includes(bus)));
    for (const r of hit) if (!rules.includes(r.id)) { rules.push(r.id); r.flip.forEach((f) => flip.add(f)); }
    if (!hit.length && Object.hasOwn(BLOCKED, o.kind)) { if (!blocked.some((b) => b.kind === o.kind)) blocked.push({ kind: o.kind, why: BLOCKED[o.kind] }); }
    else if (!hit.length && !unruled.includes(o.kind)) unruled.push(o.kind);
  }
  for (const k of SHAPE_KEYS) if (k in wired && wired[k] !== (p.fields[k] === "1" ? "1" : "0")) flip.add(k);
  const fields = KEYS.filter((k) => flip.has(k));
  const edits = Object.fromEntries(fields.map((k) => [k, k in wired ? wired[k] : p.fields[k] === "1" ? "0" : "1"]));
  return { ok: true, errors: [], line: fields.length ? applyEdits(line, edits) : null, rules, flip: fields, blocked, unruled };
}

// ---------------------------------------------------------------------------------------------- touch evidence

/** HW-75's corners, in the panel's numbering (screen_confirm.h confirm_corner_t). */
export const CORNERS = Object.freeze(["top-left", "top-right", "bottom-right", "bottom-left"]);
const EVIDENCE_KEYS = ["w", "h", "dpi", "target", "round", "rotation", "order", "counters", "events", "dropped"];
const DENSITY_KEYS = ["dpi_x", "dpi_y"];
const COUNTER_KEYS = ["frames", "touch_samples", "touch_errors"];
const intIn = (x, lo, hi) => isInt(x) && x >= lo && x <= hi;

/**
 * The panel's touch-test evidence (screen/1 `result.evidence`, HW-75; `dpi_x`/`dpi_y` optional, HW-95) ->
 * {ok, errors, events}: events as `{target, shown_ms, down_ms, up_ms, raw: {x, y} | null, mapped: {x, y},
 * strength | null, hit}` from the panel's tuples [shown, down, up, raw x, raw y, x, y, strength, corner, hit]
 * (-1: not known).
 */
export function checkEvidence(e) {
  if (!isObj(e)) return { ok: false, errors: ["evidence:value"], events: [] };
  const errors = [];
  const known = [...EVIDENCE_KEYS, ...DENSITY_KEYS];
  for (const k of Object.keys(e).sort()) if (!known.includes(k)) errors.push(`evidence.${k.slice(0, 16)}:unknown`);
  for (const k of EVIDENCE_KEYS) if (!(k in e)) errors.push(`evidence.${k}:required`);
  if (errors.length) return { ok: false, errors, events: [] };
  if (!intIn(e.w, 1, 4096)) errors.push("evidence.w:value");
  if (!intIn(e.h, 1, 4096)) errors.push("evidence.h:value");
  if (!intIn(e.dpi, 0, 2000)) errors.push("evidence.dpi:value");
  for (const k of DENSITY_KEYS)
    if (k in e && !(typeof e[k] === "number" && e[k] >= 0 && e[k] <= 2000)) errors.push(`evidence.${k}:value`);
  if (!intIn(e.target, 1, 1024)) errors.push("evidence.target:value");
  if (typeof e.round !== "boolean") errors.push("evidence.round:value");
  if (![0, 90, 180, 270].includes(e.rotation)) errors.push("evidence.rotation:value");
  if (!Array.isArray(e.order) || e.order.length !== 4 || !e.order.every((x) => intIn(x, 0, 3)) || new Set(e.order).size !== 4)
    errors.push("evidence.order:value");
  if (!isObj(e.counters) || Object.keys(e.counters).sort().join() !== [...COUNTER_KEYS].sort().join() ||
      !COUNTER_KEYS.every((k) => intIn(e.counters[k], 0, 4294967295))) errors.push("evidence.counters:value");
  if (!intIn(e.dropped, 0, 100000)) errors.push("evidence.dropped:value");
  if (!Array.isArray(e.events) || e.events.length > EVENTS_MAX) errors.push("evidence.events:value");
  else e.events.forEach((t, i) => {
    if (!Array.isArray(t) || t.length !== 10 || !t.slice(0, 8).every((x) => intIn(x, -1, 65535)) || !intIn(t[8], 0, 3) || !intIn(t[9], 0, 1))
      errors.push(`evidence.events.${i}:value`);
  });
  if (errors.length) return { ok: false, errors, events: [] };
  const events = e.events.map((t) => ({
    target: t[8], shown_ms: t[0], down_ms: t[1], up_ms: t[2], raw: t[3] >= 0 && t[4] >= 0 ? { x: t[3], y: t[4] } : null,
    mapped: { x: t[5], y: t[6] }, strength: t[7] >= 0 ? t[7] : null, hit: t[9] === 1,
  }));
  return { ok: true, errors: [], events };
}

/** The top-left of a corner's target box: screen_confirm.c confirm_corner_box(), integer for integer. */
export function cornerBox(g, corner) {
  const t = g.target;
  let left = 0, top = 0, right = g.w - t, bottom = g.h - t;
  if (g.round) {
    const radius = Math.trunc(Math.min(g.w, g.h) / 2);
    const along = Math.trunc(Math.trunc(Math.trunc(radius * 72 / 100) * 7071) / 10000);
    left = Math.trunc(g.w / 2) - along - Math.trunc(t / 2);
    top = Math.trunc(g.h / 2) - along - Math.trunc(t / 2);
    right = Math.trunc(g.w / 2) + along - Math.trunc(t / 2);
    bottom = Math.trunc(g.h / 2) + along - Math.trunc(t / 2);
  }
  return { x: corner === 0 || corner === 3 ? left : right, y: corner === 0 || corner === 1 ? top : bottom };
}

/**
 * esp_lcd_touch's software transform of a controller point: mirror against the controller frame's maxima, then
 * swap. A frame w x h on screen is h x w in the controller when swapped (panel_display.c open_touch()).
 */
export function touchMap(t, w, h, p) {
  const xMax = t.swap_xy ? h : w, yMax = t.swap_xy ? w : h;
  const x = t.mirror_x ? xMax - p.x : p.x, y = t.mirror_y ? yMax - p.y : p.y;
  return t.swap_xy ? { x: y, y: x } : { x, y };
}

/** touchMap undone (screen_confirm.c confirm_touch_unmap): the controller's point for a mapped one. */
export function touchUnmap(t, w, h, p) {
  const xMax = t.swap_xy ? h : w, yMax = t.swap_xy ? w : h;
  const s = t.swap_xy ? { x: p.y, y: p.x } : p;
  return { x: t.mirror_x ? xMax - s.x : s.x, y: t.mirror_y ? yMax - s.y : s.y };
}

const TRANSFORMS = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({ swap_xy: (n & 4) > 0, mirror_x: (n & 2) > 0, mirror_y: (n & 1) > 0 }));
const quadrant = (w, h, p) => (p.y * 2 < h ? (p.x * 2 < w ? 0 : 1) : (p.x * 2 < w ? 3 : 2));
const lowerMedian = (xs) => [...xs].sort((a, b) => a - b)[Math.trunc((xs.length - 1) / 2)];
const flagsOf = (f) => ({ swap_xy: f.swap_xy === "1", mirror_x: f.mirror_x === "1", mirror_y: f.mirror_y === "1" });

/**
 * The touch transform the evidence implies, from where each press landed in the controller's frame against the
 * corner shown -> {ok, errors, used, hits, transform, ties, offset, configured}. A press without a raw point is
 * unmapped through the line's flags when the test ran at rotation 0 on a line without rot/rotm. `transform` is the
 * one of the eight swap/mirror combinations that puts the most presses in their target's quadrant, null unless
 * it is the only one and at least two presses fit; `offset` the lower-median distance from the target centres.
 * @param {any} evidence
 * @param {string | null} [line]
 */
export function fitTouch(evidence, line = null) {
  const c = checkEvidence(evidence);
  const p = line === null ? null : parseLine(line);
  const errors = [...c.errors, ...(p && !p.ok ? p.errors : [])];
  const none = { used: 0, hits: 0, transform: null, ties: 0, offset: null, configured: null };
  if (errors.length) return { ok: false, errors, ...none };
  const { w, h } = evidence;
  const upright = p && evidence.rotation === 0 && (p.fields.rot ?? "0") === "0" && (p.fields.rotm ?? "0") === "0";
  const configured = upright ? flagsOf(p.fields) : null;
  const presses = c.events.map((e) => ({ target: e.target, raw: e.raw ?? (configured ? touchUnmap(configured, w, h, e.mapped) : null) }))
    .filter((e) => e.raw);
  const scores = TRANSFORMS.map((t) => presses.filter((e) => quadrant(w, h, touchMap(t, w, h, e.raw)) === e.target).length);
  const hits = Math.max(0, ...scores), ties = scores.filter((s) => s === hits).length;
  if (hits < 2 || ties > 1) return { ok: true, errors: [], ...none, used: presses.length, hits, ties, configured };
  const transform = TRANSFORMS[scores.indexOf(hits)];
  const fit = presses.filter((e) => quadrant(w, h, touchMap(transform, w, h, e.raw)) === e.target).map((e) => {
    const m = touchMap(transform, w, h, e.raw), box = cornerBox(evidence, e.target), half = Math.trunc(evidence.target / 2);
    return { dx: m.x - box.x - half, dy: m.y - box.y - half };
  });
  const offset = { dx: lowerMedian(fit.map((d) => d.dx)), dy: lowerMedian(fit.map((d) => d.dy)) };
  return { ok: true, errors: [], used: presses.length, hits, transform, ties, offset, configured };
}

/**
 * The observations the evidence gives on its own: `measured` from the panel's counters and, where fitTouch found
 * one transform against an upright line, `derived` touch kinds for each flag it contradicts and for an offset
 * past half a target. Measured kinds are always valid obs/1; this never invents a user observation.
 * @param {any} evidence
 * @param {string | null} [line]
 */
export function evidenceObservations(evidence, line = null) {
  const c = checkEvidence(evidence);
  if (!c.ok) return { ok: false, errors: c.errors, observations: [] };
  const n = evidence.counters, out = [
    { kind: "panel.frames", value: n.frames, origin: "measured" },
    { kind: "touch.samples", value: n.touch_samples, origin: "measured" },
    { kind: "touch.errors", value: n.touch_errors, origin: "measured" },
  ];
  const f = fitTouch(evidence, line);
  if (!f.ok) return { ok: false, errors: f.errors, observations: [] };
  const d = (kind, value = true) => out.push({ kind, value, origin: "derived", rule: FIT_VERSION });
  if (f.transform && f.configured) {
    if (f.transform.swap_xy !== f.configured.swap_xy) d("touch.swapped");
    if (f.transform.mirror_x !== f.configured.mirror_x) d("touch.mirrored_x");
    if (f.transform.mirror_y !== f.configured.mirror_y) d("touch.mirrored_y");
  }
  if (f.offset && (Math.abs(f.offset.dx) * 2 > evidence.target || Math.abs(f.offset.dy) * 2 > evidence.target)) d("touch.offset", f.offset);
  return { ok: true, errors: [], observations: out };
}
