// The offer order on an S3 whose own board is in no corpus file: a board file is led by the pins it measures that only it shares, not by pins every S3 loads. @req SRV-77 @req SRV-78
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as br from "../rank.js";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const corpus = read("../corpus.json"), owner = read("../fixtures/owner/crowpanel_128_offer.json").record;
const boardFiles = new Set(corpus.boards.map((board) => board.id));
const inventoryOf = (record) => br.inventoryFromRecord(record);
const leader = (record) => br.rankPinMaps(inventoryOf(record), corpus).candidates[0];

test("golden: the owner's CrowPanel 1.28 is not offered a board file first for pins it shares with every S3", () => {
  const ranked = br.rankPinMaps(inventoryOf(owner), corpus);
  assert.notEqual(ranked.candidates[0].id, "trmnl-og-75");
  assert.ok(!boardFiles.has(ranked.candidates[0].id) || ranked.candidates[0].aspects.pins === "agree", "a board file leads only on agreeing pins");
  const trmnl = ranked.candidates.find((candidate) => candidate.id === "trmnl-og-75");
  assert.ok(!trmnl || trmnl.score === 0, "the pins 38 and 44 and its three low lines credit nothing");
});

test("MR-52: a loaded pin that every S3 loads credits no map, and fewer than MIN_CREDITED_PINS other loaded pins credit nothing", () => {
  const inventory = (loaded) => ({ chip: "ESP32-S3", pins: Object.fromEntries(Array.from({ length: 49 }, (_, pin) => [String(pin), { state: loaded.includes(pin) ? "held_low" : "free" }])), taken: [] });
  const slots = [0, 1, 4, 3, 5, 6, 7, 2]; // sck, mosi and dc must be set for a map to be drivable
  const map = (pins) => ({ id: "m", controller: "ST7789", bus: "spi", w: 240, h: 240, sig: Array.from({ length: 8 }, (_, at) => pins[slots.indexOf(at)] ?? -1), data: [], data_width: 0 });
  const credit = (loaded, sig) => br.scoreMap(map(sig), inventory(loaded), true).score;
  assert.equal(credit([38, 44, 45, 48], [38, 44, 45, 48, 19, 20]), 0, "USB and the 38-48 cluster");
  assert.equal(credit([5, 6, 38, 44], [5, 6, 38, 44]), 0, `${br.MIN_CREDITED_PINS - 1} credited pins are too few`);
  assert.equal(credit([5, 6, 7, 38], [5, 6, 7, 38]), 6, "three credited pins score 2 each, the cluster pin none");
  assert.equal(br.agreement(inventory([5, 6, 7]), map([5, 6, 7]), br.scoreMap(map([5, 6, 7]), inventory([5, 6, 7]), true)).aspects.pins, "agree");
  assert.equal(br.agreement(inventory([5, 6]), map([5, 6, 7]), br.scoreMap(map([5, 6, 7]), inventory([5, 6]), true)).aspects.pins, "unknown");
});

test("MR-53: a board file goes before the corpus maps only when every claimed pin is loaded and credited, not because it claims few pins", () => {
  const file = (id, sig) => ({ id, aliases: "", controller: "ST7789", bus: "spi", w: 240, h: 240, sig, data: [], data_width: 0, touch: [-1, -1, -1, -1] });
  const loaded = [1, 2, 5, 6, 7, 8, 9, 10, 38, 39, 40, 41, 42, 43].map((pin) => [String(pin), { state: "held_low" }]);
  const inventory = { chip: "ESP32-S3", pins: Object.fromEntries([...Array.from({ length: 49 }, (_, pin) => [String(pin), { state: "free" }]), ...loaded]), taken: [] };
  const small = file("small_partial", [1, 2, 5, 40, 3, -1, 4, -1]), whole = file("whole", [6, 7, 8, 9, 10, -1, 1, -1]), strong = file("strong_map", [1, 2, 5, 6, 7, 8, 9, 10]);
  const common = file("common_only", [38, 39, -1, 40, 41, 42, 43, -1]); // every claimed pin reads loaded, none of them can credit
  const ranked = br.rankPinMaps(inventory, { boards: [small, whole, common], candidates: [small, whole, strong, common], refs: [] }), ids = ranked.candidates.map((candidate) => candidate.id);
  assert.deepEqual(ranked.candidates.filter((candidate) => candidate.source === "pin inventory").map((candidate) => candidate.id), ["whole"]);
  assert.ok(ids.indexOf("strong_map") < ids.indexOf("small_partial"), "the partial file with few pins does not go before the higher score");
});

test("the pins every S3 loads lead no unrelated S3 record to TRMNL 7.5 or the Nordic e-paper file", () => {
  const records = [read("../vectors/inputs/crowpanel_128.json").record, read("../vectors/inputs/owner_dis08070h.json").record, read("../vectors/inputs/owner_dlc35010r.json").record,
    ...readdirSync(new URL("../library/samples/", import.meta.url)).filter((name) => /^esp32-4848s040c|^corpus_esp32_4827s043c/.test(name)).map((name) => read(`../library/samples/${name}`).fp)];
  const leaders = records.filter((record) => record.chip === "ESP32-S3").map((record) => leader(record)?.id);
  assert.ok(leaders.length >= 6);
  assert.deepEqual(leaders.filter((id) => ["trmnl-og-75", "nm-epd-420"].includes(id)), []);
});

test("shuffling the owner's 31 pin readings, a board file leads rarely: the null model of the offer", () => {
  const entries = owner.pins.split(" ").map((word) => word.split(/=(.*)/s).slice(0, 2)), measured = entries.filter(([, state]) => !state.startsWith("R"));
  const states = measured.map(([, state]) => state);
  let seed = 12345;
  const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  let led = 0, trmnl = 0;
  const draws = 300;
  for (let _ = 0; _ < draws; _++) {
    const shuffled = states.slice();
    for (let at = shuffled.length - 1; at > 0; at--) { const other = Math.floor(random() * (at + 1)); [shuffled[at], shuffled[other]] = [shuffled[other], shuffled[at]]; }
    const reading = new Map(measured.map(([pin], at) => [pin, shuffled[at]]));
    const first = leader({ ...owner, pins: entries.map(([pin, state]) => `${pin}=${reading.get(pin) ?? state}`).join(" ") });
    if (first && boardFiles.has(first.id)) led++;
    if (first?.id === "trmnl-og-75") trmnl++;
  }
  assert.equal(trmnl, 0, "TRMNL 7.5 never leads a shuffled reading");
  assert.ok(led / draws < 0.05, `a board file led ${led} of ${draws} shuffled readings`);
});
