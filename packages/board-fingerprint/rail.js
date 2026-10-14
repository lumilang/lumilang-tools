// The rail phase's next step (decided 2026-10-13: the API decides, the probe executes): when a predicted touch bus reads
// clamped (its lines cannot reach V_IH under the internal pull-ups) a rail feeding it is off, so find the pin that enables
// it; when the lines are high but nothing answers, find its reset. Stateless: every answer is computed from the probe's
// lines so far (`i2c_pair` readings and `rail_test` results). The same table judges a setup line from outside the catalogue
// (`lineRisks`). python/board_rail.py is its twin; vectors/rail.json and line_risks.json. @req SRV-36

import { backlightTier } from "./rank.js";
import { lineRoles } from "./setup.js";

export const RAIL_VERSION = "rail/1";
/** 0.7 x 3.3 V: the I2C high level a pair must reach for a test to have powered it. */
export const V_IH_MV = 2310;
export const HOLD_MS = 1000;
/** Pins a test or an unvetted setup line never drives, per chip: boot straps whose level at reset matters, beyond what the record marks reserved. */
export const RISKY_STRAPS = Object.freeze({ "ESP32-S3": [0, 3, 45, 46], "ESP32-S2": [0, 45, 46], ESP32: [0, 2, 5, 12, 15], "ESP32-C3": [2, 8, 9], "ESP32-C6": [8, 9, 15], "ESP32-P4": [34, 35, 36, 37, 38] });
/** Native USB's pins per chip: never driven while USB-Serial-JTAG is in use. */
export const USB_PINS = Object.freeze({ "ESP32-S2": [19, 20], "ESP32-S3": [19, 20], "ESP32-C3": [18, 19], "ESP32-C6": [12, 13] });
const USB = /** @type {Record<string, number[]>} */ (USB_PINS);

/**
 * The pins a setup line would drive that the probe never drives on `chip`: a boot strap, or native USB while `con.usj` says it is in
 * use. [{field, role, gpio, why}]; empty when the line is safe by this table. A pin the panel only reads (a key, MISO, BUSY, a touch
 * interrupt) is never a risk here.
 * @param {Record<string, string>} fields parseLine's fields
 * @param {string | null} chip
 * @param {{usj?: boolean} | null} [con]
 * @returns {{field: string, role: string, gpio: number, why: string}[]}
 */
export function lineRisks(fields, chip, con = null) {
  const straps = /** @type {Record<string, number[]>} */ (RISKY_STRAPS)[chip ?? ""] ?? [];
  return lineRoles(fields).filter((r) => r.out).flatMap(({ field, role, gpio }) => {
    const why = straps.includes(gpio) ? "a boot strap" : con?.usj === true && (USB[chip ?? ""] ?? []).includes(gpio) ? "native USB in use" : null;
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

/**
 * The next rail step for `ctx` {chip, con, pins: {gpio: {state, mv, mv_up}}, lines: [probe lines], display: [gpio],
 * learned: [{gpio, level}], power_enable: [{gpio, level}], touch: [{sda, scl, rst, int}]} -> {version, kind, pair,
 * test, excluded, remaining, why}. kind: none (no pair read yet), done (a pair answers), found (one pin raised a pair),
 * power_search or reset_search (`test`: the pins to set together and their levels, held HOLD_MS, then released and the
 * pair read again; a success is the pair above V_IH_MV and a device answering), exhausted (nothing safe is left).
 */
export function railStep(ctx) {
  const lines = ctx.lines ?? [];
  const pairs = lines.filter((l) => l.t === "i2c_pair" && Number.isInteger(l.sda) && Number.isInteger(l.scl));
  const tests = lines.filter((l) => l.t === "rail_test" && Array.isArray(l.pins));
  const base = { version: RAIL_VERSION, kind: "none", pair: null, test: null, excluded: [], remaining: 0, why: "no I2C pair has been read yet" };
  if (!pairs.length) return base;
  const answered = pairs.find((p) => Array.isArray(p.ack) && p.ack.length > 0);
  if (answered) return { ...base, kind: "done", pair: { sda: answered.sda, scl: answered.scl }, why: `a device answers on ${pairKey(answered)}` };
  const pair = pairs.find((p) => p.clamped === true) ?? pairs[pairs.length - 1];
  const at = { sda: pair.sda, scl: pair.scl };
  const forPair = tests.filter((t) => t.sda === pair.sda && t.scl === pair.scl);
  const won = forPair.filter((t) => t.ok === true);
  const single = won.find((t) => t.pins.length === 1);
  if (single) return { ...base, kind: "found", pair: at, test: null, why: `GPIO ${single.pins[0].gpio} at ${single.pins[0].level} powers ${pairKey(pair)}` };

  if (pair.clamped !== true) {
    const tried = new Set(forPair.map((t) => t.pins.map((p) => p.gpio).join(",")));
    const rst = (ctx.touch ?? []).filter((t) => t.sda === pair.sda && t.scl === pair.scl && t.rst >= 0 && !tried.has(String(t.rst)));
    if (!rst.length) return { ...base, kind: "exhausted", pair: at, why: `${pairKey(pair)} is high and silent, and no reset pin is known for it` };
    return { ...base, kind: "reset_search", pair: at, remaining: rst.length - 1,
      test: { pins: [{ gpio: rst[0].rst, level: 0 }], then: [{ gpio: rst[0].rst, level: 1 }], hold_ms: 20,
        why: `the reset a board file on this bus names; a GT911's INT level during reset picks 0x5D or 0x14` } };
  }

  // A pair clamped: a power search. What may never be driven, and why.
  const chip = ctx.chip ?? "", excluded = [];
  const out = (gpio, why) => excluded.push({ gpio, why });
  const no = new Set();
  for (const [g, p] of Object.entries(ctx.pins ?? {})) {
    const gpio = Number(g);
    const why = [pair.sda, pair.scl].includes(gpio) ? "the clamped pair itself"
      : ["reserved", "unusable", "busy", "owned", "none"].includes(p.state) ? `${p.state}`
      : (RISKY_STRAPS[chip] ?? []).includes(gpio) ? "a boot strap"
      : ctx.con?.usj === true && (USB[chip] ?? []).includes(gpio) ? "native USB in use"
      : (ctx.display ?? []).includes(gpio) ? "the display bus of the board the shortlist names"
      : ["never", "driven"].includes(backlightTier(p.state, p.mv ?? -1, p.mv_up ?? -1)) ? "held by something stronger than a pull, a divider or a rail"
      : null;
    if (why) { no.add(gpio); out(gpio, why); }
  }
  // Every (pin, level) a test has already covered without success.
  const lost = new Set(forPair.filter((t) => t.ok !== true).flatMap((t) => t.pins.map((p) => `${p.gpio}:${p.level}`)));
  const fresh = (c) => !no.has(c.gpio) && String(c.gpio) in (ctx.pins ?? {}) && !lost.has(`${c.gpio}:${c.level}`);
  const named = [...(ctx.learned ?? []), ...(ctx.power_enable ?? [])].filter((c) => Number.isInteger(c.gpio) && [0, 1].includes(c.level) && fresh({ gpio: c.gpio, level: c.level }));
  const test = (pins, why, remaining) => ({ ...base, kind: "power_search", pair: at, excluded, remaining, why,
    test: { pins, hold_ms: HOLD_MS, success: { above_mv: V_IH_MV, ack: true }, release: true, verify_baseline: true, why } });

  // A group that raised the pair: halve inside it until one pin is left.
  const group = won.filter((t) => t.pins.length > 1).sort((a, b) => a.pins.length - b.pins.length)[0];
  if (group) {
    const left = group.pins.filter((c) => !lost.has(`${c.gpio}:${c.level}`));
    const half = left.slice(0, Math.ceil(left.length / 2));
    return test(half, `halving the group that raised ${pairKey(pair)}`, left.length - half.length);
  }
  if (named.length) return test([{ gpio: named[0].gpio, level: named[0].level }], ctx.learned?.some((c) => c.gpio === named[0].gpio) ? "this fingerprint's enable, learned" : "a board file's power enable", named.length - 1);
  const safe = Object.entries(ctx.pins ?? {}).map(([g, p]) => ({ gpio: Number(g), state: p.state })).sort((a, b) => a.gpio - b.gpio)
    .flatMap((p) => levels(p.state).map((level) => ({ gpio: p.gpio, level }))).filter(fresh);
  if (!safe.length) return { ...base, kind: "exhausted", pair: at, excluded, why: `no safe pin is left to try for ${pairKey(pair)}` };
  // One level per test: a group is set together, so a pin never appears twice in it.
  const level = safe[0].level, same = safe.filter((c) => c.level === level);
  const half = same.slice(0, Math.ceil(same.length / 2));
  return test(half, `halving the safe pins at level ${level}`, safe.length - half.length);
}
