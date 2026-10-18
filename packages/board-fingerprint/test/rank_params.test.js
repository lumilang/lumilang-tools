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
  assert.equal(Object.keys(spec).length, 33);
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
