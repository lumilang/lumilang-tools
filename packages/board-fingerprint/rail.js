// The rail phase's next step (decided 2026-10-13: the API decides, the probe executes): when a predicted touch bus reads
// clamped (its lines cannot reach V_IH under the internal pull-ups), or low on a pin without an ADC, which is how an
// unpowered part's clamp reads there, a rail feeding it is off, so find the pin that enables it; when the lines are high
// but nothing answers, find its reset; an IO expander on a found bus is switched pin by pin
// first. Stateless: every answer is computed from the probe's records so far (i2cscan, step, touch_reset, expander_step),
// as is the lamp search's order (lampStep). The same table judges a setup line from outside the catalogue (`lineRisks`).
// python/board_rail.py is its twin; vectors/rail.json, lamp.json and line_risks.json. @req SRV-36 @req HW-76 @req HW-84 @req HW-85

import { backlightTier, isLit, lampAnswered, lampLevel, lampPins, litGroup } from "./rank.js";
import { addressOf, classifyAnswer } from "./device.js";
import { lineRoles, shownDegrees, turnedFlags } from "./setup.js";

export const RAIL_VERSION = "rail/5";
/** 0.7 x 3.3 V: the I2C high level a pair must reach for a test to have powered it. */
export const V_IH_MV = 2310;
export const HOLD_MS = 1000;
/** The pairs one `step` scans at most (probe PROBE_PAIRS_MAX). */
export const PAIRS_MAX = 4;
/** Native USB's pins per chip: never driven while USB-Serial-JTAG is in use. */
export const USB_PINS = Object.freeze({ "ESP32-S2": [19, 20], "ESP32-S3": [19, 20], "ESP32-C3": [18, 19], "ESP32-C6": [12, 13] });
const USB = /** @type {Record<string, number[]>} */ (USB_PINS);

/**
 * The pins a setup line would drive that the probe never drives on `chip`: native USB while `con.usj` says it is in use (a strap is driven like any pin). [{field, role, gpio, why}]; empty when the line is safe by this table. A pin the panel only reads (a key, MISO, BUSY, a touch
 * interrupt) is never a risk here.
 * @param {Record<string, string>} fields parseLine's fields
 * @param {string | null} chip
 * @param {{usj?: boolean} | null} [con]
 * @returns {{field: string, role: string, gpio: number, why: string}[]}
 */
export function lineRisks(fields, chip, con = null) {
  return lineRoles(fields).filter((r) => r.out).flatMap(({ field, role, gpio }) => {
    const why = con?.usj === true && (USB[chip ?? ""] ?? []).includes(gpio) ? "native USB in use" : null;
    return why ? [{ field, role, gpio, why }] : [];
  });
}

/** The levels a pin is tested at, from its rest state: pulled low is an active-high enable, pulled high a P-FET's gate. */
function levels(state) {
  if (state === "held_low") return [1];
  if (state === "held_high") return [0];
  return [1, 0];
}

const pairKey = (p) => `${p.sda},${p.scl}`;
const pairWord = (p) => `${p.sda}/${p.scl}`;
const isPin = (value) => Number.isInteger(value) && value >= 0;
/** The probe's `step` drives at most this many pins at once (probe/main/rail.c STEP_GROUP_MAX). */
export const GROUP_MAX = 8;
/** The expander parts the probe has a register map for, by the names i2cscan confirms or a setup line's `exp=` gives. */
const EXPANDER_FAMILY = Object.freeze({ PCA9554: "PCA9554", TCA9554: "PCA9554", PCA9554A: "PCA9554", TCA9555: "TCA9555",
  XL9535: "TCA9555", XL9555: "TCA9555", AW9523: "AW9523", CH422G: "CH422G" });
const EXPANDER_PINS = Object.freeze({ PCA9554: 8, TCA9555: 16, AW9523: 16, CH422G: 8 });
/** A setup line's `expio=` roles, in the order a dark, silent panel is brought up: lcd power, touch reset, lcd reset, backlight. */
const ROLE_ORDER = [2, 3, 1, 0];

/** The family an i2cscan identity ("PCA9554 defaults", "AW9523") or an `exp=` word names, or null. */
const family = (name) => EXPANDER_FAMILY[String(name ?? "").split(" ")[0].toUpperCase()] ?? null;

/** i2cscan's held-low bound: a line an ADC reads below it is held near ground, not clamped into an unpowered part. */
const GROUND_MV = 400;
const nearGround = (mv) => Number.isInteger(mv) && mv >= 0 && mv < GROUND_MV;

/**
 * The probe's records read back: per pair its last `i2cscan` {sda, scl, clamped, low (stuck_low that nine clocks did not
 * release), grounded (an ADC read a line near ground), ok, devices (addresses that are not expanders), expanders [{addr,
 * chip}]}; `results` the tests run, as {kind, pair, pins and levels | rst | addr and pin, ok}; `blocked` the expander pins
 * a latch reset ("0xAA:N").
 */
export function readProbe(lines) {
  const pairs = new Map(), results = [], blocked = new Set();
  // More answers while held, or a pair the probe refused before (-1: its lines did not reach V_IH) that it now scans: the lines rose.
  const worked = (l, pair) => {
    const index = (l.pairs ?? []).findIndex((p) => p[0] === pair.sda && p[1] === pair.scl);
    const before = l.kept_before?.[index] ?? -1, during = l.kept_during?.[index] ?? -1;
    return index >= 0 && (during > Math.max(0, before) || (before < 0 && during >= 0));
  };
  for (const l of lines ?? []) {
    if (l.t === "i2cscan" && Number.isInteger(l.sda) && Number.isInteger(l.scl)) {
      const found = { ...(l.confirmed ?? {}) };
      for (const addr of l.acked_only ?? []) found[addr] = null;
      const expanders = Object.entries(found).filter(([, name]) => family(name)).map(([addr, name]) => ({ addr, chip: family(name) }));
      const devices = Object.keys(found).filter((addr) => !expanders.some((e) => e.addr === addr));
      pairs.set(pairKey(l), { sda: l.sda, scl: l.scl, clamped: l.outcome === "clamped", low: l.outcome === "stuck_low" && l.recovered !== true,
        grounded: nearGround(l.sda_mv) || nearGround(l.scl_mv), ok: l.outcome === "ok", devices, expanders });
    } else if (l.t === "step" && l.group === "test" && Array.isArray(l.pairs)) {
      const asked = String(l.asked ?? "").split(",").filter(Boolean).map((word) => word.split(":").map(Number));
      for (const [sda, scl] of l.pairs) {
        results.push({ kind: "step", pair: { sda, scl }, pins: asked.map((a) => a[0]), levels: asked.map((a) => a[1] ?? 1),
          ok: worked(l, { sda, scl }) });
      }
    } else if (l.t === "touch_reset" && Number.isInteger(l.rst)) {
      results.push({ kind: "reset", pair: { sda: l.sda, scl: l.scl }, rst: l.rst, ok: l.kept > 0 });
    } else if (l.t === "expander_step" && Array.isArray(l.pairs)) {
      for (const [sda, scl] of l.pairs) results.push({ kind: "expander", pair: { sda, scl }, addr: l.addr, pin: l.pin, ok: worked(l, { sda, scl }) });
    } else if (l.t === "expander" && typeof l.blacklisted === "string") {
      blocked.add(l.blacklisted.toUpperCase().replace("0X", "0x"));
    }
  }
  return { pairs: [...pairs.values()], results, blocked };
}

/** Per expander family, its pins most catalogue lines give a role first (lcd power before touch reset before lcd reset before backlight). */
export function expanderPrior(setupLines) {
  const score = {};
  for (const line of setupLines ?? []) {
    const exp = /(?:^| )exp=(\S+)/.exec(line ?? ""), io = /(?:^| )expio=(\S+)/.exec(line ?? "");
    const chip = family(exp?.[1]);
    if (!chip || !io) continue;
    const pins = io[1].split(",").map((word) => (/^-?\d+$/.test(word) ? Number(word) : NaN));
    ROLE_ORDER.forEach((role, rank) => {
      const pin = pins[role];
      if (Number.isInteger(pin) && pin >= 0 && pin < EXPANDER_PINS[chip]) {
        score[chip] ??= {};
        score[chip][pin] = (score[chip][pin] ?? 0) + 10 * (ROLE_ORDER.length - rank);
      }
    });
  }
  return Object.fromEntries(Object.keys(EXPANDER_PINS).map((chip) => [chip, [...Array(EXPANDER_PINS[chip]).keys()]
    .sort((a, b) => (score[chip]?.[b] ?? 0) - (score[chip]?.[a] ?? 0) || a - b)]));
}

/** Every pin a step may not drive on `chip` and why: the pairs, reserved or busy pins, USB in use, the display bus, held pins. */
export function unsafePins(ctx, pairs) {
  const chip = ctx.chip ?? "", excluded = [];
  for (const [g, p] of Object.entries(ctx.pins ?? {})) {
    const gpio = Number(g);
    const why = pairs.some((pair) => [pair.sda, pair.scl].includes(gpio)) ? "an I2C pair under test"
      : ["reserved", "unusable", "busy", "owned", "none"].includes(p.state) ? `${p.state}`
      : ctx.con?.usj === true && (USB[chip] ?? []).includes(gpio) ? "native USB in use"
      : (ctx.display ?? []).includes(gpio) ? "the display bus of the board the shortlist names"
      : ["never", "driven"].includes(backlightTier(p.state, p.mv ?? -1, p.mv_up ?? -1)) ? "held by something stronger than a pull, a divider or a rail"
      : null;
    if (why) excluded.push({ gpio, why });
  }
  return excluded;
}

/** The next expander pin to switch for `pair`, or null: untried, not blacklisted, in catalogue order. */
function expanderTest(expanders, pair, results, blocked, prior) {
  for (const e of expanders) {
    const tried = new Set(results.filter((r) => r.kind === "expander" && r.addr === e.addr).map((r) => r.pin));
    const pins = (prior[e.chip] ?? []).filter((pin) => !tried.has(pin) && !blocked.has(`${e.addr}:${pin}`));
    if (!pins.length) continue;
    const command = `expander sda=${e.bus.sda} scl=${e.bus.scl} addr=${e.addr} chip=${e.chip} pin=${pins[0]} level=1 hold=200 pairs=${pairWord(pair)}`;
    return { remaining: pins.length - 1, test: { command, expander: { ...e }, pin: pins[0], level: 1,
      why: `an ${e.chip} answers at ${e.addr}: its pins are switched one at a time, the ones catalogue boards wire to lcd power and touch reset first` } };
  }
  return null;
}

/** Reset candidates for `pair`: resets board files give on this pair, then on any pair, then safe pins a pull-up holds high (a reset line has one); one at a time. */
function resetTest(ctx, pair, tried, no) {
  const touch = ctx.touch ?? [];
  const onPair = touch.filter((t) => t.sda === pair.sda && t.scl === pair.scl);
  const named = [...onPair, ...touch].map((t) => t.rst).filter((g) => Number.isInteger(g) && g >= 0);
  const pulled = Object.entries(ctx.pins ?? {}).filter(([, p]) => p.state === "held_high").map(([g]) => Number(g)).sort((a, b) => a - b);
  const order = [...new Set([...named, ...pulled])].filter((g) => !no.has(g) && !tried.has(g));
  if (!order.length) return null;
  const interrupt = onPair.find((t) => Number.isInteger(t.int) && t.int >= 0 && !no.has(t.int) && t.int !== order[0])?.int ?? -1;
  const command = `touchrst rst=${order[0]} pair=${pairWord(pair)}${interrupt >= 0 ? ` int=${interrupt} level=0` : ""}`;
  return { remaining: order.length - 1, test: { command, rst: order[0], int: interrupt, level: 0,
    why: named.includes(order[0]) ? "a reset a board file names, pulsed with INT low (a GT911 then answers at 0x5D)"
      : "no named reset is left: the safe pins a pull-up holds high, one at a time" } };
}

const samePair = (a, b) => a.sda === b.sda && a.scl === b.scl;
const holds = (pair, gpio) => pair.sda === gpio || pair.scl === gpio;
const atLevel = (c) => `${c.gpio}:${c.level}`;

/** The clamped pairs a search has to raise, one per two pins: those a board file names (touch or enable) first and in its order of the two, then as scanned. */
function targetsOf(ctx, clamped) {
  const named = [...(ctx.touch ?? []), ...(ctx.power_enable ?? []).flatMap((c) => (c.pairs ?? []).map(([sda, scl]) => ({ sda, scl })))];
  const count = (pair) => named.filter((n) => samePair(n, pair)).length;
  const out = [];
  for (const pair of [...clamped].sort((a, b) => count(b) - count(a))) {
    if (!out.some((o) => holds(o, pair.sda) && holds(o, pair.scl))) out.push(pair);
  }
  return out;
}

/**
 * Power candidates for the clamped `targets`: inside a group that raised one, learned and board-file enables (those a board ties to a
 * target first), then halving the safe pins, the pins of a target last. One step scans up to PAIRS_MAX targets none of its pins is in,
 * so a pin of one pair is still driven while the others are read.
 */
function powerTest(ctx, targets, results, no) {
  const steps = results.filter((r) => r.kind === "step");
  const asPins = (r) => r.pins.map((gpio, index) => ({ gpio, level: r.levels[index] ?? 1 }));
  const openFor = (c) => targets.filter((t) => !holds(t, c.gpio));
  const failed = (c, pair) => steps.some((r) => !r.ok && samePair(r.pair, pair) && asPins(r).some((a) => atLevel(a) === atLevel(c)));
  const won = steps.filter((r) => r.ok && r.pins.length > 1).sort((a, b) => a.pins.length - b.pins.length)[0];
  const fresh = (c) => !no.has(c.gpio) && String(c.gpio) in (ctx.pins ?? {}) && openFor(c).length > 0 && !failed(c, openFor(c)[0]);
  const rank = (c) => {
    const at = openFor(c).findIndex((t) => (c.pairs ?? []).some(([sda, scl]) => samePair(t, { sda, scl })));
    return at < 0 ? targets.length : at;
  };
  const enables = (ctx.power_enable ?? []).map((c, order) => ({ c, order })).sort((x, y) => rank(x.c) - rank(y.c) || x.order - y.order).map((x) => x.c);
  const named = [...(ctx.learned ?? []), ...enables].filter((c) => Number.isInteger(c.gpio) && [0, 1].includes(c.level) && fresh(c));
  const inTarget = (c) => (targets.some((t) => holds(t, c.gpio)) ? 1 : 0);
  const safe = Object.entries(ctx.pins ?? {}).map(([g, p]) => ({ gpio: Number(g), state: p.state }))
    .flatMap((p) => levels(p.state).map((level) => ({ gpio: p.gpio, level }))).filter(fresh)
    .sort((a, b) => inTarget(a) - inTarget(b) || a.gpio - b.gpio);
  const left = won ? asPins(won).filter((c) => !no.has(c.gpio) && !failed(c, won.pair)) : [];
  let group, listed, why, remaining;
  if (left.length) {
    group = left.slice(0, Math.ceil(left.length / 2));
    listed = [won.pair];
    [why, remaining] = [`halving the group that raised ${pairKey(won.pair)}`, left.length - group.length];
  } else if (named.length) {
    group = [{ gpio: named[0].gpio, level: named[0].level }];
    listed = openFor(group[0]);
    why = ctx.learned?.some((c) => c.gpio === named[0].gpio) ? "this fingerprint's enable, learned" : "a board file's power enable";
    remaining = named.length - 1;
  } else {
    if (!safe.length) return null;
    // One level per test: a group is set together, so a pin never appears twice in it.
    const primary = openFor(safe[0])[0];
    const same = safe.filter((c) => c.level === safe[0].level && !holds(primary, c.gpio));
    group = same.slice(0, Math.min(GROUP_MAX, Math.ceil(same.length / 2)));
    listed = [primary];
    [why, remaining] = [`halving the safe pins at level ${safe[0].level}, at most ${GROUP_MAX} at once`, safe.length - group.length];
  }
  const free = targets.filter((t) => !group.some((c) => holds(t, c.gpio)));
  const pairs = [...listed, ...free.filter((t) => !listed.some((l) => samePair(l, t)))].slice(0, PAIRS_MAX);
  const command = `step pins=${group.map(atLevel).join(",")} hold=${HOLD_MS} pairs=${pairs.map(pairWord).join(",")}`;
  const may = [...left, ...named, ...safe].map((c) => c.gpio);
  return { remaining, why, may_drive: [...new Set(may)].sort((a, b) => a - b),
    test: { command, pins: group, hold_ms: HOLD_MS, success: { above_mv: V_IH_MV, ack: false }, why } };
}

/**
 * The next rail step for `ctx` {chip, con, pins: {gpio: {state, mv, mv_up}}, lines: [probe records], display: [gpio],
 * learned: [{gpio, level}], power_enable: [{gpio, level, pairs?: [[sda, scl]]}], touch: [{sda, scl, rst, int}], setup_lines: [catalogue
 * lines]} -> {version, kind, pair, test, excluded, remaining, why}. The probe's records are read as it writes them (`i2cscan`, `step`,
 * `touch_reset`, `expander_step`, `expander`); `test.command` is the console line it runs. kind: none, done (a device that is
 * not an expander answers), found, expander_search, power_search (a clamped pair, or one low on a pin without an ADC; `may_drive`: every
 * pin the search may still drive, for the consent that comes first), reset_search
 * (high and silent, or such a low pair once its supply candidates are spent), exhausted.
 */
export function railStep(ctx) {
  const { pairs, results, blocked } = readProbe(ctx.lines);
  const base = { version: RAIL_VERSION, kind: "none", pair: null, test: null, excluded: [], remaining: 0, why: "no I2C pair has been read yet" };
  if (!pairs.length) return base;
  const answered = pairs.find((p) => p.devices.length > 0);
  if (answered) return { ...base, kind: "done", pair: { sda: answered.sda, scl: answered.scl }, why: `a device answers on ${pairKey(answered)}` };
  const unpowered = (p) => p.clamped || (p.low && !p.grounded);
  const targets = targetsOf(ctx, pairs.filter(unpowered));
  const won = results.find((r) => r.ok && (r.kind !== "step" || r.pins.length === 1));
  const raised = results.find((r) => r.ok && r.kind === "step");
  // A pair a group raised reads as powered in its last scan, so it stays the one the search is on.
  const pair = won?.pair ?? raised?.pair ?? targets[0] ?? pairs.find((p) => p.ok) ?? pairs[pairs.length - 1];
  const at = { sda: pair.sda, scl: pair.scl };
  if (won) {
    const what = won.kind === "step" ? `GPIO ${won.pins[0]} at ${won.levels[0] ?? 1}` : won.kind === "reset" ? `a reset pulse on GPIO ${won.rst}` : `expander ${won.addr} pin ${won.pin}`;
    return { ...base, kind: "found", pair: at, why: `${what} brings ${pairKey(pair)} up` };
  }
  const expanders = pairs.flatMap((p) => p.expanders.map((e) => ({ ...e, bus: { sda: p.sda, scl: p.scl } })));
  const viaExpander = expanderTest(expanders, at, results, blocked, expanderPrior(ctx.setup_lines));
  if (viaExpander) return { ...base, kind: "expander_search", pair: at, ...viaExpander, why: viaExpander.test.why };
  if (targets.length || raised) {
    // The power search keeps off a bus that answered; a pair that only was scanned is no reason, and each step leaves out what it reads.
    const held = unsafePins(ctx, pairs.filter((p) => p.devices.length || p.expanders.length));
    const power = powerTest(ctx, raised ? [at] : targets, results, new Set(held.map((e) => e.gpio)));
    if (power) return { ...base, kind: "power_search", pair: at, excluded: held, ...power };
  }
  const excluded = unsafePins(ctx, pairs);
  const no = new Set(excluded.map((e) => e.gpio));
  if (!raised && targets[0]?.clamped) return { ...base, kind: "exhausted", pair: at, excluded, why: `no safe pin is left to try for ${pairKey(pair)}` };
  const tried = new Set(results.filter((r) => r.kind === "reset").map((r) => r.rst));
  const reset = resetTest(ctx, at, tried, no);
  return reset ? { ...base, kind: "reset_search", pair: at, excluded, ...reset, why: reset.test.why }
    : { ...base, kind: "exhausted", pair: at, excluded, why: `${pairKey(pair)} is ${pair.low ? "low" : "high"} and silent, and no safe reset candidate is left` };
}

/** Strapping pins per chip (each chip's Espressif datasheet, "Strapping Pins"): a wake before selection never pulses one (DEC-170). */
export const STRAP_PINS = Object.freeze({ ESP32: [0, 2, 5, 12, 15], "ESP32-S2": [0, 45, 46], "ESP32-S3": [0, 3, 45, 46], "ESP32-C3": [2, 8, 9],
  "ESP32-C6": [8, 9, 15], "ESP32-P4": [34, 35, 36, 37, 38] });
/** The pin states a run measured as safe to drive: free, or held by a pull or a rail weaker than the probe's 5 mA. */
const MEASURED = Object.freeze(["free", "held_high", "held_low"]);

/** A touch part classifyAnswer() names answered on `pair` in its last scan. */
function touchFound(lines, pair) {
  const scans = (lines ?? []).filter((l) => l.t === "i2cscan" && l.sda === pair.sda && l.scl === pair.scl);
  const last = scans[scans.length - 1];
  const answered = last ? [...Object.keys(last.confirmed ?? {}).map((address) => [address, last.confirmed[address]]), ...(last.acked_only ?? []).map((address) => [address, null])] : [];
  return answered.some(([address, identity]) => classifyAnswer(addressOf(address) ?? "", identity) === "touch");
}

/** The resistive read (R) of a board's stated SPI touch set at rest, or null with its refusals in `refused`; MISO is only read, so only its use is checked. */
function resistiveCommand(target, ctx, strap, refused) {
  const spi = target.spi, excluded = new Map(unsafePins(ctx, []).map((entry) => [entry.gpio, entry.why]));
  const roles = [["sck", spi.sck], ["mosi", spi.mosi], ["cs", spi.cs], ["miso", spi.miso]];
  const why = (role, gpio) => (!isPin(gpio) ? "not stated" : role !== "miso" && !MEASURED.includes(ctx.pins?.[gpio]?.state) ? "not measured free or held"
    : excluded.get(gpio) ?? (role !== "miso" && strap.has(gpio) ? "a strap pin" : null));
  const unsafe = roles.map(([role, gpio]) => [role, gpio, why(role, gpio)]).filter(([, , reason]) => reason);
  for (const [role, gpio, reason] of unsafe) refused.push({ board: target.board, gpio: isPin(gpio) ? gpio : null, why: `${role}: ${reason}` });
  return unsafe.length ? null : `xpt2046 sck=${spi.sck} mosi=${spi.mosi} miso=${spi.miso} cs=${spi.cs} rest=1`;
}

/**
 * The touch the shortlisted boards state, tried before a board is selected (DEC-170): `ctx` as railStep's plus `touch_stated` [{board, sda, scl,
 * rst, int, enable: {gpio, level} | null, spi: {sck, mosi, miso, cs} | null, contradicted}]. For the first board the record does not contradict and
 * whose step was not yet sent: an SPI set read at rest (`xpt2046 ... rest=1`) until one names an XPT2046; else, while its pair shows no touch part,
 * `touchrst` with its enable held for the pulse and scan (`pwr=G:L`), or `step` on the enable alone. A driven pin must be measured free or held this
 * run and be no strap, reserved pin, native USB, pair line, display pin or driven line; INT is dropped, not refused.
 * -> {version, kind: "resistive" | "wake" | "none", board, test: {commands, pins} | null, refused: [{board, gpio, why}], why}
 */
export function statedTouchStep(ctx) {
  const strap = new Set(STRAP_PINS[ctx.chip ?? ""] ?? []), refused = [];
  const sent = new Set((ctx.lines ?? []).filter((l) => l.t === "sent" && Array.isArray(l.commands)).map((l) => l.commands.join("\n")));
  const resistiveFound = (ctx.lines ?? []).some((l) => l.t === "tid" && l.tech === "R" && l.found);
  for (const target of ctx.touch_stated ?? []) {
    if (target.spi) {
      if (resistiveFound) continue;
      if (target.contradicted) { refused.push({ board: target.board, gpio: null, why: "the record contradicts its board file" }); continue; }
      const command = resistiveCommand(target, ctx, strap, refused);
      if (!command || sent.has(command)) continue;
      return { version: RAIL_VERSION, kind: "resistive", board: target.board, test: { commands: [command], pins: [target.spi.sck, target.spi.mosi, target.spi.cs] }, refused,
        why: `${target.board} states an SPI touch on CS ${target.spi.cs}: read at rest, nobody asked` };
    }
    const pair = { sda: target.sda, scl: target.scl };
    if (!isPin(pair.sda) || !isPin(pair.scl) || touchFound(ctx.lines, pair)) continue;
    if (target.contradicted) { refused.push({ board: target.board, gpio: null, why: "the record contradicts its board file" }); continue; }
    const excluded = new Map(unsafePins(ctx, [pair]).map((entry) => [entry.gpio, entry.why]));
    const unsafe = (gpio) => excluded.get(gpio) ?? (!MEASURED.includes(ctx.pins?.[gpio]?.state) ? "not measured free or held" : strap.has(gpio) ? "a strap pin" : null);
    const safe = (gpio, role) => {
      if (!isPin(gpio)) return false;
      const why = unsafe(gpio);
      if (why) refused.push({ board: target.board, gpio, why: `${role}: ${why}` });
      return !why;
    };
    const enable = target.enable && [0, 1].includes(target.enable.level) && safe(target.enable.gpio, "power enable") ? target.enable : null;
    const reset = safe(target.rst, "reset") && target.rst !== enable?.gpio ? target.rst : -1;
    const interrupt = reset >= 0 && isPin(target.int) && ![reset, enable?.gpio].includes(target.int) && !unsafe(target.int) ? target.int : -1;
    const command = reset >= 0 ? `touchrst rst=${reset} pair=${pairWord(pair)}${interrupt >= 0 ? ` int=${interrupt} level=0` : ""}${enable ? ` pwr=${enable.gpio}:${enable.level}` : ""}`
      : enable ? `step pins=${enable.gpio}:${enable.level} hold=${HOLD_MS} pairs=${pairWord(pair)}` : null;
    if (!command || sent.has(command)) continue;
    const pins = [enable?.gpio, reset, interrupt].filter((gpio) => isPin(gpio));
    return { version: RAIL_VERSION, kind: "wake", board: target.board, test: { commands: [command], pins }, refused,
      why: `${target.board} states its touch ${reset >= 0 ? "reset" : "power enable"} on GPIO ${reset >= 0 ? reset : enable.gpio}; ${pairWord(pair)} shows no touch part yet` };
  }
  return { version: RAIL_VERSION, kind: "none", board: null, test: null, refused, why: "no shortlisted board has a safe touch read, reset or enable left to try" };
}

/** The setup-line keys the probe's `lamp map` stages (probe HW-86); it would only name the others as ignored. */
const LAMP_KEYS = Object.freeze(["ctrl", "bus", "w", "h", "dw", "sig", "data", "ispi", "rgb", "invert", "bl_low", "swap_xy", "mirror_x", "mirror_y", "pwr",
  "bgr", "swap_bytes", "gap", "exp", "expa", "expbus", "expio", "explow", "expup", "exhold", "dsi"]);
/** The probe's console reads at most this many bytes a line. */
export const CONSOLE_LINE_MAX = 95;
export const LAMP_HOLD_MS = 20000;
/** The blink period the lamp step asks the probe for: a faint IPS glow needs a second to be seen. */
export const LAMP_BLINK_MS = 1000;
const LAMP_OPTIONS = [{ value: "lit", label: "Lit or blinking: white, or a faint grey glow" }, { value: "dark", label: "Dark" },
  { value: "steady", label: "Lit and steady: not blinking" }, { value: "again", label: "Show me again" }];
/** The lamp step's question, as the person reads it: an IPS panel shows only a faint glow behind an uninitialised frame. `again` is a request, not an answer. */
export const LAMP_QUESTION = Object.freeze({ id: "lamp.lit", text: "Look at the screen, shaded or at an angle. Is it lit? On an IPS panel a faint grey glow counts as lit.", options: LAMP_OPTIONS });
/** The same question while the lamp or the frame blinks: a change needs no remembered level. */
export const LAMP_BLINK_QUESTION = Object.freeze({ id: "lamp.lit", text: "Watch the screen, not an LED, shaded or at an angle. It blinks about once a second. Is it lit or blinking? A faint grey glow counts.",
  options: LAMP_OPTIONS });
const MAP_ID = /^[A-Za-z0-9_.-]{1,39}$/;
/** Glass without a lamp behind it: the search is skipped. */
const NO_LAMP = Object.freeze(["oled", "amoled", "epaper"]);

/** The console lines that stage `map` {id, line} on the probe, `lamp map clear` first; null when its id or a word cannot be sent. */
export function lampMapLines(map) {
  if (!MAP_ID.test(map?.id ?? "")) return null;
  const all = String(map.line ?? "").split(/\s+/), field = (key) => all.find((word) => word.startsWith(`${key}=`))?.slice(key.length + 1);
  const degrees = shownDegrees({ rot: field("rot"), rotm: field("rotm") });
  // The probe has no rotation: one triple draws the turned picture the panel shows (HW-70).
  const shown = degrees % 360 ? turnedFlags(["swap_xy", "mirror_x", "mirror_y"].map((key) => (field(key) === "1" ? 1 : 0)), degrees) : null;
  const words = [`id=${map.id}`, ...all.filter((word) => LAMP_KEYS.includes(word.split("=")[0]) && !(shown && /^(?:swap_xy|mirror_x|mirror_y)=/.test(word))),
    ...(shown ? ["swap_xy", "mirror_x", "mirror_y"].map((key, index) => `${key}=${shown[index]}`) : [])];
  const lines = ["lamp map clear"];
  let at = "lamp map";
  for (const word of words) {
    if (`lamp map ${word}`.length > CONSOLE_LINE_MAX) return null;
    if (`${at} ${word}`.length > CONSOLE_LINE_MAX) {
      lines.push(at);
      at = "lamp map";
    }
    at += ` ${word}`;
  }
  return [...lines, at];
}

/** Every GPIO a map's line drives or holds: sig, data, ispi, pwr and the expander's I2C pair (expio's pins are the expander's, not the chip's). */
export function mapPins(line) {
  const out = new Set();
  for (const word of String(line ?? "").split(/\s+/)) {
    const [key, value] = word.split("=");
    if (!["sig", "data", "ispi", "pwr", "expbus"].includes(key) || value === undefined) continue;
    for (const item of value.split(",")) {
      const head = item.split(":")[0];
      if (/^\d+$/.test(head)) out.add(Number(head));
    }
  }
  return [...out].sort((a, b) => a - b);
}

/**
 * The white-first lamp search's next step through `map` {id, line} (HW-76): the map alone drawn white; lit, then nothing driven at
 * all tells always_on from the map's own pin; dark, the groups in order held high with the white frame, then all of them held low
 * (an active-low lamp), then the lit group halved at its level, one half at a time, until one pin is lit alone. The group blinks
 * (the frame, with no pins) while the question is open; the nothing-driven check stays steady. `records` are the probe's `{"t":"lamp"}` lines. A question whose record has answer null
 * is asked again once, the same commands with `test.retry` 1 (an already-sent check must let it through); asked twice without an
 * answer the kind is `unanswered_twice`, no test: a silence is not "dark", and the group search drives eight pins at once.
 * With `map` null the search skips the map and its checks: each group is held with `white=0` and blinking until one pin is lit alone (the glass may show only a faint glow).
 */
function lampSearch(map, groups, records) {
  const staged = map ? lampMapLines(map) : [];
  const done = { test: null, found: null };
  if (!staged) return { ...done, kind: "no_map", why: "the map's id or a word of its line does not fit the probe's console line" };
  const step = (pins, white, kind, why, level = 1) => {
    // A timed-out question (answer null) is neither lit nor dark: asked once more, then the search stops; a late answer never counts.
    const silent = records.filter((record) => record.answer == null && record.white === white && (!white || record.map === map.id) && lampPins(record).join() === pins.join() && (!pins.length || lampLevel(record) === level)).length;
    if (silent > 1) return { ...done, kind: "unanswered_twice", why: "the lamp question was not answered twice" };
    const blink = pins.length > 0 || white;   // nothing to blink in the bare check
    const command = `lamp${pins.length ? ` pins=${pins.map((gpio) => `${gpio}:${level}`).join(",")}` : ""}${white ? " white=1" : map ? "" : " white=0"} hold=${LAMP_HOLD_MS}${blink ? ` blink=${LAMP_BLINK_MS}` : ""}`;
    return { kind, found: null, why, test: { commands: [...(white ? staged : []), command], command, pins, level, white, hold_ms: LAMP_HOLD_MS, blink, ...(blink && { blink_ms: LAMP_BLINK_MS }),
      question: blink ? LAMP_BLINK_QUESTION : LAMP_QUESTION, why, ...(silent && { retry: 1 }) } };
  };
  const mine = map ? records.filter((l) => l.map === map.id) : records.filter((l) => l.white === false && !l.map);
  const tried = mine.filter(lampAnswered), shown = map ? `${map.id} white` : "no map drawn";
  if (map) {
    if (mine.some((l) => l.white === "failed")) return { ...done, kind: "no_frame", why: `${map.id} did not come up on the probe, so no white frame shows a lamp; the board-settings test decides` };
    const alone = tried.find((l) => !lampPins(l).length);
    if (!alone) return step([], true, "map_trial", `${map.id} drawn white with its own pins: does it light the screen?`);
    if (isLit(alone)) {
      const bare = records.find((l) => l.white === false && !lampPins(l).length && lampAnswered(l));
      if (!bare) return step([], false, "always_on_check", `${map.id} lights the screen: is it lit with nothing driven at all?`);
      return isLit(bare) ? { ...done, kind: "always_on", why: "lit with nothing driven: the lamp is always on" }
        : { ...done, kind: "map_lamp", why: `the lamp is a pin ${map.id} drives` };
    }
  }
  const groupsTried = tried.filter((l) => lampPins(l).length);
  const group = litGroup(groupsTried);
  if (!group) {
    for (const level of [1, 0]) {
      const seen = new Set(groupsTried.filter((l) => lampLevel(l) === level).map((l) => lampPins(l).join(",")));
      const next = groups.findIndex((g) => !seen.has(g.join(",")));
      if (next >= 0) return step(groups[next], !!map, "group_search", `${shown} with group ${next + 1} of ${groups.length} held ${level ? "high" : "low, for an active-low lamp"}`, level);
    }
    return { ...done, kind: "exhausted", why: `every safe group was held high and then low with ${shown} and the screen stayed dark` };
  }
  const { left } = group;
  if (!left.length) return { ...done, kind: "lost", why: "the answers contradict each other: no pin of the lit group is left" };
  if (group.gpio !== null) return { ...done, kind: "found", found: { gpio: left[0], level: group.level }, why: `GPIO ${left[0]} lights the screen with ${shown}, held ${group.level ? "high" : "low"}` };
  const half = left.length === 1 ? left : left.slice(0, Math.ceil(left.length / 2));
  return step(half, !!map, "halving", left.length === 1 ? `GPIO ${left[0]} alone, to confirm` : `halving the lit group: ${half.length} of ${left.length}`, group.level);
}

/**
 * The lamp search's candidates (HW-76, decided 2026-10-13): every safe pin, not only pins a map names, ordered by the catalogue
 * prior - how many corpus maps put their backlight there, a shortlisted map counting ten - then free, pulled and unknown tiers and
 * pin number; never the shown map's bus pins (`display`), its power enable, the live touch bus or what unsafePins excludes. Groups
 * of at most GROUP_MAX in that order. ctx {chip, con, pins, display, power_enable: [{gpio}], touch_bus: {sda, scl} | null,
 * shortlist: [map id], map: {id, line} | null, lines: [probe records], tech} with `corpus` the probe corpus -> {version, pins,
 * groups, prior, excluded, why, search: {kind, test, found, why}}; `search.test.commands` are the console lines the probe runs.
 */
export function lampStep(ctx, corpus) {
  const live = ctx.touch_bus ? [ctx.touch_bus] : [];
  const excluded = unsafePins(ctx, live);
  for (const e of ctx.power_enable ?? []) if (Number.isInteger(e.gpio) && !excluded.some((x) => x.gpio === e.gpio)) excluded.push({ gpio: e.gpio, why: "the map's power enable" });
  for (const gpio of mapPins(ctx.map?.line)) if (!excluded.some((x) => x.gpio === gpio)) excluded.push({ gpio, why: "a pin of the map drawn white" });
  const no = new Set(excluded.map((e) => e.gpio));
  const shortlist = new Set(ctx.shortlist ?? []), prior = {};
  for (const c of corpus?.candidates ?? []) {
    const bl = c.sig?.[c.bus === "spi" ? 6 : c.bus === "rgb" ? 4 : 5];
    if (Number.isInteger(bl) && bl >= 0) prior[bl] = (prior[bl] ?? 0) + (shortlist.has(c.id) ? 10 : 1);
  }
  const tier = { free: 0, pulled: 1, unknown: 2 };
  const pins = Object.entries(ctx.pins ?? {}).map(([g, p]) => ({ gpio: Number(g), tier: tier[backlightTier(p.state, p.mv ?? -1, p.mv_up ?? -1)] ?? 3 }))
    .filter((p) => !no.has(p.gpio) && p.tier < 3)
    .sort((a, b) => (prior[b.gpio] ?? 0) - (prior[a.gpio] ?? 0) || a.tier - b.tier || a.gpio - b.gpio).map((p) => p.gpio);
  const groups = [];
  for (let at = 0; at < pins.length; at += GROUP_MAX) groups.push(pins.slice(at, at + GROUP_MAX));
  const search = NO_LAMP.includes(ctx.tech) ? { kind: "skip", test: null, found: null, why: `${ctx.tech} glass has no lamp to find` }
    : lampSearch(ctx.map ?? null, groups, (ctx.lines ?? []).filter((l) => l.t === "lamp"));
  return { version: RAIL_VERSION, pins, groups, prior: Object.fromEntries(pins.filter((g) => prior[g]).map((g) => [g, prior[g]])), excluded,
    why: pins.length ? "every safe pin, the ones corpus maps name as a backlight first" : "no safe pin is left for the lamp", search };
}
