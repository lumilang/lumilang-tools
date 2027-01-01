// The ranker's parameter set: bounded, defaults equal to the constants production reads, and a change acts and is undone. @req SRV-92
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as br from "../rank.js";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const corpus = read("../corpus.json"), owner = read("../fixtures/owner/crowpanel_128_offer.json").record;
const ids = () => br.rankPinMaps(br.inventoryFromRecord(owner), corpus).candidates.map((candidate) => candidate.id);
afterEach(() => br.setRankParams(null));

test("SRV-92: the defaults are the constants production reads, and the set in force is frozen", () => {
  const spec = br.RANK_PARAM_SPEC;
  assert.equal(Object.keys(spec).length, 35);
  assert.deepEqual(br.rankParams(), br.RANK_PARAMS_DEFAULT);
  assert.ok(Object.isFrozen(br.rankParams()));
  assert.deepEqual([br.TRY_LIMIT, br.MIN_CREDITED_PINS, br.MEMORY_TOLERANCE_MB, br.WEAK_BELOW], [6, 3, 1, 2]);
  assert.equal(spec.rule_out_reserved.default, true, "the reserved-pin rule-out protects the probe");
  for (const [name, one] of Object.entries(spec)) assert.ok(one.doc && "default" in one, `${name} states its meaning and default`);
});

test("SRV-92: an unknown name, a wrong kind, a value out of range or a bad order throws and leaves the set as it was", () => {
  br.setRankParams({ try_limit: 3 });
  for (const bad of [{ nonsense: 1 }, { try_limit: 0 }, { try_limit: 13 }, { try_limit: 2.5 }, { common_pins: "yes" }, { dense_weight: Number.NaN }, { dense_rarity: 1.5 }, { tail_order: ["score"] }, { tail_order: ["score", "score", "aux", "i2c_weight", "memory_off"] }])
    assert.throws(() => br.setRankParams(bad), /unknown or out of range/, JSON.stringify(bad));
  assert.equal(br.rankParams().try_limit, 3);
});

test("SRV-92: a parameter changes the ranking and null restores the defaults, by name", () => {
  const before = ids();
  assert.equal(before.length, br.TRY_LIMIT);
  assert.equal(br.setRankParams({ try_limit: 2 }).min_credited_pins, 3, "a name not given keeps its default");
  assert.equal(ids().length, 2);
  br.setRankParams({ try_limit: 4 });
  br.setRankParams({ min_credited_pins: 0 });
  assert.equal(br.rankParams().try_limit, 6, "each call replaces the whole set");
  br.setRankParams(null);
  assert.deepEqual(ids(), before);
});

// SRV-96: the bus gate is a probe-reach rule, off it a map on a bus the probe cannot draw on is scored like any other; the P4 gate keys on the chip.
test("SRV-96: bus_gate false offers an rgb map on a C3 that the gate keeps out of reach, marked probe_draws and drivable false", () => {
  const inventory = { ...br.inventoryFromRecord(owner), chip: "ESP32-C3" };
  const maps = corpus.candidates.filter((candidate) => candidate.bus === "rgb").slice(0, 3).map((candidate) => ({ ...candidate, chip: null, flash_mb: null, psram_mb: null, i2c: [], touch: [-1, -1, -2, -2] }));
  const small = { ...corpus, boards: [], refs: [], candidates: maps };
  const gated = br.rankPinMaps(inventory, small);
  assert.equal(gated.candidates.length, 0, "gate on: nothing offered");
  assert.ok(maps.some((candidate) => candidate.id === gated.out_of_reach.id), "the best map is out of reach");
  br.setRankParams({ bus_gate: false });
  const open = br.rankPinMaps(inventory, small);
  assert.deepEqual([open.candidates[0].id, open.candidates[0].probe_draws, open.candidates[0].drivable, open.out_of_reach], [gated.out_of_reach.id, false, false, null]);
  br.setRankParams({ bus_gate: false, p4_needs_chip_i2c: true });
  assert.equal(br.rankPinMaps({ ...inventory, chip: "ESP32-S3" }, small).candidates.every((row) => row.score >= 0), true, "the P4 gate does not touch a map on another chip");
});
