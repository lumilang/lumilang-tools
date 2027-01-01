// The server's ranking: on the owner's run's record it is by score, a board file goes first only on pins that agree (MR-52, MR-53), and a map the probe refused for a data line held low is not ruled out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as br from "../rank.js";
import FIRMWARE_DRIVES from "../firmware-drives.json" with { type: "json" };
import { classifyAnswer } from "../device.js";
import { ledger } from "../choose.js";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const corpus = read("../corpus.json"), run = read("../vectors/inputs/rank_run.json");
const boardFiles = new Set(corpus.boards.map((b) => b.id));
// Every board file a silicon-fixed module with a datasheet: the only way a flash or PSRAM size rules a board out.
const fixedModules = { ...corpus, boards: corpus.boards.map((b) => ({ ...b, module: { fixed: true, source: "datasheet" } })) };

test("from the fingerprint record, the boards whose fixed hardware contradicts the record are out, and no board file is ahead of a higher score on a few pins", () => {
  const inventory = br.inventoryFromRecord(run.record), ranked = br.rankPinMaps(inventory, fixedModules);
  const ruledOut = ranked.ruled_out.filter((r) => r.source === "board file").map((r) => r.id);
  assert.deepEqual(ruledOut.filter((id) => boardFiles.has(id)).sort(), ["esp32-2424s012", "m5dial"]);
  assert.ok(ruledOut.includes("esp32_s2_kaluga_1"), "a candidate declaring another chip");
  const scores = ranked.candidates.map((c) => c.score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a), "no board file goes ahead of a higher score on a few pins, as the probe's 8-pin promotion did");
  assert.deepEqual(ranked.candidates.filter((c) => c.source === "pin inventory"), []);
});

// The owner's ESP32-S3 (rev 2, 16 MB flash, 8 MB octal PSRAM): 38 39 41 42 45 48 held high, 1 2 5-7 9-11 13 held low.
const ownerRecord = (memory = {}) => {
  const word = (g) => ([19, 20].includes(g) ? "R--" : [38, 39, 41, 42, 45, 48].includes(g) ? "H11" : [1, 2, 5, 6, 7, 9, 10, 11, 13].includes(g) ? "L00" : "F10");
  const pins = Array.from({ length: 49 }, (_, g) => `${g}=${word(g)}`).join(" ");
  return { v: 4, chip: "ESP32-S3", rev: 2, flash: { mb: 16 }, psram: { mb: 8, mode: "oct", src: "efuse" }, pins, ...memory };
};
const offered = (record, boards = corpus.boards) => br.rankPinMaps(br.inventoryFromRecord(record), { ...corpus, boards }).candidates.map((c) => c.id);
const noMemory = ({ flash_mb, psram_mb, chip, ...file }) => file;

test("agreement/1: a fixed-module board file declaring 8 MB flash and no PSRAM is not offered for 16 MB flash and 8 MB PSRAM, and says why", () => {
  const ranked = br.rankPinMaps(br.inventoryFromRecord(ownerRecord()), fixedModules);
  assert.ok(!ranked.candidates.some((c) => c.id === "m5dial"));
  const { aspects, ...reason } = ranked.ruled_out.find((r) => r.id === "m5dial");
  assert.deepEqual(reason, { id: "m5dial", by: "flash", board_mb: 8, record_mb: 16, why: "the board file declares 8 MB flash in a fixed module (datasheet), the record reads 16 MB", source: "board file" });
  assert.deepEqual([aspects.flash, aspects.psram, aspects.chip, aspects.strap], ["contradict", "contradict", "agree", "unknown"]);
  assert.ok(!ranked.candidates.some((c) => c.id === "m5dial") && ranked.candidates.some((c) => c.id === "nm-epd-420"), "16 MB flash, 8 MB PSRAM, S3: the file that matches stays");
});

test("agreement/1: without a fixed module a size disagreement demotes and rules nothing out; the board stays, its aspects say contradict", () => {
  const ranked = br.rankPinMaps(br.inventoryFromRecord(ownerRecord()), corpus);
  const { aspects } = br.agreement(br.inventoryFromRecord(ownerRecord()), corpus.boards.find((b) => b.id === "m5dial"));
  assert.deepEqual([aspects.flash, aspects.psram, aspects.chip], ["contradict", "contradict", "agree"]);
  assert.ok(!ranked.ruled_out.some((r) => r.id === "m5dial"));
});

test("agreement/1: a module marked fixed rules out only with a datasheet or shop source", () => {
  const out = (module) => br.rankPinMaps(br.inventoryFromRecord(ownerRecord()), { ...corpus, boards: corpus.boards.map((b) => (b.id === "m5dial" ? { ...b, module } : b)) }).ruled_out.some((r) => r.id === "m5dial");
  assert.deepEqual([{ fixed: true, source: "datasheet" }, { fixed: true, source: "shop" }].map(out), [true, true]);
  assert.deepEqual([{ fixed: true }, { fixed: true, source: "scan" }, { fixed: false, source: "datasheet" }, undefined].map(out), [false, false, false, false]);
});

test("agreement/1: PSRAM against none is a contradiction, rounding of a size is not, an unstated side is not compared", () => {
  const why = (record) => br.rankPinMaps(br.inventoryFromRecord(record), fixedModules).ruled_out.filter((r) => r.source === "board file" && boardFiles.has(r.id)).map((r) => `${r.id}:${r.by}`);
  assert.deepEqual(why(ownerRecord({ flash: { mb: 8 } })).sort(), ["dlc35010r:flash", "esp32-2424s012:chip", "m5dial:psram", "nm-epd-420:flash", "trmnl-og-75:flash"]);
  assert.deepEqual(why(ownerRecord({ flash: { mb: 15.5 } })).filter((x) => x.startsWith("nm-")), [], "within the 1 MB tolerance");
  assert.deepEqual(why(ownerRecord({ psram: { mb: null, mode: null, src: "mr" }, flash: undefined })).sort(), ["esp32-2424s012:chip"], "nothing stated but the chip: only the C3 board's chip is compared");
});

test("a record matching a board file's flash and PSRAM still ranks it, before boards the record cannot confirm", () => {
  const record = loadedPins(ownerRecord({ flash: { mb: 8 }, psram: { mb: null, mode: "none", src: "none" } }), [4, 8]);
  const ids = offered(record);
  assert.equal(ids[0], "m5dial");
  assert.ok(offered(record, fixedModules.boards).every((id) => id !== "nm-epd-420" && id !== "trmnl-og-75"));
});

test("a board file without chip, flash or PSRAM is not penalised", () => {
  const bare = corpus.boards.map(noMemory);
  assert.ok(offered(ownerRecord(), bare).includes("m5dial"));
});

test("the shortlist order does not depend on the order of the corpus: evidence, score, reference, then id", () => {
  const products = { ...corpus, candidates: corpus.candidates.filter((c) => c.id !== "tft_espi_setup70h_esp32_s3_gc9a01") };   // a wiring example: newer board data leaves it out
  const reversed = { ...products, boards: [...products.boards].reverse(), candidates: [...products.candidates].reverse() };
  const inventory = br.inventoryFromRecord(ownerRecord());
  const ids = (c) => br.rankPinMaps(inventory, c).candidates.map((x) => x.id);
  assert.deepEqual(ids(reversed), ids(products));
  const bareNm = { ...products, boards: products.boards.map((b) => (b.id === "nm-epd-420" ? noMemory(b) : b)) };
  assert.deepEqual(ids(bareNm), ids(products), "a file that states no flash or PSRAM is not ranked below one that does");
  assert.deepEqual(ids(products), ["elecrow_crowpanel_201_watch", "lilygo_t_qt_pro", "nm-epd-420", "esp32_1732s019", "esp32_2424012", "lilygo_t_display_s3"]);
});

test("a size that differs costs a weak board one pin: one pin ahead it falls behind, two ahead it stays first; a board that is not weak pays nothing", () => {
  const map = (id, pins, flash_mb, more) => ({ id, aliases: "", controller: "ST7789", bus: "spi", w: 240, h: 320, sig: [...pins, ...Array(8 - pins.length).fill(-1)], data: [], data_width: 0, chip: "ESP32-S3", flash_mb, ...more });
  const inventory = { chip: "ESP32-S3", flash_mb: 16, pins: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((gpio) => [String(gpio), { state: "held_low" }])), taken: [], touch_bus: null, i2c: [] };
  const order = (pins, more) => br.rankPinMaps(inventory, { boards: [], refs: [], candidates: [map("wrong_size", pins, 4, more), map("fits", [7, 8, 9, 10, 11], 16)] }).candidates.map((each) => each.id);
  assert.deepEqual(order([1, 2, 3, 4, 5, 6], { unverified: true }), ["fits", "wrong_size"]);
  assert.deepEqual(order([1, 2, 3, 4, 5, 6, 12], { unverified: true }), ["wrong_size", "fits"]);
  assert.deepEqual(order([1, 2, 3, 4, 5, 6]), ["wrong_size", "fits"]);
});

test("a wrong size never makes a board pay by making it weak: a file without a chip, agreeing on pins only, keeps its place", () => {
  const record = { ...read("../vectors/inputs/owner_dis08070h.json").record, i2c: undefined }, id = "zx3d95ce01s_ar", list = (maps, flash_mb) => maps.map((each) => (each.id === id ? { ...each, flash_mb } : each));
  for (const flash_mb of [4, 8, 16]) {
    const ranked = br.rankPinMaps(br.inventoryFromRecord(record), { ...corpus, boards: list(corpus.boards, flash_mb), candidates: list(corpus.candidates, flash_mb) }).candidates;
    assert.ok(ranked.some((each) => each.id === id), `listed with ${flash_mb} MB`);
  }
});

test("a wrongly listed flash size never pushes the right board of a recording out of the six", () => {
  const sample = (name) => read(`../library/samples/${name}.json`).fp, input = (name) => read(`../vectors/inputs/${name}.json`);
  const recordings = [["esp32-4848s040c", sample("esp32-4848s040c--2026-09-18a-inv")], ["esp32-4848s040c", sample("esp32-4848s040c--2026-09-20-decay")], ["dlc35010r", input("owner_dlc35010r").record],
    ["dis08070h", input("owner_dis08070h").record], ["esp32_4827s043c", sample("corpus_esp32_4827s043c--2026-09-14-inv")], ["elecrow_crowpanel_hmi_70_v1_v2", input("seven_inch_gt911")]];
  for (const [id, record] of recordings) for (const flash_mb of [4, 8, 16, 32]) {
    const list = (maps) => maps.map((each) => (each.id === id ? { ...each, flash_mb } : each));
    const offered = br.rankPinMaps(br.inventoryFromRecord(record), { ...corpus, boards: list(corpus.boards), candidates: list(corpus.candidates) }).candidates;
    assert.ok(offered.some((each) => each.id === id), `${id} listed with ${flash_mb} MB`);
  }
});

test("by decay alone the bench's repeats of one unit are the same unit and every two designs differ", () => {
  const lib = read("../library.json");
  const runs = Object.entries(lib.boards).flatMap(([b, x]) => x.samples.filter((s) => s.fp.decay).map((s) => ({ b, fp: s.fp })));
  assert.ok(runs.length >= 5);
  for (let i = 0; i < runs.length; i++) for (let j = i + 1; j < runs.length; j++) {
    const v = br.designDistance(runs[i].fp, runs[j].fp).verdict, chip = runs[i].fp.chip === runs[j].fp.chip;
    assert.equal(v, !chip ? "different_chip" : runs[i].b === runs[j].b ? "same_unit" : "different_design", `${runs[i].b} / ${runs[j].b}`);
  }
});

test("USB-Serial-JTAG in use rules the native USB pins out of the touch-bus guesses, and a CH340 puts 19/20 first", () => {
  const usj = br.i2cPairs({ chip: "ESP32-S3", con: { usj: true } }, corpus), ch340 = br.i2cPairs({ chip: "ESP32-S3", usb: { vid: 0x1a86, pid: 0x7523 } }, corpus);
  assert.ok(usj.every((p) => ![19, 20].includes(p.sda) && ![19, 20].includes(p.scl)));
  assert.deepEqual([ch340[0].sda, ch340[0].scl], [19, 20]);
});

test("by pin readings alone every repeat of a board is the same model and every two designs on one chip differ", () => {
  const lib = read("../library.json");
  const runs = Object.entries(lib.boards).flatMap(([b, x]) => x.samples.filter((s) => s.fp.pins).map((s) => ({ b, fp: s.fp })));
  for (let i = 0; i < runs.length; i++) for (let j = i + 1; j < runs.length; j++) {
    const v = br.electricalDistance(runs[i].fp, runs[j].fp).verdict, chip = runs[i].fp.chip === runs[j].fp.chip;
    // A sample read with no millivolts (the older bench scans) leaves a pair of designs unsure, never the same model.
    if (chip && runs[i].b !== runs[j].b) assert.ok(["different_design", "unsure"].includes(v), `${runs[i].b} / ${runs[j].b}: ${v}`);
    else assert.equal(v, !chip ? "different_chip" : "same_model", `${runs[i].b} / ${runs[j].b}`);
  }
});

test("on the bench a board is the same board as its own repeats with decay and never as another design", () => {
  const lib = read("../library.json");
  const runs = Object.entries(lib.boards).flatMap(([b, x]) => x.samples.filter((s) => s.fp.decay && s.fp.pins).map((s) => ({ b, fp: s.fp })));
  let same = 0;
  for (let i = 0; i < runs.length; i++) for (let j = i + 1; j < runs.length; j++) {
    const v = br.sameBoard(runs[i].fp, runs[j].fp);
    if (runs[i].b !== runs[j].b) assert.equal(v.same, false, `${runs[i].b} / ${runs[j].b}`);
    else if (v.same) { same++; assert.equal(v.unit, true, `${runs[i].b} repeats are one unit`); }
  }
  assert.ok(same >= 2, `the bench holds ${same} same-board repeat pairs`);
});

test("a line whose touch bus or backlight differs from what the probe measured does not fit; one with no touch pair costs a penalty", () => {
  const inv = { chip: "ESP32-S3", pins: { 1: { state: "held_high" }, 2: { state: "free" }, 3: { state: "analog" } }, touch_bus: { sda: 8, scl: 9 }, backlight: 3 };
  const line = { id: "x", bus: "spi", sig: "1,2,-1,-1,-1,-1,3" };
  const fit = (fields) => { const r = br.lineFit(fields, inv); return [r.fit, r.score, r.touch]; };
  assert.deepEqual(fit({ ...line, tsda: "8", tscl: "9" }), [true, 4, "agrees"]);
  assert.deepEqual(fit(line), [true, 4 - br.LINE_TOUCH_PENALTY, "none_on_line"]);
  assert.equal(br.lineFit({ ...line, tsda: "10", tscl: "11" }, inv).why, "touch_bus");
  assert.equal(br.lineFit(line, { ...inv, backlight: 2 }).why, "backlight");
  assert.equal(br.lineFit({ ...line, sig: "1,2,5" }, inv).why, "reserved");
});

test("a v3 record's measured pins reach the inventory: the ESP32 classic run of 2026-10-14 keeps all 34", () => {
  const pins = "0=F10:3139,128,1468~1 1=R-- 2=F10:3139,128,1464~0 3=R-- 4=F10:3139,128,1466~1 5=H11 6=R-- 7=R-- 8=R-- 9=R-- 10=R-- 11=R-- " +
    "12=H11:3139,3139,3139~0 13=H11:3139,3139,3139~0 14=H11:3139,3139,3139~0 15=F10:3139,128,1441~0 16=F10 17=F10 18=F10 19=H11 21=H11 " +
    "22=H11 23=H11 25=H11:3139,3139,3139~0 26=F10:3127,221,1440~228 27=L00:751,128,473~0 32=H11:3155,3155,3155~0 33=F10:3155,142,1451~0 " +
    "34=R-- 35=R-- 36=R-- 37=R-- 38=R-- 39=R--";
  const inventory = br.inventoryFromRecord({ v: 3, chip: "ESP32", pins });
  assert.equal(Object.keys(inventory.pins).length, 34);
  assert.deepEqual(inventory.pins["0"], { state: "free", mv: 128, mv_up: 3139, mv_both: 1468, spread: 1, decay: null });
  assert.deepEqual(inventory.pins["27"], { state: "held_low", mv: 128, mv_up: 751, mv_both: 473, spread: 0, decay: null });
  const unread = { mv_both: -1, spread: -1, decay: null };
  assert.deepEqual(br.inventoryFromRecord({ v: 2, chip: "ESP32", pins: "12=H11:31,30 5=H11" }).pins,
    { 12: { state: "held_high", mv: 3000, mv_up: 3100, ...unread }, 5: { state: "held_high", mv: -1, mv_up: -1, ...unread } }, "v2 as before");
});

// DEV session f1edd43a: a 7-inch panel, ESP32-S3 rev 2, 4 MB flash, 8 MB PSRAM, a GT911 answered on 19/20.
const sevenInch = () => ownerRecord({ flash: { mb: 4 }, i2c: [{ sda: 19, scl: 20, a: ["5d"] }], pins: ownerRecord().pins.replace("19=R-- 20=R--", "19=F10 20=F10") });
const loadedPins = (record, loaded) => ({ ...record, pins: record.pins.split(" ").map((w) => (loaded.includes(+w.split("=")[0]) ? `${w.split("=")[0]}=L00` : w)).join(" ") });
const own = (id, file) => ({ ...corpus.boards.find((b) => b.id === file), id });

test("a touch part that answered on another pair than the one a board file states rules the file out; a file stating no touch pair is never ruled out by it", () => {
  const ranked = br.rankPinMaps(br.inventoryFromRecord(sevenInch()), fixedModules);
  const reason = (id, result = ranked) => result.ruled_out.find((r) => r.id === id && r.source === "board file");
  assert.deepEqual([reason("nm-epd-420").by, reason("m5dial").by], ["flash", "flash"], "the first contradiction is named");
  assert.ok(ranked.candidates.every((c) => !["nm-epd-420", "m5dial"].includes(c.id)));
  const sameFlash = br.rankPinMaps(br.inventoryFromRecord({ ...sevenInch(), flash: { mb: 16 } }), corpus);
  assert.deepEqual([reason("m5dial", sameFlash).by, reason("m5dial", sameFlash).board_pair, reason("m5dial", sameFlash).record_pair], ["i2c", [11, 12], [19, 20]]);
  assert.equal(reason("nm-epd-420", sameFlash), undefined, "nm-epd-420 states no touch pair: unknown");
  assert.equal(br.agreement(br.inventoryFromRecord({ ...sevenInch(), flash: { mb: 16 } }), corpus.boards.find((b) => b.id === "nm-epd-420")).aspects.i2c, "unknown");
});

test("a board file declaring that touch pair ranks first; another flash rules it out only in a fixed module", () => {
  const board = { ...own("elecrow-7in", "nm-epd-420"), touch: [19, 20, -2, -2], flash_mb: 4, psram_mb: 8 };
  const candidate = { ...corpus.candidates.find((c) => c.id === "nm-epd-420"), id: "elecrow-7in" };
  const withBoard = (file) => ({ ...corpus, boards: [...corpus.boards, file], candidates: [...corpus.candidates, candidate] });
  const inventory = br.inventoryFromRecord(sevenInch());
  const first = br.rankPinMaps(inventory, withBoard(board));
  assert.deepEqual([first.candidates[0].id, first.candidates[0].source], ["elecrow-7in", "board file"]);
  const wrongFlash = br.rankPinMaps(inventory, withBoard({ ...board, flash_mb: 16 }));
  assert.equal(wrongFlash.candidates[0].id, "elecrow-7in", "a size disagreement alone keeps the file the touch bus names");
  assert.equal(wrongFlash.candidates[0].aspects.flash, "contradict");
  const fixed = br.rankPinMaps(inventory, withBoard({ ...board, flash_mb: 16, module: { fixed: true, source: "datasheet" } }));
  assert.ok(!fixed.candidates.some((c) => c.id === "elecrow-7in"));
});

test("a record carrying an existing board file's own pins, touch part and memory ranks that board first, five aspects agreeing and its button held high", () => {
  const record = loadedPins({ ...ownerRecord({ flash: { mb: 8 }, psram: { mb: null, mode: "none", src: "none" } }), i2c: [{ sda: 11, scl: 12, a: ["38"] }] }, [4, 5, 6, 7, 8, 9, 11, 12, 14]);
  const [first] = br.rankPinMaps(br.inventoryFromRecord(record), corpus).candidates;
  assert.deepEqual([first.id, first.source, first.agree, first.weak], ["m5dial", "pin inventory", 5, false]);
  assert.deepEqual(first.aspects, { chip: "agree", flash: "agree", psram: "agree", touch_pins: "unknown", i2c: "agree", pins: "agree", strap: "unknown", aux: "agree" });
});

test("agreement/1: a board file's touch pair scanned clean after power (and reset, where the file has one) is a contradiction; scanned without power, or never, it is unknown", () => {
  const scan = (tried, outcome = "ok") => [{ sda: 11, scl: 12, outcome, a: [], id: {}, source: "i2cscan", tried }];
  const verdict = (i2c) => br.agreement({ ...br.inventoryFromRecord(ownerRecord()), i2c }, corpus.boards.find((b) => b.id === "m5dial")).aspects.i2c;
  assert.deepEqual([verdict(scan(["power"])), verdict(scan([])), verdict(scan(["power"], "stuck")), verdict([])], ["contradict", "unknown", "unknown", "unknown"]);
});

// The NM-EPD-420 session of 2026-10-15: I2C 39/38 answered 0x18 (the ES8311 codec, id 83) and acknowledged 0x38 (the AHT20); the board file declares both there.
// Two unverified e-paper maps score above the board file on this S3 record and fill the shortlist's last places; a test that reads the board file's candidate leaves them out.
const CROWDING = ["seeed_reterminal_e1001", "seeed_reterminal_e1004"];
const epdRanked = (confirmed, acknowledged, pair = [39, 38], exclude = []) =>
  br.rankPinMaps(br.inventoryFromRecord(ownerRecord(), {}, [{ t: "i2cscan", sda: pair[0], scl: pair[1], outcome: "ok", confirmed, acked_only: acknowledged }]), corpus, { exclude });
const epdRuledOut = (ranked) => ranked.ruled_out.find((r) => r.id === "nm-epd-420" && r.source === "board file");

test("agreement/1: a codec and an unresolved 0x38 on the pair the file declares them on do not rule the board out; they agree", () => {
  const ranked = epdRanked({ "0x18": "83" }, ["0x38"]);
  assert.equal(epdRuledOut(ranked), undefined);
  assert.equal(ranked.candidates.find((candidate) => candidate.id === "nm-epd-420").aspects.i2c, "agree");
  assert.equal(ranked.candidates[0].id, "nm-epd-420", "its agreeing aspects come first");
});

test("agreement/1: peripherals and an unresolved 0x38 on a pair the file does not declare are unknown, never a contradiction", () => {
  assert.equal(epdRuledOut(epdRanked({ "0x18": "83" }, ["0x38"], [8, 9])), undefined);
  const lone = epdRanked({}, ["0x38"], [8, 9], CROWDING);
  assert.equal(epdRuledOut(lone), undefined);
  assert.equal(lone.candidates.find((candidate) => candidate.id === "nm-epd-420").aspects.i2c, "unknown");
});

test("agreement/1: 0x38 reading the FocalTech id is a touch part, which rules out a file declaring an AHT20 there by the identity read", () => {
  const reason = epdRuledOut(epdRanked({ "0x38": "11" }, []));
  assert.deepEqual([reason.by, reason.board_pair, reason.record_pair, reason.address], ["i2c", null, [39, 38], "38"]);
  assert.match(reason.why, /declares a peripheral part at 38 on 39\/38, the identity read there names a touch part/);
});

test("classifyAnswer: an address alone, an address with the identity the probe read, an address two parts share, and one no part uses", () => {
  assert.deepEqual([["5d"], ["14", "911"], ["38", "11"], ["38"], ["38", "CH422G"], ["18", "83"], ["20", "PCA9554 defaults"], ["15", "b5"], ["77"]]
    .map(([address, identity]) => classifyAnswer(address, identity)),
  ["touch", "touch", "touch", "ambiguous", "peripheral", "peripheral", "peripheral", "touch", "unknown"]);
});

test("every signature row the probe reads cites a source: a URL, a document and where in it", () => {
  const signatures = read("../i2c_parts.json").parts.filter((row) => row.id?.kind);
  assert.ok(signatures.length >= 4);
  for (const row of signatures) {
    assert.match(row.source?.url ?? "", /^https:\/\//, row.part);
    assert.ok(row.source.document && row.source.locator, row.part);
    assert.ok(["ptr8", "ptr16", "bare"].includes(row.id.kind) && row.id.offset < row.id.length && row.id.reads.length, row.part);
  }
});

const elecrow = read("../vectors/inputs/seven_inch_gt911.json");
const idsOf = (list) => list.map((entry) => entry.id);

test("a touch part confirmed on the pair a reference gives a candidate goes before a higher pin score, and only then", () => {
  const confirmed = ["confirmed", "loaded"], unconfirmed = ["loaded", "confirmed"];
  const expected = [confirmed, confirmed, unconfirmed, unconfirmed, unconfirmed, confirmed, confirmed, unconfirmed, unconfirmed];
  const cases = read("../vectors/rank_small.json").cases.slice(0, expected.length);
  cases.forEach((testCase, index) => assert.deepEqual(idsOf(testCase.out.candidates), expected[index], testCase.name));
});

test("an I2C pair with a device on it selects the maps that state it; a map silent on I2C is never ruled out by it", () => {
  const cases = Object.fromEntries(read("../vectors/rank_small.json").cases.map((testCase) => [testCase.name, testCase.out]));
  const named = (prefix) => Object.entries(cases).find(([name]) => name.startsWith(prefix))[1];
  const ruled = (out) => out.ruled_out.filter((entry) => entry.source === "board file").map((entry) => [entry.id, entry.by, entry.board_pair]);
  const read911 = named("a GT911 read by its id"), unread = named("the same GT911 answered without"), focal = named("a FocalTech part read");
  assert.deepEqual(idsOf(read911.candidates), ["stated", "pair_only", "silent", "file_silent"], "the stated part leads; the pair alone goes before both silent maps, which keep their score order");
  assert.deepEqual(ruled(read911), [["other_pair", "i2c", [8, 9]]], "only the map stating another touch pair is ruled out");
  assert.deepEqual(idsOf(unread.candidates), idsOf(read911.candidates));
  assert.deepEqual(idsOf(focal.candidates).slice(0, 2).sort(), ["pair_only", "stated"], "another touch part on the stated pair: the pair still agrees");
  assert.deepEqual(read911.candidates.find((entry) => entry.id === "silent").aspects.i2c, "unknown");
  const devices = named("an expander at 0x18");
  assert.deepEqual(idsOf(devices.candidates), ["expanders", "silent", "expanders_elsewhere"]);
  assert.deepEqual([devices.candidates[0].aspects.i2c, devices.candidates[2].aspects.i2c, devices.ruled_out.length], ["agree", "unknown", 0]);
});

test("the 7-inch Elecrow's GT911 on 19/20 puts the Sunton boards ahead of equal-evidence boards of higher pin score, the two stating SD pins before the one that states none", () => {
  const ranked = br.rankPinMaps(br.inventoryFromRecord(elecrow), corpus).candidates;
  const family = ["esp32_4827s043c", "esp32_8048s070c", "esp32_8048s070"];
  // The 7-inch Elecrow board files themselves (dis08070h, hmi_70_v1_v2, v3, wz8048c050) lead since display-fleet 644244710 and push the third Sunton out of the six.
  const present = family.filter((id) => idsOf(ranked).includes(id));
  assert.deepEqual(idsOf(ranked).filter((id) => family.includes(id)), present);
  assert.ok(present.length >= 2);
  const rank = (id) => ranked.find((entry) => entry.id === id).rank;
  assert.ok(present.every((id) => rank(id) <= 6), "the Sunton boards the shortlist holds are in it");
  const better = ranked.find((entry) => entry.agree === 1 && entry.score > ranked.find((other) => other.id === family[0]).score);
  assert.ok(!better || better.rank > rank(present[present.length - 1]), "no board of the same agreement and a higher score goes first");
});

test("candidates carry the chip and flash their corpus entry declares; a measured 4 MB against the Sunton 16 MB demotes and never excludes", () => {
  const candidate = (id) => corpus.candidates.find((entry) => entry.id === id);
  assert.deepEqual([candidate("lilygo_t_display_s3").chip, candidate("lilygo_t_display_s3").flash_mb], ["ESP32-S3", 16]);
  for (const id of ["esp32_4827s043c", "esp32_8048s070", "esp32_8048s070c"]) assert.equal(candidate(id).flash_mb, 16, id);
  const ranked = br.rankPinMaps(br.inventoryFromRecord(elecrow), corpus);
  const ruledOut = Object.fromEntries(ranked.ruled_out.filter((entry) => entry.source === "board file").map((entry) => [entry.id, entry.by]));
  assert.notEqual(ruledOut.lilygo_t_display_s3, "flash", "16 MB declared, 4 MB read: demoted only");
  assert.equal(ruledOut.esp32_2432s028rv3, "chip", "a classic ESP32 on an S3 record");
  assert.ok(!("esp32_8048s070c" in ruledOut), "a build default is not a contradiction");
});

test("the bench's own 4.3-inch Sunton unit (4 MB flash) is still offered by its candidate", () => {
  const sample = read("../library.json").boards["corpus:esp32_4827s043c"].samples.find((each) => each.fp.i2c);
  const ranked = br.rankPinMaps(br.inventoryFromRecord(sample.fp), corpus);
  assert.ok(!ranked.ruled_out.some((entry) => entry.id === "esp32_4827s043c"));
  assert.ok(idsOf(ranked.candidates).includes("esp32_4827s043c"));
});

test("agreement/1: an address answered on a declared pair weighs by its rarity; only a file marked i2c_complete is contradicted by one it does not declare", () => {
  const rankedWith = (flag) => {
    const boards = corpus.boards.map((board) => (board.id === "nm-epd-420" ? { ...board, ...flag } : board));
    return br.rankPinMaps(br.inventoryFromRecord(ownerRecord(), {}, [{ t: "i2cscan", sda: 39, scl: 38, outcome: "ok", confirmed: { "0x18": "83" }, acked_only: ["0x38", "0x3b"] }]), { ...corpus, boards });
  };
  assert.equal(epdRuledOut(rankedWith({})), undefined);
  assert.match(epdRuledOut(rankedWith({ i2c_complete: true })).why, /declares none at 3b/);
  const first = rankedWith({}).candidates[0];
  assert.deepEqual([first.id, first.aspects.i2c, first.i2c_weight], ["nm-epd-420", "agree", br.addressRarity(corpus.boards)["18"]]);
});

// The owner's ESP32 WZ2432R024 session (4 MB flash): GPIO 27 lit the glass alone while the CYD's map (backlight 21) was drawn white.
const wizee = read("../vectors/inputs/owner_wz2432r024.json");
// The owner's CrowPanel 7.0 HMI session: a GT911 answered on 19/20, the pair its answer-key board file declares.
const crowPanelSeven = read("../vectors/inputs/owner_dis08070h.json");
const wizeeRanked = (backlight) => br.rankPinMaps({ ...br.inventoryFromRecord(wizee.record, {}, wizee.lines), backlight }, corpus);

test("the backlight a lamp trial found alone is the inventory's, and the maps that put it elsewhere are ruled out, not rewritten", () => {
  assert.equal(br.inventoryFromRecord(wizee.record, {}, wizee.lines).backlight, 27);
  const ranked = wizeeRanked(27);
  const cyd = ranked.ruled_out.find((entry) => entry.id === "esp32_2432s028rv3");
  assert.deepEqual([cyd.by, cyd.found, cyd.pin, cyd.aspects.pins], ["pins", 27, 21, "contradict"]);
  assert.ok(!idsOf(ranked.candidates).includes("esp32_2432s028rv3"));
  assert.ok(idsOf(ranked.candidates).slice(0, 3).includes("esp32_2432s024"), "the map of the owner's board is in the first three");
  assert.equal(wizeeRanked(null).backlight_filter, null);
});

test("a map whose file states no flash is not ranked below one that does", () => {
  const only = new Set(["esp32_2432s024", "esp32_2432s028rv3"]);
  // esp32_2432s024 now states 4 MB itself (display-fleet cited it); the fixture drops it to keep the case this test is about.
  const unstated = (c) => { const { flash_mb: _, ...rest } = c; return c.id === "esp32_2432s024" ? rest : c; };
  const ranked = br.rankPinMaps({ ...br.inventoryFromRecord(wizee.record, {}, wizee.lines), backlight: null }, { ...corpus, candidates: corpus.candidates.filter((c) => only.has(c.id)).map(unstated) });
  assert.deepEqual(idsOf(ranked.candidates), ["esp32_2432s024", "esp32_2432s028rv3"]);
  assert.deepEqual(ranked.candidates.map((c) => c.aspects.flash), ["unknown", "agree"]);
});

test("a board file marked probe: answer_key is ranked like any other, and `exclude` leaves it out, aliases included", () => {
  const wizeeInventory = br.inventoryFromRecord(wizee.record, {}, wizee.lines);
  const ids = (options) => idsOf(br.rankPinMaps(wizeeInventory, corpus, options).candidates);
  assert.ok(ids().includes("dis03024h"), "the owner's own board file is offered");
  assert.deepEqual(ids({ exclude: ["dis03024h"] }).slice(0, ids().length - 1), ids().filter((id) => id !== "dis03024h"));
  const sevenInchInventory = br.inventoryFromRecord(crowPanelSeven.record, {}, crowPanelSeven.lines);
  assert.ok(idsOf(br.rankPinMaps(sevenInchInventory, corpus).candidates).includes("dis08070h"));
  assert.ok(!idsOf(br.rankPinMaps(sevenInchInventory, corpus, { exclude: ["dis08070h"] }).candidates).includes("dis08070h"));
  const twin = { ...corpus, candidates: corpus.candidates.map((entry) => (entry.id === "esp32_2432s024" ? { ...entry, aliases: "wz2432r024" } : entry)) };
  assert.ok(!idsOf(br.rankPinMaps(wizeeInventory, twin, { exclude: ["wz2432r024"] }).candidates).includes("esp32_2432s024"));
});

// The owner's CrowPanel 3.5 Terminal session (i80 ILI9488): the probe read data lines 3, 4, 5, 6 and 47 held low.
const crowPanel = read("../vectors/inputs/owner_dlc35010r.json");

test("a data line held low rules no map out: the owner's CrowPanel 3.5 Terminal is offered first and is not in the ledger", () => {
  const inventory = br.inventoryFromRecord(crowPanel.record, {}, crowPanel.lines);
  assert.equal(inventory.pins["47"].state, "held_low");
  assert.equal(br.rankPinMaps(inventory, corpus).candidates[0].id, "dlc35010r");
  assert.deepEqual(ledger(inventory, corpus).filter((entry) => entry.id === "dlc35010r"), []);
});


test("an answer-key board file whose touch pair answered agrees on i2c: the owner's CrowPanel 7.0 HMI is offered first", () => {
  const first = br.rankPinMaps(br.inventoryFromRecord(crowPanelSeven.record, {}, crowPanelSeven.lines), corpus).candidates[0];
  assert.deepEqual([first.id, first.aspects.i2c, first.aspects.flash], ["dis08070h", "agree", "agree"]);
});

test("auxiliary pins (MR-51) only break a tie: never in evidence, agree or weak, and a lead they decide stays low confidence", () => {
  const twin = (id, aux) => ({ id, aliases: "", controller: "ST7789", bus: "spi", w: 240, h: 320, sig: [1, 2, -1, -1, 3, -1, -1, -1], data: [], data_width: 0, ...(aux ? { aux } : {}) });
  const pins = { 1: { state: "held_high" }, 2: { state: "held_high" }, 3: { state: "free" }, 5: { state: "held_high" } };
  const ranked = br.rankPinMaps({ chip: "ESP32-S3", pins, taken: [], touch_bus: null, i2c: [] }, { boards: [], refs: [], candidates: [twin("a_silent"), twin("b_held", [5])] }, { explain: true });
  const [first, second] = ranked.candidates;
  assert.deepEqual([first.id, first.aspects.aux, first.agree, first.weak, second.agree], ["b_held", "agree", 0, true, 0]);
  assert.deepEqual([first.explain.above.step, first.explain.above.mine, first.explain.above.theirs], ["aux", 1, 0]);
  assert.deepEqual(ranked.explain.tid, { t: "tid", tech: "aux", fired: true, decided: 1, found: null, verdict: "match", ms: 0 });
  const { session } = br.rankConfidence(ranked);
  assert.deepEqual([session.level, session.basis], ["low", []]);
});

// A board file on GPIO 44 (the TRMNL 7.5" e-paper: chip select on U0RXD) against the owner's S3 record, 43 and 44 reserved or measured. @req HW-116
test("a reserved console pin is unmeasured: the board using it is kept unless a line came over UART0, and a measured console pin credits nothing (MR-52)", () => {
  const inventoryWith = (words, con) => {
    const record = ownerRecord({ con }), pins = record.pins.split(" ").map((entry) => (entry.split("=")[0] in words ? `${entry.split("=")[0]}=${words[entry.split("=")[0]]}` : entry)).join(" ");
    return br.inventoryFromRecord({ ...record, pins });
  };
  const reserved = { 43: "R--", 44: "R--" }, measured = { 43: "F10", 44: "H11" };
  const trmnl = corpus.candidates.find((c) => c.id === "trmnl-og-75"), scored = (inventory) => br.scoreMap(trmnl, inventory, true).score;
  const keptOut = (inventory) => br.rankPinMaps(inventory, corpus).ruled_out.some((r) => r.id === "trmnl-og-75" && r.pin === 44);
  assert.ok(!keptOut(inventoryWith(reserved, { u0: false, usj: true })) && scored(inventoryWith(reserved, { u0: false, usj: true })) >= 0, "UART0 saw no line: pin 44 is the probe's policy");
  assert.ok(!keptOut(inventoryWith(reserved, undefined)), "no console fact: unknown is never a contradiction");
  assert.ok(keptOut(inventoryWith(reserved, { u0: true, usj: false })), "a line over UART0 proves a bridge on 44");
  assert.equal(scored(inventoryWith(measured, { u0: false, usj: true })), scored(inventoryWith(reserved, { u0: false, usj: true })), "measured held high, the chip select on 44 credits nothing: every S3 idles it high");
});

test("a reserved pin that is no console pin still rules a board out, and a layout never rests on a reserved pin", () => {
  const record = ownerRecord(), flash = { ...record, pins: record.pins.replace("5=L00", "5=R--") };
  const board = (id) => corpus.candidates.find((c) => c.id === id);
  const uses = (pin) => corpus.boards.filter((b) => [...b.sig, ...b.data.slice(0, b.data_width)].includes(pin)).map((b) => b.id);
  assert.ok(uses(5).length > 0, "a corpus board file claims GPIO 5");
  const ranked = br.rankPinMaps(br.inventoryFromRecord(flash), corpus);
  assert.ok(uses(5).every((id) => !ranked.candidates.some((c) => c.id === id)), "GPIO 5 reserved");
  const consoleRecord = { ...record, con: { u0: false, usj: true }, pins: record.pins.replace("44=F10", "44=R--") };
  assert.ok(br.scoreMap(board("trmnl-og-75"), br.inventoryFromRecord(consoleRecord), true).score >= 0, "ranking keeps the map");
  assert.equal(br.scoreMap(board("trmnl-og-75"), br.inventoryFromRecord(consoleRecord), true, true).score, -1, "driving refuses it");
  assert.ok(!br.rankLayouts(br.inventoryFromRecord(consoleRecord), corpus).layouts.some((l) => l.id === "trmnl-og-75"));
});

// MR-55 (SRV-89): a board on a P4 is offered on its chip and I2C answers, marked probe_draws false; the draw path is unchanged.
const p4Cases = () => read("../vectors/rank_small.json").cases.filter((testCase) => testCase.name.startsWith("a P4 ") || testCase.name.startsWith("a GT911 on 7/8 of a P4") || testCase.name.startsWith("the Tab5's parts on an S3"));

test("probeDraws, which the draw path rests on, is the buses a chip's peripherals carry (a P4 draws spi, i80, rgb, dsi and qspi)", () => {
  const buses = ["spi", "i80", "rgb", "dsi", "qspi", "unknown"], chips = ["ESP32", "ESP32-S2", "ESP32-S3", "ESP32-C3", "ESP32-P4", undefined];
  const drivable = { ESP32: [true, true, false], "ESP32-S2": [true, true, false], "ESP32-S3": [true, true, true], "ESP32-C3": [true, false, false], "ESP32-P4": [true, true, true, true] };
  for (const chip of chips) for (const [index, bus] of buses.entries()) {
    const expected = bus === "qspi" || ((drivable[chip] ?? [true, false, false])[index] ?? false);   // SPI2 with four data lines, on every GPSPI die
    assert.equal(br.probeDraws(bus, chip), expected, `${chip} ${bus}`);
    assert.equal(br.offerable(bus, chip), expected || chip === "ESP32-P4", `${chip} ${bus} offerable`);
  }
});

test("the buses a probe reports decide whether it draws; with no report the table does, and a bus the chip has no peripheral for is never believed (HW-153)", () => {
  const hello = (draws) => ({ t: "hello", fwk: "probe", build: "0123456789abcdef", ...(draws ? { draws } : {}) });
  assert.deepEqual(br.drawsReported([hello(["spi", "dsi"])], "ESP32-P4"), ["spi", "dsi"]);
  assert.deepEqual(br.drawsReported([hello(["spi", "dsi", "i80", "rgb", "qspi"])], "ESP32-C3"), ["spi", "qspi"], "a C3 has no i80, RGB or DSI peripheral");
  assert.deepEqual(br.drawsReported([hello(["spi"]), { t: "lamp" }, hello(["spi", "i80"])], "ESP32"), ["spi", "i80"], "the latest hello wins");
  assert.equal(br.drawsReported([hello(null), { t: "fp" }], "ESP32-P4"), null, "a hello without the key is a probe that predates it");
  assert.equal(br.drawsReported(undefined, "ESP32-P4"), null);
  assert.ok(br.probeDraws("dsi", "ESP32-P4", ["dsi"]) && br.probeDraws("dsi", "ESP32-P4") && !br.probeDraws("dsi", "ESP32-P4", []) && !br.probeDraws("spi", "ESP32-P4", ["dsi"]) && !br.probeDraws("spi", "ESP32-S3", ["rgb"]), "the report overrides the table both ways");
  const inventory = br.inventoryFromRecord({ chip: "ESP32-P4" }, {}, [hello(["dsi"])]);
  assert.deepEqual(inventory.draws, ["dsi"]);
  assert.ok(!("draws" in br.inventoryFromRecord({ chip: "ESP32-P4" }, {}, [hello(null)])));
});

test("a P4 board is offered first on three or more of its parts, carries probe_draws false and, being driven by the panel image, no drivable key; nothing else carries probe_draws", () => {
  const [seven, three, none, gt911, soc] = p4Cases();
  for (const testCase of [seven, three]) assert.deepEqual([testCase.out.candidates[0].id, testCase.out.candidates[0].probe_draws, testCase.out.candidates[0].drivable, testCase.out.refused], ["m5stack-tab5", false, undefined, null], testCase.name);
  assert.equal(gt911.out.candidates[0].id, "waveshare-p4-7b");
  assert.ok(read("../vectors/rank.json").cases.every((testCase) => testCase.in.chip === "ESP32-P4" || testCase.out.candidates.every((row) => !("probe_draws" in row))), "no row of another chip carries the key");
  assert.deepEqual([none, soc].map((testCase) => [testCase.out.candidates.length, testCase.out.out_of_reach.id]), [[0, "m5stack-tab5"], [0, "m5stack-tab5"]], "no answer on a P4, or the same answers on an S3: none offered, the map out of reach is named");
});

// SRV-90: a dense bus the probe called implausible supports a board on three declared parts, as a weak list that never rules one out.
const denseCases = () => read("../vectors/rank_small.json").cases.filter((testCase) => testCase.name.includes("dense"));
test("a dense P4 bus offers the Tab5 on three listed parts, with i2c_seen and weight 1, and the explain says so; two parts or no list offer none", () => {
  const [listed, two, bare] = denseCases();
  const [row] = listed.out.candidates;
  assert.deepEqual([row.id, row.probe_draws, row.i2c_weight, row.i2c_seen, row.aspects.i2c, row.touch_confirmed, listed.out.ruled_out.length], ["m5stack-tab5", false, 1, 7, "agree", 0, 0]);
  const dense = br.rankPinMaps(listed.in.inventory, listed.in.corpus, { explain: true }).candidates[0].explain.aspects.i2c.evidence.dense;
  assert.deepEqual(dense, { listed: ["10", "32", "36", "40", "41", "43", "44", "55"], matched: ["10", "32", "40", "43", "44", "55", "68"], needed: 3 });
  assert.deepEqual([two, bare].map((testCase) => testCase.out.candidates.length), [0, 0]);
  assert.ok(read("../vectors/rank.json").cases.every((testCase) => testCase.out.candidates.every((entry) => !("i2c_seen" in entry))), "no other ranking carries the key");
});

test("an implausible scan never rules a board out, even when its file is complete and the list names a part it does not declare", () => {
  const { inventory, corpus: fixture } = denseCases()[0].in;
  const complete = { ...fixture, boards: fixture.boards.map((file) => ({ ...file, i2c_complete: true })) };
  const stray = { ...inventory, i2c: [{ ...inventory.i2c[0], seen: [...inventory.i2c[0].seen, "7f"] }] };
  const ranked = br.rankPinMaps(stray, complete);
  assert.equal(ranked.candidates[0].id, "m5stack-tab5");
  assert.deepEqual(ranked.ruled_out, []);
});

test("a P4 board is not offered unless its chip and its I2C answers both agree, and the layouts the probe draws stay empty on a P4", () => {
  const { corpus: fixture, inventory } = p4Cases()[0].in;
  const offered = (corpusChange, inventoryChange = {}) => br.rankPinMaps({ ...inventory, ...inventoryChange }, corpusChange(fixture)).candidates.map((row) => row.id);
  const without = (...keys) => (corpus) => ({ ...corpus, candidates: corpus.candidates.map((entry) => Object.fromEntries(Object.entries(entry).filter(([key]) => !keys.includes(key)))), boards: [] });
  assert.deepEqual(offered((corpus) => corpus), ["m5stack-tab5"]);
  assert.deepEqual(offered(without("chip")), [], "a map that states no chip");
  assert.deepEqual(offered(without("i2c", "touch")), [], "a map that declares no I2C part and no touch pair");
  assert.deepEqual(offered((corpus) => corpus, { i2c: [], touch_bus: { sda: -1, scl: -1 } }), [], "no answer");
  assert.deepEqual(br.rankLayouts(inventory, fixture).layouts, []);
});

// SRV-95: whether a firmware here drives a board's display is its own question, answered by lumilang-firmware's hardware-support manifest (firmware-drives.json, generated).
test("firmwareDrives follows the panel image's controllers, buses and chips, not the probe's reach", () => {
  const yes = [["dsi", "ESP32-P4", "ST7123"], ["dsi", "ESP32-P4", "EK79007"], ["qspi", "ESP32-S3", "CO5300"], ["spi", "ESP32", "ST7789V"], ["i80", "ESP32-S3", "ILI9488"],
    ["rgb", "ESP32-S3", "ST7701S"], ["rgb", "ESP32-P4", "ST7262"], ["spi", "ESP32-C3", "GC9A01A"], ["spi", "ESP32", "ILI9341+ILI9342"], ["spi", "ESP32", "GC9107"], ["rgb", "ESP32-S3", "EK9716BD3+EK73002ACGB"], ["spi", "ESP32", "IT8951"], ["spi", "ESP32", "ILI9488"]];
  const no = [["dsi", "ESP32-S3", "ST7123"], ["dsi", "ESP32-P4", "LT8912B"], ["qspi", "ESP32-S3", "RM690B0"], ["spi", "ESP32", "SSD1683x2"], ["rgb", "ESP32", "ST7701"],
    ["rgb", "ESP32-C3", "ST7701"], ["i80", "ESP32-C3", "ILI9341"], ["spi", "ESP32-S2", "ST7789"], ["spi", "ESP32-C6", "ST7789"], ["spi", undefined, "ST7789"], ["spi", "ESP32", ""], ["spi", "ESP32", undefined],
    ["spi", "ESP32", "ST7735S+ILI9341"], ["spi", "ESP32", "ST7789 / ILI9341 runtime auto-detected"], ["i2c", "ESP32", "SSD1306"]];
  for (const [bus, chip, controller] of yes) assert.equal(br.firmwareDrives(bus, chip, controller), true, `${bus} ${chip} ${controller}`);
  for (const [bus, chip, controller] of no) assert.equal(br.firmwareDrives(bus, chip, controller), false, `${bus} ${chip} ${controller}`);
  assert.ok(br.firmwareDrives("dsi", "ESP32-P4", "ST7123") && !br.probeDraws("dsi", "ESP32-P4", []), "a P4 DSI board: the panel image drives it, a probe reporting no bus does not draw on it");
});

test("every (bus, controller) of the corpus has an answer, and the corpus's own chips are asked about", () => {
  for (const each of corpus.candidates) assert.ok(`${each.bus}|${each.controller}` in FIRMWARE_DRIVES.drives, `${each.bus}|${each.controller}`);
});

test("blSlot is the schema's slot of the backlight in `sig`, one table for the ranker and the service (HW-154)", () => {
  assert.deepEqual(["spi", "rgb", "qspi", "dsi", "i80", "unknown"].map(br.blSlot), [6, 4, 7, 1, 5, 5]);
});

test("a classic ESP32's input-only pins are never measured, so a touch interrupt on one does not rule its board out", () => {
  const id = "a_classic_board";
  const file = { ...corpus.boards.find((b) => b.sig), id, chip: "ESP32", touch: [18, 19, 37, -1] };
  const pins = Array.from({ length: 40 }, (_, gpio) => `${gpio}=${gpio >= 34 || (gpio >= 6 && gpio <= 11) ? "R--" : "F10"}`).join(" ");
  const ranked = br.rankPinMaps(br.inventoryFromRecord({ chip: "ESP32", pins }), { ...corpus, boards: [file] });
  assert.deepEqual(ranked.ruled_out.filter((r) => r.id === id && r.by === "touch_pins"), []);
});
