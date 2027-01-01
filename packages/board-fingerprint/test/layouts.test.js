// Boards as layouts, the map-less lamp search and the confidence rule (DEC-165), on the owner's CrowPanel 1.28 (ESP32-S3, 16 MB flash, in no corpus file). @req SRV-38 @req HW-76 @req SRV-68
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as br from "../rank.js";
import * as bl from "../rail.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const corpus = read("../corpus.json"), library = read("../library.json"), { record } = read("../vectors/inputs/crowpanel_128.json");
const attributes = Object.fromEntries(library.catalogue.filter((entry) => entry.attrs).map((entry) => [entry.id.split(":").pop(), entry.attrs]));
const inventory = br.inventoryFromRecord(record);
const ids = (result) => result.layouts.map((layout) => layout.id);
const fixedModules = { ...corpus, boards: corpus.boards.map((board) => ({ ...board, module: { fixed: true, source: "datasheet" } })) };

test("layouts: the CrowPanel is offered layouts, with no board named, though the ranker's board list ruled the 8 MB board file out", () => {
  const ranked = br.rankPinMaps(inventory, fixedModules);
  assert.ok(ranked.ruled_out.some((entry) => entry.id === "m5dial" && entry.by === "flash"));
  const { layouts } = br.rankLayouts(inventory, corpus, { answers: { shape: "round", tech: "colour", diagonal: "1.28" }, attributes });
  assert.ok(layouts.length > 0 && layouts.length <= br.LAYOUT_LIMIT);
  assert.ok(layouts.every((layout) => layout.board === null && layout.source === "layout"));
  for (const round of ["m5dial", "tft_espi_setup302_waveshare_esp32s3_gc9a01", "elecrow_crowpanel_128_rotary"]) {
    assert.ok(ids({ layouts }).slice(0, 6).includes(round), round);
  }
  // The XIAO round display lights its screen with GPIO 43, which this record reads reserved: a layout is tried on the board, so it is left out.
  assert.ok(record.pins.includes("43=R") && !ids({ layouts }).includes("xiao_esp32s3_round_display"));
});

test("layouts: another chip's map, a bus the chip cannot drive and a reserved pin make a map ineligible; a flash size does not", () => {
  const map = (name, change) => ({ id: name, aliases: "", controller: "X", bus: "spi", w: 240, h: 240, sig: [9, 11, -1, 12, 10, -1, 14, -1], data: Array(16).fill(-1), data_width: 0, ...change });
  const rgbData = [0, 4, 8, 12, 14, 15, 16, 17, 18, 21, 40, 46, 47, 38, 39, 41];
  const candidates = [map("fits"), map("other_chip", { chip: "ESP32-C3" }), map("other_flash", { chip: "ESP32-S3", flash_mb: 4 }), map("reserved", { sig: [19, 11, -1, 12, 10, -1, 14, -1] }),
    map("rgb", { bus: "rgb", sig: [1, 2, 3, 4], data: rgbData, data_width: 16 })];
  const offered = (chip) => ids(br.rankLayouts({ ...inventory, chip }, { ...corpus, candidates })).sort();
  assert.deepEqual(offered("ESP32-S3"), ["fits", "other_flash", "rgb"]);
  assert.deepEqual(offered("ESP32-C3"), ["fits", "other_chip"]);
});

test("lamp: with no map each group of at most 8 is held alone, white=0 and blinking, strap pins included; the console, flash, PSRAM and native USB pins are not", () => {
  const pins = Object.fromEntries(Object.entries(inventory.pins).map(([gpio, pin]) => [gpio, { state: pin.state, mv: pin.mv, mv_up: pin.mv_up }]));
  const ctx = { chip: "ESP32-S3", con: record.con, pins, display: [] };
  const first = bl.lampStep(ctx, corpus), { search } = first;
  assert.equal(search.kind, "group_search");
  assert.match(search.test.command, /^lamp pins=[\d:,]+ white=0 hold=20000 blink=1000$/);
  assert.deepEqual(search.test.commands, [search.test.command]);
  assert.ok(first.groups.length > 1 && first.groups.every((group) => group.length <= bl.GROUP_MAX));
  const searched = first.groups.flat();
  assert.ok(searched.includes(0) && searched.includes(46), "straps (DEC-161)");
  for (const refused of [19, 20, 26, 32, 33, 37, 43, 44]) assert.ok(!searched.includes(refused), `GPIO ${refused}`);
  const record1 = { t: "lamp", asked: search.test.pins.map((gpio) => `${gpio}:1`).join(","), map: "", white: false, answer: "dark" };
  assert.deepEqual(bl.lampStep({ ...ctx, lines: [record1] }, corpus).search.test.pins, first.groups[1]);
});

test("confidence: high only for a perfect match", () => {
  const strong = { aspects: { i2c: "agree" }, margin: "decisive", leader: true };
  assert.equal(br.confidence(strong).level, "medium");
  assert.equal(br.confidence({ ...strong, perfect: true }).level, "high");
  assert.deepEqual(br.confidence({ perfect: true }).basis, ["perfect_match"]);
  const ranked = br.rankPinMaps(inventory, corpus, { explain: true });
  assert.equal(br.rankConfidence(ranked, { perfect: true }).session.level, "high");
});

test("confidence: medium needs the leader, a decisive margin, an identity aspect agreeing and no contradiction; chip, flash and PSRAM never count", () => {
  const strong = { aspects: { i2c: "agree" }, margin: "decisive", leader: true };
  const level = (change) => br.confidence({ ...strong, ...change });
  assert.deepEqual([level({ margin: "minor" }).level, level({ margin: "tie" }).level, level({ margin: null }).level, level({ leader: false }).level], ["low", "low", "low", "low"]);
  assert.equal(level({ margin: "tie" }).tie, true);
  assert.equal(level({ aspects: { i2c: "agree", flash: "contradict" } }).level, "low");
  assert.equal(level({ aspects: { pins: "agree", strap: "agree" } }).level, "low", "no identity aspect");
  assert.deepEqual(level({ aspects: { chip: "agree", flash: "agree", psram: "agree" } }).basis, []);
  assert.deepEqual(level({ aspects: { pins: "agree", i2c: "agree", strap: "unknown" } }).basis, ["i2c", "pins"]);
  assert.deepEqual(br.confidence().level, "low");
});

test("confidence: the owner's units read low unless their true board leads on a confirmed touch part, and a ranking without explain is low", () => {
  const cases = read("../vectors/confidence.json").cases, ranks = read("../vectors/rank.json").cases;
  const named = (prefix) => {
    const found = cases.filter((vector) => vector.name.startsWith(prefix));
    assert.equal(found.length, 1, prefix);
    return { session: found[0].out.session, leader: ranks.find((ranked) => ranked.name === found[0].in.rank).out.candidates[0]?.id };
  };
  for (const prefix of ["the owner's 16 MB", "the owner's WZ2432R024"]) assert.deepEqual([named(prefix).session.level, named(prefix).session.pct], ["low", null], prefix);
  // Twin maps now carry the same GT911 from the bundle, so the touch part no longer tells these units from their twin: dis08070h still leads, but low.
  for (const prefix of ["the 7-inch Elecrow", "the owner's CrowPanel 7.0 HMI"]) {
    assert.deepEqual([named(prefix).session.level, named(prefix).leader, named(prefix).session.pct], ["low", "dis08070h", null], prefix);
  }
  assert.ok(cases.filter((vector) => !vector.in.perfect).every((vector) => vector.out.candidates.every((candidate) => candidate.level !== "high")));
  assert.equal(br.rankConfidence(br.rankPinMaps(inventory, corpus)).session.level, "low");
});
