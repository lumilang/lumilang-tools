// A and F are one class where a pin reads within A_F_BAND_MV of the 2900 mV line on both sides; the cases are vectors/distance.json's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as bf from "../index.js";

const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const library = bf.loadLibrary(read("../library.json")).library;
const sevenInch = read("../vectors/inputs/seven_inch_gt911.json");
const named = (file, start) => read(`../vectors/${file}.json`).cases.find((testCase) => testCase.name.startsWith(start));
const pinsDistance = (start) => named("distance", start).out.pins;
const pinsEvidence = (start) => named("evidence", start).out.pins;

test("the band is the probe's line plus or minus a constant the 7-inch Elecrow's 2872-2918 mV pins sit inside", () => {
  assert.equal(bf.A_F_LINE_MV, 2900);
  const readings = [...sevenInch.pins.matchAll(/=[AF]10:(\d+),/g)].map((found) => Number(found[1])).filter((millivolts) => millivolts < 2920);
  assert.ok(readings.length >= 11 && readings.every((millivolts) => Math.abs(millivolts - bf.A_F_LINE_MV) <= bf.A_F_BAND_MV), readings.join());
});

test("A against F within the band on both sides is one class; beyond it, or read analog by the pull-down, it is not", () => {
  assert.equal(pinsDistance("A and F within the band"), 0);
  assert.ok(pinsDistance("A against F beyond the band") > 0.4);
  // The margin follows the model's pin-class estimates, which every added bench board moves.
  assert.ok(pinsEvidence("A and F within the band") > pinsEvidence("A against F beyond the band") + 800);
  assert.ok(pinsDistance("an A read analog") > 0);
  assert.ok(pinsEvidence("an A read analog") < pinsEvidence("A and F within the band"));
});

test("a pin's own spread widens the band, and a sample without millivolts leaves the classes alone", () => {
  assert.equal(pinsDistance("a pin's own spread widens"), 0);
  assert.ok(pinsDistance("without that spread") > 0);
  assert.equal(pinsDistance("a sample with no millivolts"), pinsDistance("A against F beyond the band"));
});

test("the 7-inch record against the library is still new: its sample carries no millivolts to fold against", () => {
  const best = bf.match(bf.parseRecord(sevenInch).record, library, { can: [] });
  assert.equal(best.decision, "new");
  assert.equal(best.candidates[0].board, "corpus:esp32_4827s043c");
  assert.ok(best.candidates[0].L < bf.MODEL.thresholds.T_MATCH, `best ${best.candidates[0].L}`);
});
