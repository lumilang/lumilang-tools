/* The shared helpers against what the Python modules (lumilang/examples/_house.py, _meter.py, _room.py, lumilang/components.py) returned
 * for the same calls, recorded in fixtures/python-parity.json by lumilang/examples/test_scenes_parity.mjs --record. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dropNotes } from "@lumilang/check/lumilangwalk";
import * as components from "../src/components.js";
import * as house from "../src/house.js";
import { fmtG, pyRound, rng } from "../src/num.js";
import { CASES } from "./parity-cases.js";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/python-parity.json", import.meta.url), "utf8"));
// key order is part of the bytes: compare text, with numbers normalised the way JSON has them
const text = (v) => JSON.stringify(JSON.parse(JSON.stringify(v)));

test("every case matches Python's output, key for key and in order, once notes are dropped", () => {
  assert.deepEqual(Object.keys(fixture.cases), CASES.map((c) => c.name));
  for (const c of CASES) assert.equal(text(dropNotes(c.js())), text(fixture.cases[c.name]), c.name);
});

test("fmtG and pyRound agree with Python on the recorded values", () => {
  const { values, halves, g3, g4, g6, round } = fixture.numbers;
  values.forEach((v, i) => {
    assert.equal(fmtG(v, 3), g3[i], `${v} .3g`);
    assert.equal(fmtG(v, 4), g4[i], `${v} .4g`);
    assert.equal(fmtG(v, 6), g6[i], `${v} g`);
  });
  halves.forEach((v, i) => assert.equal(pyRound(v), round[i], `round(${v})`));
});

test("the recorded values are the ones the rng makes (the fixture can be re-recorded)", () => {
  const r = rng(20261001);
  assert.equal(fixture.numbers.values[0], Number(((r() - 0.5) * 2000).toPrecision(12)));
});

/* The comparison has teeth: each case's call with one argument moved is a different document, so a helper that ignored that argument would be caught. */
test("a moved argument changes the output of the case it belongs to", () => {
  const moved = {
    tank_default: () => components.tank({ value: "lvl", capacity: 4 }),
    tile_hidden: () => house.tile(house.sun(), [8, 11], { cls: "h_sky", hidden: "{x <= 1}" }),
    pipe_three: () => house.pipe([[26, 82], [26, 72]], "h_s_heat", "flow_rate / 4", "{p == 1}"),
    heating_pictograms: () => [house.radiator("{r_heating == 2}"), house.cylinder("dhw", 20, 60, "{boost > 0}"), house.heatPump("action != 0", "{action != 3}", 150)],
    link_across_fwd: () => house.link("l1", [17, 29], [17, 55], "pv_power", "cool"),
  };
  for (const [name, call] of Object.entries(moved)) assert.notEqual(text(dropNotes(call())), text(fixture.cases[name]), name);
});
