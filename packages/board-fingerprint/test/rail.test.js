// The power search on what a probe read on an elecrow_crowpanel_128_rotary with its supply off: GPIO 1 high powers the touch bus on 6/7,
// whose chip then stays silent (it also wants its reset), so only the lines rising says the switch was found. @req SRV-36 @req SRV-128
import { test } from "node:test";
import assert from "node:assert/strict";
import { CONSOLE_LINE_MAX, railStep } from "../rail.js";

const pin = (state, mv = -1, mv_up = -1) => ({ state, mv, mv_up });
const free = () => pin("free"), high = () => pin("held_high");
const PINS = {
  0: free(), 1: pin("held_low", 0, 1316), 2: pin("held_low", 0, 1323), 3: pin("analog", 0, 1782), 4: pin("free", 0, 3198), 5: pin("held_low", 0, 1523),
  6: pin("held_low", 624, 1365), 7: pin("held_low", 593, 1328), 8: pin("free", 0, 3198), 9: pin("held_low", 0, 1593), 10: pin("held_low", 0, 1674),
  11: pin("held_low", 3, 1718), 12: free(), 13: pin("held_low", 672, 1335), 14: free(), 15: free(), 16: free(), 17: free(), 18: free(),
  19: pin("reserved"), 20: pin("reserved"), 21: free(), 38: high(), 39: high(), 40: free(), 41: high(), 42: high(), 43: high(), 44: high(),
  45: high(), 46: free(), 47: free(), 48: high(),
};
const scan = ([sda, scl], outcome) => ({ t: "i2cscan", sda, scl, outcome, confirmed: {}, acked_only: [] });
const CLAMPED = [[8, 9], [11, 10], [10, 11], [3, 2], [2, 3], [6, 7], [7, 6], [1, 3]];
const SILENT = [[38, 39], [18, 17], [47, 48], [17, 18], [15, 16], [48, 47], [16, 15], [39, 40], [40, 39], [15, 14], [39, 38], [14, 15], [8, 18], [18, 8], [41, 42], [42, 41]];
const LINES = [...CLAMPED.map((p) => scan(p, "clamped")), ...SILENT.map((p) => scan(p, "ok"))];
const ctx = (extra = {}) => ({ chip: "ESP32-S3", con: { usj: true }, pins: PINS, lines: LINES, display: [], learned: [], power_enable: [], touch: [], setup_lines: [], ...extra });

/** What the probe writes for a `step` command on a board whose `supply` pin, held at 1, powers the lines of `rail`: each pair's scan while held, then the step. */
function probe(command, supply, rail) {
  const [, asked, words] = /^step pins=(\S+) hold=1000 pairs=(\S+)$/.exec(command);
  const pins = asked.split(",").map((w) => w.split(":").map(Number)), pairs = words.split(",").map((w) => w.split("/").map(Number));
  assert.ok(command.length <= CONSOLE_LINE_MAX, `fits the console: ${command}`);
  assert.ok(pairs.length <= 4, "at most PROBE_PAIRS_MAX pairs");
  for (const [gpio] of pins) assert.ok(!pairs.some((p) => p.includes(gpio)), `GPIO ${gpio} is in a pair it is told to scan: ${command}`);
  const on = pins.some(([g, level]) => g === supply && level === 1);
  const up = pairs.map((p) => on && p.every((g) => rail.includes(g)));
  return [...pairs.map((p, i) => scan(p, up[i] ? "ok" : "clamped")),
    { t: "step", group: "test", asked, drove: pins.map((p) => p[0]), pairs, kept_before: pairs.map(() => -1), kept_during: up.map((u) => (u ? 0 : -1)) }];
}

function search(context, supply = 1, rail = [6, 7]) {
  const lines = [...context.lines], driven = [], shown = new Set(railStep(context).may_drive);
  for (let tries = 0; tries < 60; tries++) {
    const step = railStep({ ...context, lines });
    if (step.kind !== "power_search") return { step, tries, driven };
    for (const { gpio } of step.test.pins) {
      assert.ok(shown.has(gpio), `GPIO ${gpio} was not among the pins said before the first try`);
      driven.push(gpio);
    }
    lines.push(...probe(step.test.command, supply, rail));
  }
  return assert.fail("the search does not end");
}

test("the switch is found by halving the safe pins, though GPIO 1 was once scanned as a bus line and no chip answers", () => {
  const { step, tries } = search(ctx());
  assert.equal(step.kind, "found", step.why);
  assert.match(step.why, /^GPIO 1 at 1 /);
  assert.ok(tries <= 20, `${tries} tries`);
});

test("a board file's enable is tried on every clamped pair at once, not only the first", () => {
  const { step, tries } = search(ctx({ power_enable: [{ gpio: 15, level: 1 }, { gpio: 1, level: 1 }], touch: [{ sda: 6, scl: 7, rst: -1, int: -1 }] }));
  assert.equal(step.kind, "found", step.why);
  assert.deepEqual(step.pair, { sda: 6, scl: 7 });
  assert.equal(tries, 2);
});

test("a supply that no pin switches ends the search, and a pin of a bus that answered is never driven", () => {
  const dead = search(ctx(), -1);
  assert.equal(dead.step.kind, "exhausted", dead.step.why);
  const live = { t: "i2cscan", sda: 1, scl: 4, outcome: "ok", confirmed: {}, acked_only: ["0x50"] };
  assert.equal(railStep(ctx({ lines: [...LINES, live] })).kind, "done");
});
