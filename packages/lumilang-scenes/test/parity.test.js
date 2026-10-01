/* The shared helpers against what the Python modules (lumilang/examples/_house.py, _meter.py, _room.py, lumilang/components.py) returned
 * for the same calls, recorded in fixtures/python-parity.json by lumilang/examples/test_scenes_parity.mjs --record. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dropNotes } from "@lumilang/check/lumilangwalk";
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
