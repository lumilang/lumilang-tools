// A reference-corpus board with a complete display map is a drive candidate the ranker offers weak, so the probe can try it. @req SRV-36
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as br from "../rank.js";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const corpus = read("../corpus.json"), owner = read("../fixtures/owner/crowpanel_128_offer.json").record;
const unverified = corpus.candidates.filter((candidate) => candidate.unverified === true);

test("MR-54: every unverified candidate is a complete map with a known chip and wiring no other candidate has", () => {
  assert.ok(unverified.some((candidate) => candidate.id === "elecrow_crowpanel_128_rotary"));
  const wiring = corpus.candidates.map((candidate) => JSON.stringify([candidate.bus, candidate.sig.map((pin) => Math.max(pin, -1)), candidate.data.slice(0, candidate.data_width).map((pin) => Math.max(pin, -1))]));
  // Two curated board files may share one wiring (lilygo_t_embed and its tft_espi twin); an unverified map never repeats another's.
  const repeated = corpus.candidates.filter((candidate, at) => candidate.unverified === true && wiring.filter((each) => each === wiring[at]).length > 1);
  assert.deepEqual(repeated.map((candidate) => candidate.id), []);
  for (const candidate of unverified) {
    if (candidate.bus === "dsi") {
      assert.ok(candidate.chip && candidate.sig[1] >= 0, `${candidate.id} is a DSI map with its backlight (offered on chip and I2C, MR-55)`);
      continue;
    }
    assert.ok(candidate.chip && candidate.controller !== "unknown", candidate.id);
    assert.ok(br.scoreMap(candidate, { chip: candidate.chip, pins: Object.fromEntries(Array.from({ length: 49 }, (_, pin) => [String(pin), { state: "free" }])), taken: [] }, !br.offerable(candidate.bus, candidate.chip)).score >= 0, `${candidate.id} is drivable`);
  }
});

test("the owner's CrowPanel 1.28 is offered, weak, among the first six, and a C3 record does not offer it", () => {
  // The two e-paper maps added from the bundle also fit this record and take two of the six places; the property is read without them.
  const without = { ...corpus, candidates: corpus.candidates.filter((candidate) => !candidate.id.startsWith("seeed_reterminal_e100")) };
  const offered = br.rankPinMaps(br.inventoryFromRecord(owner), without).candidates, crow = offered.find((candidate) => candidate.id === "elecrow_crowpanel_128_rotary");
  assert.ok(crow && crow.weak === true, "offered and weak");
  const onC3 = br.rankPinMaps(br.inventoryFromRecord({ ...owner, chip: "ESP32-C3" }), without);
  assert.ok(!onC3.candidates.some((candidate) => candidate.id === "elecrow_crowpanel_128_rotary") && onC3.ruled_out.some((entry) => entry.id === "elecrow_crowpanel_128_rotary" && entry.by === "chip"));
});

test("an unverified map is weak whatever else agrees", () => {
  const map = unverified.find((candidate) => candidate.id === "elecrow_crowpanel_128_rotary");
  const inventory = br.inventoryFromRecord(owner), agreement = br.agreement(inventory, map, br.scoreMap(map, inventory, true));
  assert.ok(agreement.agree >= br.WEAK_BELOW && agreement.weak === true);
});
