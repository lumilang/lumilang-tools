// The probe's shortlist, moved to the server (decided 2026-10-13: the API ranks, the probe measures): the candidate pin
// maps of corpus.json scored against a pin inventory; the probe no longer ranks, and unlike it a data line held low rules
// no map out. python/board_rank.py is its twin; both are held to vectors/rank.json, and test/rank.test.js to the
// shortlist a real probe run printed. @req SRV-36 @req SRV-63 @req SRV-38 @req SRV-81 @req SRV-78 @req SRV-79 @req SRV-89

import { classifyAnswer, i2cScans, identityFamily, partsNamed, touchAnswerBus, touchBus as touchBusOf } from "./device.js";
import SCHEMA from "./setup_fields.json" with { type: "json" };
import FIRMWARE_DRIVES from "./firmware-drives.json" with { type: "json" };
import { decayClass, driveOrder, foldDecay, parseDecayPins, parsePins } from "./index.js";

export const RANK_VERSION = "probe-rank/2";
export const EXPLAIN_VERSION = "rank-explain/1";
/** The size bound of `explain`: ruled-out boards kept and I2C addresses listed per list; what is cut is counted in explain.truncated. */
export const EXPLAIN_CAP = Object.freeze({ RULED_OUT: 8, ADDRESSES: 8 });

/**
 * Every number, gate and switch the ranking reads, with its allowed range; the defaults are the behaviour of production and of python/board_rank.py (which ignores a change).
 * An experiment sets overrides with setRankParams(); no production call does. Not here, by design: the tiers of backlightTier (they mirror logic.c), the ids of ASPECTS, CONSOLE_PINS, COMMON_PINS and AUXILIARY_AGREEING (data).
 * kind: int and float are closed ranges [min, max]; bool is true or false; order is a permutation of TAIL_STEPS. @req SRV-92
 */
export const RANK_PARAM_SPEC = Object.freeze({
  try_limit: { kind: "int", min: 1, max: 12, default: 6, doc: "boards on the shortlist (TRY_LIMIT, discover.c)" },
  min_credited_pins: { kind: "int", min: 0, max: 8, default: 3, doc: "loaded non-common pins before a map scores (MR-52)" },
  common_pins: { kind: "bool", default: true, doc: "false: the S3 console/JTAG pins credit a map like any other" },
  display_pin_credit: { kind: "bool", default: true, doc: "false: no loaded pin credits a map (its score is 0; the reserved rule-out stays)" },
  credit_held_high: { kind: "bool", default: true, doc: "false: a map's pin read held high does not credit it" },
  credit_held_low: { kind: "bool", default: true, doc: "false: a map's pin read held low does not credit it" },
  credit_analog: { kind: "bool", default: true, doc: "false: a map's pin read analog does not credit it" },
  credit_active: { kind: "bool", default: true, doc: "false: a map's pin read active or unstable does not credit it" },
  credit_chip_physical_pins: { kind: "bool", default: true, doc: "false: the chip's strapping, flash, USB and UART pins (PHYSICAL_PINS) do not credit a map" },
  rule_out_reserved: { kind: "bool", default: true, doc: "false: a map's pin read reserved or unmeasured no longer rules it out; keep true, it protects the probe" },
  signal_points: { kind: "int", min: 0, max: 4, default: 2, doc: "score of a loaded signal pin" },
  data_points: { kind: "int", min: 0, max: 4, default: 1, doc: "score of a loaded data pin" },
  data_low_scores: { kind: "bool", default: false, doc: "true: a data line held low credits a map" },
  memory_tolerance_mb: { kind: "int", min: 0, max: 8, default: 1, doc: "rounding allowed between flash or PSRAM sizes" },
  memory_penalty: { kind: "int", min: 0, max: 8, default: 2, doc: "points the score comparison takes off a board that is weak even if its sizes matched, per flash or PSRAM size that differs from the measured one: as much as one loaded signal pin (the score shown stays the pins')" },
  weak_below: { kind: "int", min: 0, max: 5, default: 2, doc: "agreeing aspects under which a board is weak" },
  rule_out_chip: { kind: "bool", default: true, doc: "a chip contradiction rules a board out" },
  rule_out_memory: { kind: "bool", default: true, doc: "a flash/PSRAM contradiction of a fixed module rules a board out" },
  rule_out_touch_pins: { kind: "bool", default: true, doc: "an unmeasured touch pin rules a board out" },
  rule_out_i2c: { kind: "bool", default: true, doc: "an I2C contradiction rules a board out" },
  dense_match_min: { kind: "int", min: 0, max: 6, default: 3, doc: "declared addresses an implausible bus's seen list must hold (SRV-90); 0: any implausible scan on a pair the file declares a device on" },
  dense_weight: { kind: "float", min: 0, max: 3, default: 1, doc: "evidence points of a dense-bus agreement; a full agreeing aspect is 1" },
  dense_rarity: { kind: "float", min: 0, max: 1, default: 0, doc: "share of dense_weight scaled by the matched addresses' mean log(T/df)/log(T) over the files declaring any I2C" },
  pair_alive_weight: { kind: "float", min: 0, max: 1, default: 0, doc: "evidence points when an implausible scan answered at least one address on a pair the file declares and no address matched" },
  seen_mismatch_penalty: { kind: "float", min: 0, max: 1, default: 0, doc: "evidence points taken when a dense scan on the file's pair answered and matched none of its addresses; never rules out" },
  rarity_high_divisor: { kind: "int", min: 2, max: 8, default: 4, doc: "addressRarity: weight 3 when divisor*count <= boards declaring any I2C" },
  rarity_mid_divisor: { kind: "int", min: 1, max: 4, default: 2, doc: "addressRarity: weight 2 when divisor*count <= boards declaring any I2C" },
  tail_order: { kind: "order", default: ["score", "memory_off", "i2c_weight", "aux", "touch_bus_reference"], doc: "order of the comparisons after evidence and touch_confirmed" },
  use_aux: { kind: "bool", default: true, doc: "false: auxiliary pins agreeing never decide an order" },
  pin_promotion: { kind: "bool", default: true, doc: "false: no board file is promoted on the pin inventory" },
  board_file_first: { kind: "bool", default: true, doc: "false: the one file the touch bus named is not put first" },
  backlight_filter: { kind: "bool", default: true, doc: "false: the found lamp pin removes no map" },
  epaper_filter: { kind: "bool", default: true, doc: "false: an e-paper answer removes no i80 or rgb map" },
  p4_needs_chip_i2c: { kind: "bool", default: true, doc: "false: a P4 board is offered on its map alone" },
  bus_gate: { kind: "bool", default: true, doc: "false: a map on a bus the probe cannot draw on is scored like any other (SRV-96)" },
});
const TAIL_STEPS = ["score", "memory_off", "i2c_weight", "aux", "touch_bus_reference"];
/** discover.c TRY_LIMIT: the shortlist length. */
export const TRY_LIMIT = RANK_PARAM_SPEC.try_limit.default;
export const RANK_PARAMS_DEFAULT = Object.freeze(Object.fromEntries(Object.entries(RANK_PARAM_SPEC).map(([name, spec]) => [name, spec.default])));
let params = RANK_PARAMS_DEFAULT;
/** The parameters in force. */
export const rankParams = () => params;
/** Sets the parameters (defaults for any not named; null restores them); throws on an unknown name or a value out of range; returns the ones in force. */
export function setRankParams(overrides = null) {
  const next = { ...RANK_PARAMS_DEFAULT };
  for (const [name, value] of Object.entries(overrides ?? {})) {
    const spec = RANK_PARAM_SPEC[name];
    const good = !spec ? false : spec.kind === "bool" ? typeof value === "boolean" : spec.kind === "int" ? Number.isInteger(value) && value >= spec.min && value <= spec.max
      : spec.kind === "float" ? Number.isFinite(value) && value >= spec.min && value <= spec.max : Array.isArray(value) && value.length === TAIL_STEPS.length && TAIL_STEPS.every((step) => value.includes(step));
    if (!good) throw new Error(`rank parameter ${name}=${JSON.stringify(value)} is unknown or out of range`);
    next[name] = value;
  }
  params = Object.freeze(next);
  return params;
}
/** MR-52: pins an ESP32-S3 board loads whatever its display (USB 19/20, the 38-48 cluster of JTAG, console UART and straps that reads held high on the owner's records) credit no map. @req SRV-81 */
export const COMMON_PINS = Object.freeze({ "ESP32-S3": Object.freeze([19, 20, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48]) });
/** MR-52: the loaded pins outside COMMON_PINS a map needs before any of them scores; with fewer its score is 0 and its pins aspect stays unknown. */
export const MIN_CREDITED_PINS = RANK_PARAM_SPEC.min_credited_pins.default;
const ADC_GROUND_MV = 150, PULLUP_LIFT_MV = 2000, DIVIDER_FLOOR_MV = 250, DIVIDER_CEIL_MV = 2900;
/** Rule agreement/1: a board is offered only when no aspect of its file contradicts what was detected; MEMORY_TOLERANCE_MB is the rounding allowed between sizes both state (MB, PSRAM 0 = none); WEAK_BELOW the agreeing aspects under which a board is `weak`. */
export const MEMORY_TOLERANCE_MB = RANK_PARAM_SPEC.memory_tolerance_mb.default, WEAK_BELOW = RANK_PARAM_SPEC.weak_below.default;
const ASPECTS = ["chip", "flash", "psram", "touch_pins", "i2c", "pins", "strap", "aux"];
/** Strapping, flash, USB and UART pins per chip (datasheets): they load on any board of the chip, so a reading on them says little about the display. */
const PHYSICAL_PINS = Object.freeze({
  ESP32: [0, 2, 5, 12, 15, 6, 7, 8, 9, 10, 11, 1, 3],
  "ESP32-S2": [0, 45, 46, 26, 27, 28, 29, 30, 31, 32, 19, 20, 43, 44],
  "ESP32-S3": [0, 3, 45, 46, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 19, 20, 43, 44],
  "ESP32-C3": [2, 8, 9, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
  "ESP32-P4": [34, 35, 36, 37, 38, 24, 25],
});
const LETTER_CREDIT = { held_high: "credit_held_high", held_low: "credit_held_low", analog: "credit_analog", active: "credit_active", unstable: "credit_active" };
/** Whether a pin reading credits a map: it is loaded, its letter, role and pin may credit, and it is not a common pin (MR-52). */
const credits = (inv, pin, state, isData) => scoresAsLoaded(state, isData) && params.display_pin_credit && params[LETTER_CREDIT[state]] !== false
  && (params.credit_chip_physical_pins || !(PHYSICAL_PINS[inv.chip ?? ""] ?? []).includes(pin)) && !isCommon(inv, pin);
const isCommon = (inv, pin) => params.common_pins && (COMMON_PINS[inv.chip ?? ""] ?? []).includes(pin);
/** Rule MR-51: the states in which a stated auxiliary pin (button, battery ADC, SD, LED, power enable) agrees; held low, as a ground or a panel line reads, and any other state say nothing. @req SRV-47 */
const AUXILIARY_AGREEING = ["held_high", "analog"];
const STATES = { F: "free", H: "held_high", L: "held_low", A: "analog", X: "active", U: "unstable", O: "owned", R: "reserved", B: "busy", N: "none" };

/** The probe's chip kinds: which buses its silicon can draw on (logic.c pl_bus_probe_draws). */
function chipKind(chip) {
  return { ESP32: "esp32", "ESP32-S2": "s2s3", "ESP32-S3": "s3", "ESP32-P4": "p4" }[chip] ?? "spi-only";
}
/** Whether the detection probe can draw a test image on a bus of a chip: the buses its hello reported (drawsReported) when it reported any, else the table below, which holds for a probe that predates the report (HW-153). */
export function probeDraws(bus, chip, reported = null) {
  if (reported) return reported.includes(bus);
  const k = chipKind(chip);
  if (bus === "spi" || bus === "qspi") return true;
  if (bus === "i80") return k !== "spi-only";
  if (bus === "rgb") return k === "s3" || k === "p4";
  return bus === "dsi" && k === "p4";
}
/** A bus the probe cannot draw on but whose board is still offered, on its chip's I2C answers (SRV-89): every bus on a P4. */
export function offerable(bus, chip, reported = null) {
  return probeDraws(bus, chip, reported) || chipKind(chip) === "p4";
}
/** `{ draws }` when a hello reported them, else nothing: the inventory of a probe that predates the report is unchanged. */
const reportedDraws = (lines, chip) => { const draws = drawsReported(lines, chip); return draws ? { draws } : {}; };
/** The buses the latest probe hello of the lines reports drawing on, those the chip has a peripheral for, else null (a probe that predates the report). @req HW-153 */
export function drawsReported(lines, chip) {
  const hello = [...(lines ?? [])].reverse().find((line) => line?.t === "hello" && Array.isArray(line.draws));
  return hello ? hello.draws.filter((bus) => bus === "spi" || bus === "qspi" || BUS_CHIPS[bus]?.includes(chip)) : null;
}
/** The buses each chip's LCD peripherals carry (soc_caps.h). */
const BUS_CHIPS = Object.freeze({ i80: ["ESP32", "ESP32-S3", "ESP32-P4"], rgb: ["ESP32-S3", "ESP32-P4"], dsi: ["ESP32-P4"] });
/** Whether some firmware in this repository drives a display of this controller on this bus of this chip, whatever the probe can draw (SRV-95): the panel image's own answer, generated into firmware-drives.json from display-fleet's hardware-support manifest for every (bus, controller) of the corpus; any other pair is not driven. */
export function firmwareDrives(bus, chip, controller) {
  return FIRMWARE_DRIVES.drives[`${bus}|${controller ?? ""}`]?.includes(chip) ?? false;
}
/** The slot of `sig` that holds the backlight, by bus: the schema's, as the panel and the probe use it (an unknown bus reads the i80 layout). @req HW-154 */
export const blSlot = (bus) => SCHEMA.backlight_slot[bus] ?? SCHEMA.backlight_slot.i80;
const measuredLoaded = (s) => !!s && s !== "free" && s !== "reserved";
const wired = (s) => s !== "free" && s !== "reserved" && s !== "unusable";

/** logic.c pl_backlight_tier(): never, driven, unknown, pulled or free. */
export function backlightTier(state, mv, mvUp) {
  if (!state || ["reserved", "unusable", "busy", "active"].includes(state)) return "never";
  if (mv > DIVIDER_FLOOR_MV && mv < DIVIDER_CEIL_MV) return "never";
  if (state === "held_high" && mv >= DIVIDER_CEIL_MV) return "never";
  if (state === "free") return "free";
  if (mvUp < 0) return "unknown";
  if (mvUp >= PULLUP_LIFT_MV) return "free";
  return mvUp > ADC_GROUND_MV ? "pulled" : "driven";
}

function degenerate(sig) {
  return new Set(sig.filter((p) => p >= 0)).size < 2;
}

/** logic.c pl_map_drivable(): enough of a map to send a pixel with; a DSI map is only offered, and its pins are the reset and the backlight (SRV-89). */
function mapDrivable(c) {
  if (c.bus === "dsi") return c.sig[1] >= 0;
  if (degenerate(c.sig)) return false;
  const known = () => c.data.slice(0, c.data_width).every((p) => p >= 0);
  if (c.bus === "spi") return c.sig[0] >= 0 && c.sig[1] >= 0 && c.sig[4] >= 0;
  if (c.bus === "i80") return c.sig[0] >= 0 && c.sig[2] >= 0 && (c.data_width === 8 || c.data_width === 16) && known();
  if (c.bus === "rgb") return c.sig.slice(0, 4).every((p) => p >= 0) && c.data_width === 16 && known();
  return false;
}

export const lampPins = (record) => String(record.asked ?? "").split(",").filter(Boolean).map((word) => Number(word.split(":")[0]));
export const lampAnswered = (record) => record.answer === "lit" || record.answer === "dark" || record.answer === "steady";
/** The level a group was held at: 1 unless its first pin says 0. */
export const lampLevel = (record) => (String(record.asked ?? "").split(",")[0].split(":")[1] === "0" ? 0 : 1);
/** Lit for the search: a group that stays lit while it blinks is not the lamp (`steady`); with nothing driven, steady is lit. */
export const isLit = (record) => record.answer === "lit" || (record.answer === "steady" && !lampPins(record).length);

/** What is left of a lit group after the halving records that followed it; [] when the answers contradict each other. */
function narrowed(group, later) {
  let left = lampPins(group);
  for (const record of later) {
    const pins = lampPins(record);
    if (!pins.length || !pins.every((gpio) => left.includes(gpio))) continue;
    if (pins.length === left.length) left = isLit(record) ? left : [];
    else left = isLit(record) ? pins : left.filter((gpio) => !pins.includes(gpio));
  }
  return left;
}

/** The first lit group of one map's answered group records, held high before held low -> {left, gpio, level} or null: what the halvings at its level left of it, and `gpio` when one pin was lit alone. */
export function litGroup(groupsTried) {
  for (const level of [1, 0]) {
    const held = groupsTried.filter((record) => lampLevel(record) === level), lit = held.find(isLit);
    if (!lit) continue;
    const left = narrowed(lit, held.slice(held.indexOf(lit) + 1));
    const alone = left.length === 1 && held.some((record) => isLit(record) && lampPins(record).join(",") === String(left[0]));
    return { left, gpio: alone ? left[0] : null, level };
  }
  return null;
}

/** The backlight pin one map's white trials found alone (rail.js lampSearch's `found`), else null: the screen was dark with nothing held and lit with that pin. */
export function lampFound(records) {
  const lamps = (records ?? []).filter((record) => record.t === "lamp" && record.map);
  for (const id of new Set(lamps.map((record) => record.map))) {
    const mine = lamps.filter((record) => record.map === id), tried = mine.filter(lampAnswered);
    const bare = tried.find((record) => !lampPins(record).length), group = litGroup(tried.filter((record) => lampPins(record).length));
    if (!mine.some((record) => record.white === "failed") && bare && !isLit(bare) && group?.gpio != null) return group.gpio;
  }
  return null;
}

/** A data line held low neither rules a map out nor scores for it: an i80 panel holds its lines low, and so does a ground. */
const scoresAsLoaded = (state, isData) => measuredLoaded(state) && (params.data_low_scores || !(isData && state === "held_low"));

/** The console UART's pins per chip: the probe reserves them whenever it cannot tell a UART bridge is absent, so the record speaks for them only with `con.u0` (a line came over UART0). @req HW-116 */
const CONSOLE_PINS = /** @type {Record<string, number[]>} */ ({ ESP32: [1, 3], "ESP32-S2": [43, 44], "ESP32-S3": [43, 44], "ESP32-C3": [20, 21], "ESP32-P4": [37, 38] });
/** A pin's state is evidence against a map or board file claiming it: not listed, unusable or reserved; a reserved console pin is unmeasured, and unknown is never a contradiction. */
const countsAgainst = (inv, pin, state) => state === null || state === "unusable"
  || (state === "reserved" && !((CONSOLE_PINS[inv.chip ?? ""] ?? []).includes(pin) && inv.con?.u0 !== true));

/** A map against an inventory: {score, why, pin}; score -1 when the map is impossible here, 0 unless MIN_CREDITED_PINS of its loaded pins are not common (MR-52); with `driving` (layouts are tried on the board) any reserved pin makes it so. */
export function scoreMap(c, inv, gateBus, driving = false) {
  const no = (why, pin = -1) => ({ score: -1, why, pin });
  if (!mapDrivable(c)) return no("degenerate");
  if (gateBus && !probeDraws(c.bus, inv.chip, inv.draws)) return no("bus");
  const taken = new Set(inv.taken ?? []);
  let s = 0, credited = 0;
  for (const [pins, data] of [[c.sig.slice(0, 8), false], [c.data.slice(0, c.data_width), true]]) {
    for (const pin of pins) {
      if (pin < 0 || pin > 48) continue;
      const st = inv.pins[String(pin)]?.state ?? null;
      if ((params.rule_out_reserved && countsAgainst(inv, pin, st)) || (driving && st === "reserved")) return no("reserved", pin);
      if (taken.has(pin)) return no("taken", pin);
      if (credits(inv, pin, st, data)) { s += data ? params.data_points : params.signal_points; credited++; }
    }
  }
  return { score: credited >= params.min_credited_pins ? s : 0, why: "ok", pin: -1 };
}

const agrees = (c, f) => (c.bus === "unknown" || f.bus === "unknown" || c.bus === f.bus) &&
  (!(f.w > 0 && f.h > 0 && c.w > 0 && c.h > 0) || (c.w === f.w && c.h === f.h) || (c.w === f.h && c.h === f.w));
/** The board's facts put touch on this pair, so an answer there is no evidence against it. */
const statesPair = (file, bus) => declaredTouch(file)?.[0] === bus.sda && declaredTouch(file)?.[1] === bus.scl;
/** Whether the comma list names it. Asked for every map and reference: most lists do not hold the text at all, so that is looked at before the list is taken apart. */
const listed = (list, name) => !!name && list.includes(name) && list.split(",").map((x) => x.trim()).includes(name);
const namedByRef = (c, ref) => !!ref && (ref.id === c.id || listed(ref.aliases, c.id) || listed(c.aliases, ref.id));
/** An entry (board file, candidate or reference) is left out when its id, or an alias it lists, is among the ids to exclude. */
const excluded = (entry, ids) => ids.includes(entry.id) || String(entry.aliases ?? "").split(",").some((alias) => ids.includes(alias.trim()));
/** The touch parts stated for a candidate, each on its pair -> [{sda, scl, part}]: its file's touch-class devices on the file's touch pair, and every reference naming it. */
const statedTouchParts = (candidate, file, references) => {
  const touch = declaredTouch(file), own = touch?.[0] >= 0 ? (file.i2c ?? []).filter((device) => device.sda === touch[0] && device.scl === touch[1] && roleOf(device.part) === "touch") : [];
  return [...own, ...references.filter((reference) => namedByRef(candidate, reference)).map((reference) => ({ sda: reference.sda, scl: reference.scl, part: reference.touch }))];
};
/** How far the scans confirm a stated touch part on its stated pair: 2 when the identity read at its address names that part, 1 when its address answered as touch with no identity read, else 0. */
const touchConfirmed = (candidate, file, inventory, references) => Math.max(0, ...statedTouchParts(candidate, file, references).flatMap((stated) => (inventory.i2c ?? [])
  .filter((scan) => scan.outcome === "ok" && scan.sda === stated.sda && scan.scl === stated.scl)
  .flatMap((scan) => partsNamed(stated.part).flatMap((part) => part.addresses.filter((address) => scan.a.includes(address) && classifyAnswer(address, scan.id?.[address]) === "touch")
    .map((address) => (!scan.id?.[address] ? 1 : identityFamily(address, scan.id[address]) === part.family ? 2 : 0))))));

/** Board files every claimed pin of which the chip has, and those tried first: all claimed pins loaded and a backlight that can be lit, with credited pins (MR-53). @req SRV-78 */
function pinMatches(inv, corpus) {
  const out = [], ruledOut = [], kept = [];
  for (const b of corpus.boards) {
    if (b.sig[0] === -1) continue;
    const claimed = [...b.sig, ...b.data.slice(0, b.data_width)].filter((p) => p >= 0);
    const st = (p) => inv.pins[String(p)]?.state ?? "unusable";
    const bad = claimed.filter((p) => countsAgainst(inv, p, st(p)));
    if (bad.length && params.rule_out_reserved) { ruledOut.push({ id: b.id, by: "pin", pin: bad[0], pins: bad.length, of: claimed.length }); continue; }
    const loaded = claimed.filter((p) => wired(st(p))).length;
    const bl = b.sig[blSlot(b.bus)], r = inv.pins[String(bl)];
    const tier = bl >= 0 ? backlightTier(st(bl), r?.mv ?? -1, r?.mv_up ?? -1) : "never";
    const agreed = loaded === claimed.length && tier !== "never";
    out.push({ id: b.id, loaded, of: claimed.length, backlight: bl, bl_tier: tier, agreed });
    if (agreed && scoreMap(b, inv, true).score > 0) kept.push(b);
  }
  return { matches: out, ruledOut, kept };
}

/** The pair a touch part answered on, by the scans' classes (0x38 alone is no answer), else the inventory's own where no scan of it was kept; `inv.touch_bus` is the wider reading. */
function touchAnswer(inventory) {
  const scans = inventory.i2c ?? [], bus = inventory.touch_bus;
  return touchAnswerBus(scans) ?? (bus && !scans.some((scan) => scan.sda === bus.sda && scan.scl === bus.scl) ? bus : null);
}

const GOODIX = ["14", "5d"];
/** The device the file declares at `address`; a GT911 is also at its other address. */
const declaredAt = (devices, address) => devices.find((device) => device.addr === address)
  ?? devices.find((device) => GOODIX.includes(device.addr) && GOODIX.includes(address) && /GT9|GT1151/i.test(device.part ?? ""));
const roleOf = (part) => { const found = partsNamed(part)[0]; return found ? (found.role === "touch" ? "touch" : "peripheral") : null; };

/**
 * Rarity of each declared I2C address across the corpus's boards that declare any -> {address: 1..3}: with T such boards and c of them
 * declaring the address, 3 when 4c <= T, 2 when 2c <= T, else 1. Integers, so both languages agree; the cap of 3 is a tie-break after score.
 */
export function addressRarity(boards) {
  const { counts, total } = addressCounts(boards);
  return Object.fromEntries(Object.entries(counts).map(([address, boardCount]) => [address, params.rarity_high_divisor * boardCount <= total ? 3 : params.rarity_mid_divisor * boardCount <= total ? 2 : 1]));
}
/** How many of the boards declaring any I2C device declare each address -> {counts, total}. */
export function addressCounts(boards) {
  const declaring = (boards ?? []).filter((board) => board?.i2c?.length), counts = {};
  for (const board of declaring) for (const address of new Set(board.i2c.map((device) => device.addr))) counts[address] = (counts[address] ?? 0) + 1;
  return { counts, total: declaring.length };
}
/** The rarity of an address as log(T/df)/log(T), 0..1 (1 when T is 1). */
const addressInformation = ({ counts, total }, address) => (total < 2 ? 1 : Math.log(total / Math.max(1, counts[address] ?? 1)) / Math.log(total));

/**
 * What an ok scan says about the devices the file declares on its pair -> {weight, against}: weight the rarest address answered that the file
 * declares there (0 none); against a contradiction when a declared part's class differs from the class an identity read gave that address,
 * or, only for a file marked `i2c_complete`, when an address answered that the file does not declare there. A pair the file declares no device on says nothing.
 */
function addressEvidence(scans, file, rarity) {
  let weight = 0, against = null;
  for (const scan of scans ?? []) {
    const devices = (file?.i2c ?? []).filter((device) => device.sda === scan.sda && device.scl === scan.scl);
    if (scan.outcome !== "ok" || !devices.length) continue;
    for (const address of scan.a) {
      const device = declaredAt(devices, address), read = scan.id?.[address] ? classifyAnswer(address, scan.id[address]) : null;
      const declaredRole = device ? roleOf(device.part) : null, pair = [scan.sda, scan.scl];
      if (device && ["touch", "peripheral"].includes(read) && declaredRole && read !== declaredRole)
        against ??= { why: `the board file declares a ${declaredRole} part at ${address} on ${pair.join("/")}, the identity read there names a ${read} part`, pair, address };
      else if (device) weight = Math.max(weight, rarity?.[device.addr] ?? 1);
      else if (file.i2c_complete === true)
        against ??= { why: `the board file lists every I2C part on ${pair.join("/")} and declares none at ${address}`, pair, address };
    }
  }
  return { weight, against };
}

/** The implausible scan on a pair the file declares a device on whose unconfirmed `seen` list holds most of that file's addresses there -> {scan, matched: [declared address]}; scan null when none is on such a pair. It never contradicts; rankParams().dense_match_min of them support the board (SRV-89: three of the Tab5's). @req SRV-90 */
function denseMatch(scans, file) {
  let best = { scan: null, matched: [] };
  for (const scan of scans ?? []) {
    if (scan.outcome !== "implausible") continue;
    const devices = (file?.i2c ?? []).filter((device) => device.sda === scan.sda && device.scl === scan.scl);
    if (!devices.length) continue;
    const matched = [...new Set((scan.seen ?? []).flatMap((address) => declaredAt(devices, address)?.addr ?? []))].sort();
    if (!best.scan || matched.length > best.matched.length) best = { scan, matched };
  }
  return best;
}

// A module is silicon-fixed only on the file's say-so with a datasheet or shop source; a missing source is soft.
const FIXED_SOURCES = ["datasheet", "shop"];
const moduleFixed = (file) => file?.module?.fixed === true && FIXED_SOURCES.includes(file.module.source);

const sizesAgree = (board, record) => (board === 0) === (record === 0) && Math.abs(board - record) <= params.memory_tolerance_mb;

const declaredTouch = (file) => (Array.isArray(file?.touch) && file.touch.length >= 4 ? file.touch : null);
/** Some device answered on a pair the file states, its touch pair or a pair it puts an I2C device on. */
const statedPairAnswered = (scans, file) => {
  const touch = declaredTouch(file), pairs = [...(touch?.[0] >= 0 ? [[touch[0], touch[1]]] : []), ...(file?.i2c ?? []).map((device) => [device.sda, device.scl])];
  return (scans ?? []).some((scan) => scan.outcome === "ok" && scan.a.length && pairs.some(([sda, scl]) => scan.sda === sda && scan.scl === scl));
};
// The classic ESP32's GPIO 34 up are input-only: no probe pulls them, so they read reserved on every board, and boards wire a touch interrupt there. Unmeasured, never a contradiction.
const unmeasuredTouchPin = (inventory, touch) => (touch ?? []).find((pin) => pin >= 0 && !(inventory.chip === "ESP32" && pin >= 34) && countsAgainst(inventory, pin, inventory.pins[String(pin)]?.state ?? null));
const MEASURED_ASPECTS = ["touch_pins", "i2c", "pins", "strap"];
/** The evidence that tells a board from a sibling: one point per measured aspect agreeing but pins (a dense bus's agreement is dense_weight points), pair_alive_weight for a live dense pair that matched nothing, less seen_mismatch_penalty for it; chip, flash and PSRAM size do not rank, so a file that states none is never below one that does, and pins rank through score, never above an I2C answer. */
const evidence = (verdict) => verdict.points;
/** The aspects counted in `agree` and `weak`: every one but aux, a weak agreement that never makes a board less weak. */
const agreeCount = (aspects) => ASPECTS.filter((name) => name !== "aux" && aspects[name] === "agree").length;

/** The pins a file already accounts for: its map's signal and data pins, its touch pins and its I2C pairs; a shared SD bus is not an auxiliary pin. */
const ownPins = (file) => new Set([...(file?.sig ?? []).slice(0, 8), ...(file?.data ?? []).slice(0, file?.data_width ?? 0), ...(declaredTouch(file) ?? []),
  ...(file?.i2c ?? []).flatMap((device) => [device.sda, device.scl])]);
/** The auxiliary pins a file states (corpus.json `aux`) that read in an AUXILIARY_AGREEING state, its own pins left out. */
const auxiliaryAgreeing = (inventory, file) => { const own = ownPins(file); return (file?.aux ?? []).filter((pin) => !own.has(pin) && AUXILIARY_AGREEING.includes(inventory.pins[String(pin)]?.state)); };

/**
 * agreement/1: a board file against what the record detected -> {aspects, agree, weak, contradictions}. Per aspect `agree`, `contradict` or `unknown`
 * (a side that does not state it): chip, flash and PSRAM size; touch_pins (a declared touch pin reserved or unmeasured); i2c (a touch part that answered
 * on another pair than the touch pair the file states; a file that states none is unknown, never contradicted; the file's pair scanned clean after power and reset were tried;
 * `agree` when the part answered on its pair, a device answered on a pair the file states, or any answered address is one its `i2c` declares on that pair, weighted by addressRarity() as `i2c_weight`, a tie-break after score
 * so it never outweighs a pin; failing those, an `implausible` scan's unconfirmed `seen` list (device.js) holding three or more addresses the file declares on that pair agrees at weight 1 (`i2c_seen`, SRV-90) and contradicts nothing; a declared part whose class an identity read there contradicts, or, only when the file says `i2c_complete: true`, an answered address it
 * does not declare on that pair, contradicts. An answer is a touch part by device.js classifyAnswer():
 * a codec, expander, RTC or sensor, or an address touch shares with them (0x38) without an identity, never counts as touch); pins (the map's rule failed: reserved or taken; `agree` when MIN_CREDITED_PINS loaded pins that are not common credit it, which is what scores, MR-52);
 * strap (the corpus declares none: always `unknown`); aux (MR-51: `agree` when a stated auxiliary pin reads held high or analog, counted in `aux`, a tie-break after score, memory_off and i2c_weight and never in `agree`; never `contradict`,
 * since a button without an external pull reads free). `fit` is scoreMap()'s result for the map. Any contradiction rules the board out, except a flash or
 * PSRAM size: that is `contradict` in aspects and counted in `memory_off`, which costs a board that is weak even if its sizes matched `memory_penalty` points in the score comparison (another board never loses its place to a listed size alone) and breaks a tie after it, and rules out only a file with `module: {fixed: true, source: datasheet|shop}`.
 */
export function agreement(inv, file, fit = null, rarity = null, counts = null) {
  const aspects = Object.fromEntries(ASPECTS.map((name) => [name, "unknown"])), contradictions = [];
  let memoryOff = 0;
  const contradict = (by, why, detail = {}) => { aspects[by] = "contradict"; contradictions.push({ by, why, ...detail }); };
  const megabytes = (size) => (size === 0 ? "no" : `${size} MB`);
  if (file?.chip && inv.chip) {
    if (file.chip === inv.chip) aspects.chip = "agree";
    else contradict("chip", `the board file is ${file.chip}, the record ${inv.chip}`);
  }
  for (const [by, label] of [["flash", "flash"], ["psram", "PSRAM"]]) {
    const board = file?.[`${by}_mb`], record = inv[`${by}_mb`];
    if (!Number.isFinite(board) || !Number.isFinite(record)) continue;
    if (sizesAgree(board, record)) aspects[by] = "agree";
    else if (moduleFixed(file)) contradict(by, `the board file declares ${megabytes(board)} ${label} in a fixed module (${file.module.source}), the record reads ${megabytes(record)}`, { board_mb: board, record_mb: record });
    else { aspects[by] = "contradict"; memoryOff++; }
  }
  const touch = declaredTouch(file), unmeasured = unmeasuredTouchPin(inv, touch);
  if (unmeasured !== undefined) contradict("touch_pins", `the board file's touch pin ${unmeasured} is reserved or not measured`, { pin: unmeasured });
  if (touch) {
    const declared = touch[0] >= 0 ? [touch[0], touch[1]] : null, bus = touchAnswer(inv);
    if (bus) {
      if (declared && declared[0] === bus.sda && declared[1] === bus.scl) aspects.i2c = "agree";
      else if (declared) contradict("i2c", `the board file puts touch on ${declared.join("/")}, a touch part answered on ${bus.sda}/${bus.scl}`, { board_pair: declared, record_pair: [bus.sda, bus.scl] });
    } else if (declared) {
      const scan = (inv.i2c ?? []).find((entry) => entry.sda === declared[0] && entry.scl === declared[1]);
      const tried = scan?.tried ?? [];
      if (scan?.outcome === "ok" && !scan.a.length && tried.includes("power") && (touch[3] < 0 || tried.includes("reset")))
        contradict("i2c", `the board file's touch pair ${declared.join("/")} scanned clean after power and reset were tried`, { board_pair: declared });
    }
  }
  const { weight, against } = addressEvidence(inv.i2c, file, rarity);
  if (against) contradict("i2c", against.why, { board_pair: null, record_pair: against.pair, address: against.address });
  else if (aspects.i2c === "unknown" && (weight || statedPairAnswered(inv.i2c, file))) aspects.i2c = "agree";
  const listed = aspects.i2c === "unknown" ? denseMatch(inv.i2c, file) : { scan: null, matched: [] };
  const dense = listed.scan ? listed.matched.length : -1, denseAgrees = dense >= params.dense_match_min && dense >= 0;
  if (denseAgrees) aspects.i2c = "agree";
  // A dense scan that answered on a pair the file declares and did not agree: the bus is alive, or lists nothing the file declares.
  const answered = !denseAgrees && listed.scan !== null && (listed.scan.seen ?? []).length > 0;
  if (fit && ["reserved", "taken"].includes(fit.why))
    contradict("pins", `pin ${fit.pin} ${fit.why === "reserved" ? "is reserved or not measured" : "was taken by an answer"}`, { pin: fit.pin });
  else if (fit?.score > 0) aspects.pins = "agree";
  const auxiliary = auxiliaryAgreeing(inv, file).length;
  if (auxiliary) aspects.aux = "agree";
  const agree = agreeCount(aspects);
  const information = denseAgrees && params.dense_rarity > 0 && counts && listed.matched.length
    ? listed.matched.reduce((sum, address) => sum + addressInformation(counts, address), 0) / listed.matched.length : 1;
  const denseOnly = denseAgrees && aspects.i2c === "agree";
  let points = ["touch_pins", "strap"].filter((aspect) => aspects[aspect] === "agree").length + (aspects.i2c !== "agree" ? 0 : denseOnly ? params.dense_weight * (1 - params.dense_rarity + params.dense_rarity * information) : 1);
  if (answered) points += params.pair_alive_weight - (listed.matched.length === 0 ? params.seen_mismatch_penalty : 0);
  return { aspects, agree, points, weak: agree < params.weak_below || file?.unverified === true, i2c_weight: aspects.i2c === "agree" ? Math.max(weight, 1) : 0, i2c_seen: denseAgrees ? dense : 0, aux: auxiliary, memory_off: memoryOff, contradictions };
}

function touchBus(list, sda, scl, get) {
  const hit = sda >= 0 ? list.filter((x) => get(x)[0] === sda && get(x)[1] === scl) : [];
  return { one: hit.length === 1 ? hit[0] : null, count: hit.length };
}

/**
 * The probe's shortlist for an inventory {chip, pins: {gpio: {state, mv, mv_up}}, panel_class, taken, touch_bus,
 * backlight} -> {version, matched, refused, pin_matches, ruled_out, candidates, out_of_reach, backlight_filter}.
 * `candidates` are at most TRY_LIMIT `{rank, id, controller, bus, score, source, also_known_as}`, source `board file`
 * (the one file the touch bus named), `pin inventory` (promoted files, before corpus maps unless a map's touch part is confirmed further) or `corpus`; with `agree` (aspects agreeing), `probe_draws: false` (the probe cannot draw on the bus: a P4's board, offered on chip and I2C agreement, SRV-89; information only), `drivable: false` (no firmware here drives this controller on this bus of the scanned chip, firmwareDrives(), SRV-95; information only), `weak` (under WEAK_BELOW, or a candidate flagged `unverified`: a reference-corpus map no probe has driven, MR-54), `touch_confirmed` (touchConfirmed(), 0 to 2) and
 * `aspects` (agreement()). `options.exclude` is a list of ids left out of the corpus before ranking, with every entry that lists one as an alias (a held-out board in an evaluation); a board flagged `probe: answer_key` is ranked like any other. Order, after the board file: the measured aspects agreeing (touch_pins, i2c, pins, strap; chip and memory sizes only demote, through ruled_out and memory_off), then a touch part confirmed on the pair its file or a reference states (touchConfirmed(): 2 by a matching identity read, 1 by address), then score, then the fewer flash/PSRAM disagreements, then i2c_weight, then the more auxiliary pins agreeing (`aux`, MR-51), then a touch-bus reference naming it, then id. A board whose file
 * contradicts the record in any aspect is in `ruled_out` as {id, by, why, aspects, source: "board file", ...detail} and is never offered; so is a map whose backlight is not the found one (`by: "pins"`, `found`).
 * With `{explain: true}` the result also carries `explain` (rank-explain/1: the ruled-out boards, the matcher and corpus identity, the size bound, the aux technique's `tid` line) and each candidate its own `explain`; the ranking itself is the same.
 */
export function rankPinMaps(inv, corpus, { exclude = [], explain = false } = {}) {
  const keep = (list) => list.filter((entry) => !excluded(entry, exclude));
  if (exclude.length) corpus = { ...corpus, boards: keep(corpus.boards), candidates: keep(corpus.candidates), refs: keep(corpus.refs) };
  const tb = touchAnswer(inv) ?? { sda: -1, scl: -1 };
  const file = touchBus(corpus.boards, tb.sda, tb.scl, (b) => b.touch);
  const ref = touchBus(corpus.refs, tb.sda, tb.scl, (r) => [r.sda, r.scl]).one;
  const matched = file.one, statesPins = (b) => b.sig[0] !== -1;
  const base = { version: RANK_VERSION, matched: matched?.id ?? null, matched_count: file.count, refused: null,
    pin_matches: [], ruled_out: [], candidates: [], out_of_reach: null, backlight_filter: null };
  if (params.bus_gate && matched && statesPins(matched) && !offerable(matched.bus, inv.chip, inv.draws))
    return { ...base, refused: { id: matched.id, bus: matched.bus, why: "the board file this touch bus names is on a bus this chip cannot drive" },
      ...(explain ? { explain: explainRefusal(corpus, matched) } : {}) };

  const pm = pinMatches(inv, corpus);
  const C = corpus.candidates;
  const fits = C.map((c) => scoreMap(c, inv, params.bus_gate && !offerable(c.bus, inv.chip, inv.draws)));
  const ruledOut = [...pm.ruledOut.map((r) => ({ ...r, source: "pin inventory" })),
    ...C.flatMap((c, i) => (fits[i].why === "taken" ? [{ id: c.id, by: "taken", pin: fits[i].pin, source: "answer" }] : []))];
  let score = fits.map((f) => f.score);
  const files = new Map(corpus.boards.map((b) => [b.id, b])), rarity = addressRarity(corpus.boards), counts = addressCounts(corpus.boards);
  const agreements = C.map((c, i) => agreement(inv, files.get(c.id) ?? c, fits[i], rarity, counts));
  const evidences = agreements.map(evidence);
  const confirmed = C.map((c) => touchConfirmed(c, files.get(c.id) ?? c, inv, corpus.refs));
  // A P4's pins cannot be probed: its boards are offered on a chip and an I2C answer that both agree, never on pins.
  C.forEach((c, i) => { if (params.p4_needs_chip_i2c && score[i] >= 0 && chipKind(inv.chip) === "p4" && !(agreements[i].aspects.chip === "agree" && agreements[i].aspects.i2c === "agree")) score[i] = -1; });
  const ruling = { chip: params.rule_out_chip, flash: params.rule_out_memory, psram: params.rule_out_memory, touch_pins: params.rule_out_touch_pins, i2c: params.rule_out_i2c };
  C.forEach((c, i) => {
    const hard = agreements[i].contradictions.filter((contradiction) => ruling[contradiction.by] !== false);
    if (score[i] < 0 || !hard.length) return;
    ruledOut.push({ id: c.id, ...hard[0], aspects: agreements[i].aspects, source: "board file" });
    score[i] = -1;
  });
  if (params.epaper_filter && inv.panel_class === "epaper") score = score.map((s, i) => (s >= 0 && ["i80", "rgb"].includes(C[i].bus) ? -1 : s));
  let matchedCi = -1;
  if (matched) {
    matchedCi = C.findIndex((c) => c.id === matched.id);
    C.forEach((c, i) => {
      if (score[i] < 0 || agrees(c, matched) || statesPair(files.get(c.id) ?? c, tb)) return;
      ruledOut.push({ id: c.id, by: "i2c", why: `a touch part answered on ${tb.sda}/${tb.scl}, the pair of ${matched.id}; this map differs in bus or size`,
        board_pair: null, record_pair: [tb.sda, tb.scl], aspects: agreements[i].aspects, source: "board file" });
      score[i] = -1;
    });
  }
  let filtered = null, offLamp = [];
  const before = score;
  if (params.backlight_filter && Number.isInteger(inv.backlight)) {
    offLamp = C.flatMap((c, i) => (score[i] >= 0 && c.sig[blSlot(c.bus)] !== inv.backlight ? [i] : []));
    score = score.map((s, i) => (offLamp.includes(i) ? -1 : s));
    filtered = "applied";
  }

  /** The comparisons that order two boards, first to decide first: evidence, touch_confirmed (0 to 2), then params.tail_order; each higher wins except memory_off (fewer wins); then the id. */
  const stepsOf = (byReference) => ["evidence", "touch_confirmed", ...params.tail_order].filter((step) => byReference || step !== "touch_bus_reference");
  const memoryOffs = agreements.map((a) => a.memory_off);
  // Who pays is judged as if the sizes matched: else a wrong size would itself make a board weak and then cost it points.
  const weakWhateverSize = agreements.map((a, i) => C[i].unverified === true || files.get(C[i].id)?.unverified === true || a.agree + a.memory_off < params.weak_below);
  const netScores = score.map((points, i) => points - (weakWhateverSize[i] ? params.memory_penalty * memoryOffs[i] : 0)), i2cWeights = agreements.map((a) => a.i2c_weight), auxiliaries = agreements.map((a) => (params.use_aux ? a.aux : 0));
  const keysOf = (first, second, byReference) => stepsOf(byReference).map((step) => {
    const both = (list) => [list[first], list[second]];
    return step === "evidence" ? both(evidences) : step === "touch_confirmed" ? both(confirmed) : step === "score" ? both(netScores) : step === "memory_off" ? both(memoryOffs)
      : step === "i2c_weight" ? both(i2cWeights) : step === "aux" ? both(auxiliaries) : [+namedByRef(C[first], ref), +namedByRef(C[second], ref)];
  });
  const outranks = (first, second, byReference) => {
    const keys = keysOf(first, second, byReference), steps = stepsOf(byReference);
    for (let step = 0; step < keys.length; step++) {
      const [mine, theirs] = keys[step];
      if (mine !== theirs) return steps[step] === "memory_off" ? mine < theirs : mine > theirs;
    }
    return C[first].id < C[second].id;
  };
  const decisive = (first, second, byReference) => {
    const keys = keysOf(first, second, byReference), steps = stepsOf(byReference), deciding = keys.findIndex(([mine, theirs]) => mine !== theirs);
    return deciding < 0 ? { step: "id", mine: C[first].id, theirs: C[second].id, equal_before: steps }
      : { step: steps[deciding], mine: keys[deciding][0], theirs: keys[deciding][1], equal_before: steps.slice(0, deciding) };
  };
  const shortlist = () => {
    const order = [], src = [];
    if (params.board_file_first && matchedCi >= 0 && score[matchedCi] >= 0 && statesPins(matched)) { order.push(matchedCi); src.push("board file"); }
    const pinFirst = new Set(order.length || !params.pin_promotion ? [] : pm.kept.map((board) => C.findIndex((c) => c.id === board.id)));
    // I2C evidence (a confirmed part, then an agreeing pair) outranks the pin-inventory promotion.
    const before = (first, second) => (confirmed[first] !== confirmed[second] ? confirmed[first] > confirmed[second]
      : evidences[first] !== evidences[second] ? evidences[first] > evidences[second]
        : pinFirst.has(first) !== pinFirst.has(second) ? pinFirst.has(first) : outranks(first, second, !pinFirst.has(first)));
    while (order.length < params.try_limit) {
      let best = -1;
      C.forEach((c, i) => {
        if (order.includes(i) || score[i] < 0) return;
        if (best < 0 || before(i, best)) best = i;
      });
      if (best < 0) break;
      order.push(best); src.push(pinFirst.has(best) ? "pin inventory" : "corpus");
    }
    return { order, src, rows: order.map((index, position) => ({ rank: position + 1, id: C[index].id, controller: C[index].controller, bus: C[index].bus, score: score[index], source: src[position],
      also_known_as: C[index].aliases, ...(probeDraws(C[index].bus, inv.chip, inv.draws) ? {} : { probe_draws: false }), ...(firmwareDrives(C[index].bus, inv.chip, C[index].controller) ? {} : { drivable: false }), agree: agreements[index].agree, i2c_weight: agreements[index].i2c_weight, touch_confirmed: confirmed[index], ...(agreements[index].i2c_seen ? { i2c_seen: agreements[index].i2c_seen } : {}), weak: agreements[index].weak, aspects: agreements[index].aspects })) };
  };
  let listing = shortlist();
  if (!listing.rows.length && filtered) { score = before; filtered = "backed_out"; offLamp = []; listing = shortlist(); }
  let candidates = listing.rows;
  for (const i of offLamp) {
    const slot = C[i].sig[blSlot(C[i].bus)];
    ruledOut.push({ id: C[i].id, by: "pins", why: `the board file puts the backlight on ${slot >= 0 ? slot : "no pin"}, the lamp search lit the screen with GPIO ${inv.backlight}`,
      pin: slot, found: inv.backlight, aspects: { ...agreements[i].aspects, pins: "contradict" }, source: "board file" });
  }
  let outOfReach = null;
  if (!candidates.length) {
    let best = -1;
    for (const c of C) {
      if (probeDraws(c.bus, inv.chip, inv.draws) || (matched && !agrees(c, matched) && !statesPair(files.get(c.id) ?? c, tb))) continue;
      const s = scoreMap(c, inv, false).score;
      if (s > best) { best = s; outOfReach = { id: c.id, bus: c.bus, score: s }; }
    }
  }
  const ranked = { ...base, pin_matches: pm.matches, ruled_out: ruledOut, candidates, out_of_reach: outOfReach, backlight_filter: filtered };
  if (!explain) return ranked;
  const explained = explainRanking({ inventory: inv, corpus, maps: C, files, fits, agreements, confirmed, ranked, order: listing.order, decisive });
  return { ...ranked, candidates: candidates.map((row, position) => ({ ...row, explain: explained.candidates[position] })), explain: explained.header };
}

// ---------------------------------------------------------------------------------------------- layouts

export const LAYOUT_VERSION = "layouts/1";
/** The layouts one task consent may try. */
export const LAYOUT_LIMIT = 8;

/**
 * The corpus maps as pin layouts, for when no board is recognised or its file is ruled out: a map is eligible when the chip it states (if any) is
 * the record's, the chip can drive its bus and none of its pins is reserved, unmeasured or taken. A flash or PSRAM size, a touch pair or any other
 * contradiction of the board file is ignored: only the pins are wanted. Weight: loaded-pin score + 1, then the owner's `answers` soft by the
 * `attributes` {id: catalogue attrs} as driveOrder() does (a map without attributes is not moved; an e-paper answer against a known other technology removes it).
 * -> {version, layouts: [{rank, id, controller, bus, score, board: null, source: "layout", also_known_as}] at most `limit`}.
 */
export function rankLayouts(inv, corpus, { exclude = [], answers = {}, attributes = {}, limit = LAYOUT_LIMIT } = {}) {
  const scores = new Map(), pool = [];
  for (const candidate of corpus.candidates) {
    if (excluded(candidate, exclude) || (candidate.chip && candidate.chip !== inv.chip)) continue;
    const { score } = scoreMap(candidate, inv, true, true);
    if (score < 0) continue;
    scores.set(candidate.id, score);
    pool.push({ id: candidate.id, attrs: attributes[candidate.id] ?? null, w: score + 1 });
  }
  const { offered } = driveOrder(pool, answers, undefined, limit);
  const byId = new Map(corpus.candidates.map((candidate) => [candidate.id, candidate]));
  const layouts = offered.map((id, position) => ({ rank: position + 1, id, controller: byId.get(id).controller, bus: byId.get(id).bus, score: scores.get(id),
    board: null, source: "layout", also_known_as: byId.get(id).aliases }));
  return { version: LAYOUT_VERSION, layouts };
}

// ---------------------------------------------------------------------------------------------- explain

const STEP_RULES = { memory_off: "fewer first", source: "board file, then pin inventory, then corpus", id: "earlier id first" };
/** What would measure an aspect the record leaves unknown: choose.js's fact keys for the steps, `record.*` for a size the record lacks. */
const NEEDS = { i2c: "touch_sig", chip: "record.chip", flash: "record.flash_mb", psram: "record.psram_mb" };

const canonical = (value) => (Array.isArray(value) ? `[${value.map(canonical).join(",")}]`
  : value && typeof value === "object" ? `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}` : JSON.stringify(value));
const hashed = new WeakMap();
/** FNV-1a 64 over the corpus as canonical JSON (sorted keys, no spaces): an identity label, not a security hash; cached per object, so a corpus edited in place keeps its first hash. */
export function corpusHash(corpus) {
  if (!hashed.has(corpus)) {
    let hash = 0xcbf29ce484222325n;
    for (const byte of new TextEncoder().encode(canonical(corpus))) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
    hashed.set(corpus, hash.toString(16).padStart(16, "0"));
  }
  return hashed.get(corpus);
}
const explainHeader = (corpus) => ({ version: EXPLAIN_VERSION, matcher: RANK_VERSION,
  corpus: { format: corpus.format ?? null, v: corpus.v ?? null, source: corpus.source ?? null, hash: corpusHash(corpus), boards: corpus.boards.length, candidates: corpus.candidates.length, refs: corpus.refs.length } });
/** The aux technique's `tid` trace line, one per ranking: fired when it decided an order on the shortlist (`decided` times), verdict `match` when a shortlisted board's auxiliary pins agree. */
const auxiliaryTrace = (decided, matched) => ({ t: "tid", tech: "aux", fired: decided > 0, decided, found: null, verdict: matched ? "match" : "no_answer", ms: 0 });
const explainRefusal = (corpus, matched) => ({ ...explainHeader(corpus), summary: `refused: the board file ${matched.id} is on the ${matched.bus} bus, which this chip cannot drive`, ruled_out: [], truncated: { ruled_out: 0, addresses: 0 }, tid: auxiliaryTrace(0, false) });

/** The map's loaded pins, split into those that can credit it and the common ones (MR-52) that cannot. */
const loadedPins = (candidate, inventory) => {
  const loaded = (pins, isData) => pins.filter((pin) => pin >= 0 && pin <= 48 && scoresAsLoaded(inventory.pins[String(pin)]?.state ?? null, isData));
  const signal = loaded(candidate.sig.slice(0, 8), false), data = loaded(candidate.data.slice(0, candidate.data_width), true), credits = (pin) => !isCommon(inventory, pin);
  return { signal: signal.filter(credits), data: data.filter(credits), common: [...signal, ...data].filter((pin) => !credits(pin)) };
};

/** One aspect's evidence: the record's value beside the board file's, or the pins, addresses and rule that decided it. */
function aspectEvidence(name, { inventory, file, candidate, fit, weight, dense, cut }) {
  const capped = (list) => { cut.addresses += Math.max(0, list.length - EXPLAIN_CAP.ADDRESSES); return list.slice(0, EXPLAIN_CAP.ADDRESSES); };
  if (name === "chip") return { board: file?.chip ?? null, record: inventory.chip ?? null };
  if (name === "flash" || name === "psram") {
    const size = (megabytes) => (Number.isFinite(megabytes) ? megabytes : null);
    return { board_mb: size(file?.[`${name}_mb`]), record_mb: size(inventory[`${name}_mb`]), tolerance_mb: params.memory_tolerance_mb, fixed_module: moduleFixed(file) };
  }
  if (name === "touch_pins") { const touch = declaredTouch(file); return { pins: touch, unmeasured: unmeasuredTouchPin(inventory, touch) ?? null }; }
  if (name === "i2c") {
    const touch = declaredTouch(file), declared = touch && touch[0] >= 0 ? [touch[0], touch[1]] : null, bus = touchAnswer(inventory), pair = declared ?? (bus ? [bus.sda, bus.scl] : null);
    const devices = pair ? (file?.i2c ?? []).filter((device) => device.sda === pair[0] && device.scl === pair[1]) : [];
    const seen = pair ? (inventory.i2c ?? []).find((scan) => scan.outcome === "ok" && scan.sda === pair[0] && scan.scl === pair[1])?.a ?? [] : [];
    const listed = dense ? denseMatch(inventory.i2c, file) : null;
    return { board_pair: declared, record_pair: bus ? [bus.sda, bus.scl] : null, seen: capped(seen), declared: capped(devices.map((device) => device.addr)),
      matched: capped(seen.filter((address) => declaredAt(devices, address))), weight,
      ...(listed ? { dense: { listed: capped(listed.scan.seen), matched: capped(listed.matched), needed: params.dense_match_min } } : {}) };
  }
  if (name === "pins") {
    const { signal, data, common } = loadedPins(candidate, inventory);
    return { signal_loaded: signal, data_loaded: data, common_loaded: common, claimed: candidate.sig.slice(0, 8).filter((pin) => pin >= 0).length + candidate.data.slice(0, candidate.data_width).filter((pin) => pin >= 0).length,
      failed: fit && fit.why !== "ok" ? { rule: fit.why, pin: fit.pin } : null };
  }
  if (name === "aux") return { stated: file?.aux ?? [], agreeing: auxiliaryAgreeing(inventory, file) };
  return { board: null, record: null };
}

const joined = (names) => names.join(", ");
const showValue = String;

/** The reason of an entry in ruled_out, in words. */
const reasonOf = (entry) => entry.why ?? (entry.by === "taken" ? `pin ${entry.pin} was taken by an answer` : `${entry.pins} of ${entry.of} claimed pins, first ${entry.pin}, are reserved or not measured`);

/** explain for the shortlist and the best ruled-out boards -> {header, candidates}. Ids, numbers and pin lists only; nothing of the scan beyond I2C addresses. */
function explainRanking({ inventory, corpus, maps, files, fits, agreements, confirmed, ranked, order, decisive }) {
  const cut = { ruled_out: 0, addresses: 0 };
  const indexOf = new Map(maps.map((candidate, index) => [candidate.id, index]));
  const evidenceFor = (name, index) => aspectEvidence(name, { inventory, file: files.get(maps[index].id) ?? maps[index], candidate: maps[index], fit: fits[index], weight: agreements[index].i2c_weight, dense: agreements[index].i2c_seen, cut });
  const candidates = order.map((index, position) => {
    const row = ranked.candidates[position], next = order[position + 1], byRef = row.source === "corpus";
    const above = next === undefined ? null : ranked.candidates[position + 1].source !== row.source && confirmed[index] === confirmed[next] && evidence(agreements[index]) === evidence(agreements[next])
      ? { id: maps[next].id, step: "source", mine: row.source, theirs: ranked.candidates[position + 1].source, equal_before: [], rule: STEP_RULES.source }
      : (({ step, ...rest }) => ({ id: maps[next].id, step, ...rest, rule: STEP_RULES[step] ?? "higher first" }))(decisive(index, next, byRef));
    const aspects = Object.fromEntries(ASPECTS.map((name) => [name, { verdict: row.aspects[name], points: name === "pins" ? Math.max(0, fits[index].score) : 0, evidence: evidenceFor(name, index) }]));
    const touchAnswered = touchAnswer(inventory) !== null, file = files.get(maps[index].id) ?? maps[index], testable = declaredTouch(file)?.[0] >= 0 || (file.i2c ?? []).length > 0;
    const unmeasured = ASPECTS.filter((name) => row.aspects[name] === "unknown" && NEEDS[name]
      && (name === "i2c" ? !touchAnswered && testable : name === "chip" ? !inventory.chip && !!file.chip : !Number.isFinite(inventory[`${name}_mb`]) && Number.isFinite(file[`${name}_mb`])))
      .map((name) => ({ aspect: name, needs: NEEDS[name], changes: name === "i2c" ? ["agree", "touch_confirmed", "i2c_weight"] : name === "chip" ? ["agree"] : ["agree", "memory_off"] }));
    const agreeing = ASPECTS.filter((name) => row.aspects[name] === "agree"), against = ASPECTS.filter((name) => row.aspects[name] === "contradict");
    const summary = `${row.id}: score ${row.score}, agrees on ${agreeing.length ? joined(agreeing) : "nothing"}${against.length ? `, disagrees on ${joined(against)}` : ""}${row.weak ? " (weak)" : ""}; `
      + (above ? `above ${above.id} on ${above.step} (${showValue(above.mine)} against ${showValue(above.theirs)})` : "last on the shortlist");
    return { rank: row.rank, summary, score: row.score, agree: row.agree, aspects, above, unmeasured };
  });
  const priority = { "board file": 0, answer: 1, "pin inventory": 2 };
  const closeness = (entry) => (entry.source === "board file" ? -agreeCount(entry.aspects) : entry.source === "pin inventory" ? entry.pins / entry.of : 0);
  const sorted = [...ranked.ruled_out].sort((first, second) => priority[first.source] - priority[second.source] || closeness(first) - closeness(second) || (first.id < second.id ? -1 : first.id > second.id ? 1 : 0));
  cut.ruled_out = Math.max(0, sorted.length - EXPLAIN_CAP.RULED_OUT);
  const ruledOut = sorted.slice(0, EXPLAIN_CAP.RULED_OUT).map((entry) => {
    const index = indexOf.get(entry.id), name = entry.by === "taken" ? "pins" : entry.by;
    const evidence = entry.source === "pin inventory" ? { pin: entry.pin, claimed_bad: entry.pins, claimed: entry.of } : entry.found !== undefined ? { backlight_pin: entry.pin, found_pin: entry.found }
      : index === undefined ? null : evidenceFor(name, index);
    return { id: entry.id, source: entry.source, by: entry.by, summary: `${entry.id}: ruled out by ${entry.by} (${entry.source}): ${reasonOf(entry)}`, evidence };
  });
  const summary = `${ranked.candidates.length} offered, ${ranked.ruled_out.length} ruled out${ranked.backlight_filter ? `, backlight filter ${ranked.backlight_filter}` : ""}`;
  const tid = auxiliaryTrace(candidates.filter((candidate) => candidate.above?.step === "aux").length, ranked.candidates.some((row) => row.aspects.aux === "agree"));
  return { candidates, header: { ...explainHeader(corpus), summary, ruled_out_total: ranked.ruled_out.length, ruled_out: ruledOut, truncated: cut, tid } };
}

/**
 * An inventory from a fingerprint record, v2, v3 or v4: each pin's class, millivolts (v2's hundreds as mV, -1 unread) and decay
 * entry, the sweep's settings, the `adc` block, `race` as written (nothing ranks on it), the person's `tech` answer as the panel
 * class, and `i2c` the pairs scanned, from the probe's console `lines` (device.js i2cScans: `i2cscan`, stage-2 `i2c`) and the record's section.
 * @param {any} record
 * @param {Record<string, string>} [answers]
 * @param {any[]} [lines]
 */
export function inventoryFromRecord(record, answers = {}, lines = []) {
  const i2c = i2cScans(lines, record);
  const sweep = record?.decay && typeof record.decay === "object" ? record.decay : null;
  const { pins: decayText = null, ...settings } = sweep ?? {};
  const decay = parseDecayPins(decayText, record?.v) ?? {};
  const stated = (mb) => (Number.isFinite(mb) ? mb : null);
  const inv = { chip: record?.chip ?? null, flash_mb: stated(record?.flash?.mb), psram_mb: record?.psram?.mode === "none" && !Number.isFinite(record.psram.mb) ? 0 : stated(record?.psram?.mb), pins: {}, panel_class: answers.tech === "epaper" ? "epaper" : null, taken: [], touch_bus: touchBusOf(i2c),
    backlight: lampFound(lines), ...reportedDraws(lines, record?.chip), i2c, ...(record?.con ? { con: record.con } : {}), adc: record?.adc ?? null, decay: sweep ? { ...settings, cpu_mhz: record.cpu_mhz ?? null, temp_dc: record.temp_dc ?? null } : null, race: record?.race ?? null };
  const millivolts = (full, hundreds = null) => (Number.isInteger(full) ? full : Number.isInteger(hundreds) ? hundreds * 100 : -1);
  // Each entry on its own, v2 (`:up,dn` in hundreds) or v3 (`:up,dn,both~spread` in mV): one it cannot read is left out.
  for (const part of String(record?.pins ?? "").split(" ").filter(Boolean)) {
    const parsed = parsePins(part);
    if (!parsed) continue;
    const [gpio, pin] = Object.entries(parsed)[0];
    inv.pins[gpio] = { state: STATES[pin.c], mv: millivolts(pin.mv_dn, pin.mvd), mv_up: millivolts(pin.mv_up, pin.mvu), mv_both: millivolts(pin.mv_both),
      spread: millivolts(pin.spread), decay: decay[gpio] ?? null };
  }
  return inv;
}

// ---------------------------------------------------------------------------------------------- design distance


export const DESIGN_VERSION = "design/2";
/** Provisional (research/scan-overlay-2026-10-13: 0/87 folded flips on repeats, 15-26 of 27-29 pins between designs; same model is a proxy). */
export const DESIGN = Object.freeze({ MIN_PINS: 6, SAME_UNIT: 0.035, SAME_MODEL: 0.1, DIFFERENT: 0.4 });

/** A record's decay classes per pin, derived from its raw values, m read as n, a held pin split by the direction its pin class shows (H or L). */
function designSignature(r) {
  if (!r.decay) return null;
  const pins = parsePins(r.pins) ?? {}, out = {};
  for (const [g, c] of Object.entries(foldDecay(decayClass(r)))) {
    const dir = pins[g]?.c;
    out[g] = c[0] === "h" ? `h${dir === "H" || dir === "L" ? dir : "?"}${c.slice(1)}` : c;
  }
  return out;
}

/**
 * How far two records' boards are apart by decay alone -> {n, differ, d, verdict}: the share of shared pins whose folded class or held direction differs.
 * Verdict same_unit, same_model, unsure, different_design, insufficient under DESIGN.MIN_PINS shared pins, or
 * different_chip: a GPIO number names another pin on other silicon.
 */
export function designDistance(a, b) {
  if (a?.chip && b?.chip && a.chip !== b.chip) return { version: DESIGN_VERSION, n: 0, differ: 0, d: null, verdict: "different_chip" };
  const sa = a && designSignature(a), sb = b && designSignature(b);
  const shared = sa && sb ? Object.keys(sa).filter((g) => g in sb) : [];
  const differ = shared.filter((g) => sa[g] !== sb[g]).length, n = shared.length;
  if (n < DESIGN.MIN_PINS) return { version: DESIGN_VERSION, n, differ, d: null, verdict: "insufficient" };
  const d = Math.floor((differ / n) * 1e6 + 0.5) / 1e6;
  const verdict = d <= DESIGN.SAME_UNIT ? "same_unit" : d <= DESIGN.SAME_MODEL ? "same_model" : d >= DESIGN.DIFFERENT ? "different_design" : "unsure";
  return { version: DESIGN_VERSION, n, differ, d, verdict };
}

// ---------------------------------------------------------------------------------------------- I2C pairs

const USJ_PINS = { "ESP32-S2": [19, 20], "ESP32-S3": [19, 20], "ESP32-C3": [18, 19], "ESP32-C6": [12, 13], "ESP32-C5": [13, 14] };
const MCU = (s) => String(s ?? "").toUpperCase().replace(/^ESP32S/, "ESP32-S").replace(/^ESP32C/, "ESP32-C").replace(/^ESP32P/, "ESP32-P");

/**
 * Where to look for a touch bus first, from the corpus's references on this chip -> [{sda, scl, boards}] most boards first:
 * a pair on the native USB pins is dropped while USB-Serial-JTAG is in use (`con.usj`), and the pair 19/20 goes first
 * behind a CH340 bridge (USB 1a86:7523, the Sunton family).
 */
export function i2cPairs(record, corpus) {
  const chip = MCU(record?.chip), usb = USJ_PINS[chip] ?? [];
  const by = new Map();
  for (const r of corpus.refs) {
    if (MCU(r.mcu) !== chip || r.sda < 0 || r.scl < 0) continue;
    if (record?.con?.usj === true && (usb.includes(r.sda) || usb.includes(r.scl))) continue;
    const k = `${r.sda},${r.scl}`;
    by.set(k, { sda: r.sda, scl: r.scl, boards: [...(by.get(k)?.boards ?? []), r.id] });
  }
  const ch340 = record?.usb?.vid === 0x1a86 && record?.usb?.pid === 0x7523;
  const first = (p) => (ch340 && p.sda === 19 && p.scl === 20 ? 0 : 1);
  return [...by.values()].sort((x, y) => first(x) - first(y) || y.boards.length - x.boards.length || x.sda - y.sda || x.scl - y.scl);
}

// ---------------------------------------------------------------------------------------------- electrical distance

export const ELECTRICAL_VERSION = "electrical/1";
/** Provisional (research/scan-overlay-2026-10-13/electrical: repeats 0.000-0.086, designs 0.48-0.76; same model is a proxy). */
export const ELECTRICAL = Object.freeze({ MIN_PINS: 6, SAME_MODEL: 0.15, DIFFERENT: 0.48, FULL_SCALE_MV: 1650 });
const MEASURED = new Set(["F", "H", "L", "A", "X", "U"]);
const SOFT = new Set(["A", "X", "U"]);

/**
 * How far two records' boards are apart by their pin readings -> {n, d, mv, verdict}: per pin both measured, the state
 * class (H and L carry the held direction; analog, active and unstable are half apart), and the millivolts under both
 * pulls only when both records share a source and firmware, since another read path moves them by up to 0.9 V. A
 * separate stream from designDistance, never summed with it.
 */
export function electricalDistance(a, b) {
  if (a?.chip && b?.chip && a.chip !== b.chip) return { version: ELECTRICAL_VERSION, n: 0, d: null, mv: 0, verdict: "different_chip" };
  const pa = parsePins(a?.pins), pb = parsePins(b?.pins);
  const shared = pa && pb ? Object.keys(pa).filter((g) => g in pb && MEASURED.has(pa[g].c) && MEASURED.has(pb[g].c)) : [];
  const samePath = !!a && !!b && a.src === b.src && a.fw === b.fw;
  let sum = 0, mvPins = 0;
  for (const g of shared) {
    const x = pa[g], y = pb[g];
    const parts = [x.c === y.c ? 0 : SOFT.has(x.c) && SOFT.has(y.c) ? 0.5 : 1];
    if (samePath && x.mvu !== null && y.mvu !== null && x.mvd !== null && y.mvd !== null) {
      mvPins++;
      for (const [p, q] of [[x.mvu, y.mvu], [x.mvd, y.mvd]]) parts.push(Math.min(1, (Math.abs(p - q) * 100) / ELECTRICAL.FULL_SCALE_MV));
    }
    sum += parts.reduce((s, v) => s + v, 0) / parts.length;
  }
  const n = shared.length;
  if (n < ELECTRICAL.MIN_PINS) return { version: ELECTRICAL_VERSION, n, d: null, mv: mvPins, verdict: "insufficient" };
  const d = Math.floor((sum / n) * 1e6 + 0.5) / 1e6;
  const verdict = d < ELECTRICAL.SAME_MODEL ? "same_model" : d >= ELECTRICAL.DIFFERENT ? "different_design" : "unsure";
  return { version: ELECTRICAL_VERSION, n, d, mv: mvPins, verdict };
}

// ---------------------------------------------------------------------------------------------- same board, line fit

export const SAME_BOARD_VERSION = "same-board/1";
/** A same unit is decay `same_unit` at most this far apart: tighter than DESIGN.SAME_UNIT, since it authorises a deletion. */
export const SAME_BOARD = Object.freeze({ UNIT_MAX: 0.03 });
const SAME_DESIGN = new Set(["same_unit", "same_model"]);

/**
 * Whether two records are the same board -> {version, same, unit, why, decay, electrical}: chip, flash size and PSRAM
 * size and mode agree, decay says same unit or model and the pin readings say same model, both streams on their own.
 * `unit` adds decay same unit at most SAME_BOARD.UNIT_MAX apart. `why` names the first thing that differs, else "ok".
 */
export function sameBoard(a, b) {
  const decay = designDistance(a, b), electrical = electricalDistance(a, b);
  const psram = (r) => `${r?.psram?.mb ?? 0}/${r?.psram?.mode ?? "none"}`;
  const why = a?.chip !== b?.chip ? "chip" : a?.flash?.mb !== b?.flash?.mb ? "flash" : psram(a) !== psram(b) ? "psram"
    : !SAME_DESIGN.has(decay.verdict) ? "decay" : electrical.verdict !== "same_model" ? "electrical" : "ok";
  const same = why === "ok";
  const unit = same && decay.verdict === "same_unit" && decay.d !== null && decay.d <= SAME_BOARD.UNIT_MAX;
  return { version: SAME_BOARD_VERSION, same, unit, why, decay, electrical };
}

export const LINE_FIT_VERSION = "line-fit/2";
/** Two signal pins' worth: a line without a touch pair on a board whose touch part answered (a resistive variant shares its map). */
export const LINE_TOUCH_PENALTY = 4;
const integer = (x) => (x.includes("x") ? parseInt(x, 16) : parseInt(x, 10));
const listOf = (v, length) => {
  const out = String(v ?? "").split(",").filter((x) => x !== "").map(integer);
  return [...out, ...Array(Math.max(0, length - out.length)).fill(-1)].slice(0, length);
};

/**
 * A setup line's fields (parseLine().fields) against an inventory -> {version, fit, score, why, pin, touch}: as the probe's
 * map scoring, every display pin must be measured and not reserved or taken; the bus must be
 * drivable on the chip; a measured touch bus and backlight must be the line's. Score: 2 a loaded signal, 1 a data line,
 * less LINE_TOUCH_PENALTY when a touch part answered and the line names no touch pair (`touch`: agrees, differs,
 * none_on_line, not_measured).
 */
export function lineFit(fields, inv) {
  const sda = integer(fields.tsda ?? "-1"), scl = integer(fields.tscl ?? "-1"), measured = touchAnswer(inv);
  const touch = !measured ? "not_measured" : sda < 0 ? "none_on_line" : sda === measured.sda && scl === measured.scl ? "agrees" : "differs";
  const no = (why, pin = -1) => ({ version: LINE_FIT_VERSION, fit: false, score: -1, why, pin, touch });
  const bus = fields.bus ?? "spi";
  if (["spi", "i80", "rgb"].includes(bus) && !probeDraws(bus, inv.chip, inv.draws)) return no("bus");
  const sig = listOf(fields.sig, 8), data = listOf(fields.data, 16).slice(0, Math.max(0, integer(fields.dw ?? "0")));
  const taken = new Set(inv.taken ?? []);
  let score = 0;
  for (const [pins, isData] of [[sig, false], [data, true]]) {
    for (const pin of pins) {
      if (pin < 0) continue;
      const state = inv.pins[String(pin)]?.state ?? null;
      if (state === null || state === "reserved" || state === "unusable") return no("reserved", pin);
      if (taken.has(pin)) return no("taken", pin);
      if (scoresAsLoaded(state, isData)) score += isData ? 1 : 2;
    }
  }
  if (touch === "differs") return no("touch_bus", sda);
  const backlight = sig[blSlot(bus)];
  if (Number.isInteger(inv.backlight) && backlight >= 0 && backlight !== inv.backlight) return no("backlight", backlight);
  return { version: LINE_FIT_VERSION, fit: true, score: touch === "none_on_line" ? score - LINE_TOUCH_PENALTY : score, why: "ok", pin: -1, touch };
}

// ---------------------------------------------------------------------------------------------- confidence

export const CONFIDENCE_VERSION = "confidence/1";   // @req SRV-68
/** The measured aspects that tell a board from a sibling with the same pins; only these lift a leader to medium. */
const IDENTITY_ASPECTS = ["touch_pins", "i2c"];
const DECIDING_STEPS = ["evidence", "touch_confirmed"];

/**
 * Rule confidence/1 for one candidate -> {level, basis, tie, pct: null, tier: null}: `basis` the counted aspects that agree (or "perfect_match"); high only for a `perfect`
 * match; medium only for the leader whose `margin` over the next is "decisive", with an identity aspect agreeing and no aspect contradicting; low otherwise. `margin`:
 * "decisive", "minor" (score and the later tie-breaks), "tie" (decided by id alone) or null (unknown). `pct` stays null and `tier` is the calibration's to fill.
 */
export function confidence({ aspects = {}, margin = null, leader = false, perfect = false } = {}) {
  const basis = perfect ? ["perfect_match"] : MEASURED_ASPECTS.filter((name) => aspects[name] === "agree");
  const contradicted = ASPECTS.some((name) => aspects[name] === "contradict");
  const medium = !perfect && leader && margin === "decisive" && !contradicted && IDENTITY_ASPECTS.some((name) => basis.includes(name));
  return { level: perfect ? "high" : medium ? "medium" : "low", basis, tie: margin === "tie", pct: null, tier: null };
}

/**
 * confidence/1 over a ranking made with `{explain: true}` (each row's `explain.above.step` is the margin; a row without explain has none and is low) ->
 * {version, session, candidates}: per candidate its own; the session is the leader's, or high when the service found a `perfect` match, or low with no candidate.
 */
export function rankConfidence(ranked, { perfect = false } = {}) {
  const candidates = ranked.candidates.map((row, position) => {
    const above = row.explain?.above;
    const margin = !row.explain ? null : !above || DECIDING_STEPS.includes(above.step) ? "decisive" : above.step === "id" ? "tie" : "minor";
    return confidence({ aspects: row.aspects, margin, leader: position === 0 });
  });
  return { version: CONFIDENCE_VERSION, session: perfect ? confidence({ perfect: true }) : candidates[0] ?? confidence(), candidates };
}
