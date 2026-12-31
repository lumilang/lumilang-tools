// Scan order never decides the touch bus, a bare 0x38 never decides it alone, a removed map is named in ruled_out; a mutant of each rule fails. @req SRV-46
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import * as br from "../rank.js";
import * as device from "../device.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const corpus = read("../corpus.json"), library = read("../library.json");
const samples = Object.values(library.boards).flatMap((board) => board.samples);
const TRUE_BOARD = "esp32-4848s040c", RECORD = library.boards[TRUE_BOARD].samples.find((sample) => sample.sample === "2026-09-18a-inv").fp;

const scan = (sda, scl, acked, extra = {}) => ({ t: "i2cscan", sda, scl, outcome: "ok", confirmed: {}, acked_only: acked, ...extra });
// 0x38 on m5dial's touch pair (an AHT or an expander answers it too) and the true board's GT911 on its own pair.
const BARE = scan(11, 12, ["38"]), GT911 = scan(19, 45, ["5d"]), GT911_FAILED = { t: "i2cscan", sda: 19, scl: 45, outcome: "failed" };
const rankOf = (lines, module = br, devices = device) => {
  const inventory = module.inventoryFromRecord(RECORD, {}, lines);
  return { inventory, ranked: module.rankPinMaps(inventory, corpus), devices };
};
const shown = ({ inventory, ranked }) => JSON.stringify([inventory.touch_bus, inventory.i2c, ranked.matched, ranked.candidates.map((row) => [row.id, row.score, row.source, row.touch_confirmed]),
  ranked.ruled_out.map((entry) => `${entry.id}|${entry.by}|${entry.why}`).sort()]);

test("two pairs answer touch-class addresses: the GT911 decides in either order and the true board is listed", () => {
  for (const lines of [[BARE, GT911], [GT911, BARE]]) {
    const { inventory, ranked } = rankOf(lines);
    assert.deepEqual(inventory.touch_bus, { sda: 19, scl: 45 });
    assert.equal(ranked.matched, TRUE_BOARD);
    assert.equal(ranked.candidates[0].id, TRUE_BOARD);
  }
  assert.equal(shown(rankOf([BARE, GT911])), shown(rankOf([GT911, BARE])));
});

test("a bare 0x38 alone names no board file and removes no map; the board it fits stays a candidate", () => {
  const { inventory, ranked } = rankOf([BARE]);
  assert.deepEqual(inventory.touch_bus, { sda: 11, scl: 12 }, "the wide reading still sees a touch-class address there");
  assert.equal(device.touchAnswerBus(inventory.i2c), null);
  assert.deepEqual([ranked.matched, ranked.matched_count], [null, 0]);
  assert.ok(ranked.candidates.some((row) => row.id === "m5dial"));
  assert.ok(!ranked.ruled_out.some((entry) => entry.by === "i2c" && entry.record_pair?.join("/") === "11/12"));
  assert.ok(ranked.candidates.some((row) => row.id === rankOf([]).ranked.candidates[0].id), "the board the record alone ranks first stays listed");
});

test("every map the touch bus removes is named in ruled_out, and none of them is listed", () => {
  const { ranked } = rankOf([GT911]);
  const removed = ranked.ruled_out.filter((entry) => entry.by === "i2c" && entry.why?.startsWith("a touch part answered on 19/45, the pair of"));
  assert.ok(removed.length > 20);
  assert.deepEqual([...new Set(removed.map((entry) => entry.source))], ["board file"]);
  assert.ok(removed.some((entry) => entry.id === "ad35_s3"), "a map whose own file says nothing about touch");
  assert.ok(removed.every((entry) => entry.record_pair.join("/") === "19/45" && entry.why.includes(TRUE_BOARD)));
  assert.ok(!ranked.candidates.some((row) => removed.some((entry) => entry.id === row.id)));
});

test("a map that states the answered pair itself stays, whatever its size; one that states no touch is removed", () => {
  const own = corpus.candidates.find((map) => map.id === TRUE_BOARD), twin = { ...own, id: "other_size_same_touch", w: own.w + 80, h: own.h + 80 };
  const inventory = br.inventoryFromRecord(RECORD, {}, [GT911]), silent = { ...twin, id: "other_size_no_touch", touch: undefined };
  const ranked = br.rankPinMaps(inventory, { ...corpus, candidates: [...corpus.candidates, twin, silent] });
  assert.equal(ranked.candidates[0].id, TRUE_BOARD);
  const removed = ranked.ruled_out.filter((entry) => entry.by === "i2c").map((entry) => entry.id);
  assert.ok(!removed.includes(twin.id));
  assert.ok(removed.includes(silent.id));
});

test("a later failed scan of a pair does not erase the earlier answer, whatever the order", () => {
  const kept = shown(rankOf([GT911]));
  assert.equal(shown(rankOf([GT911, GT911_FAILED])), kept);
  assert.equal(shown(rankOf([GT911_FAILED, GT911])), kept);
});

test("of two scans of one pair the one with the more addresses stays; a scan after a rail test beats one before it", () => {
  const more = scan(19, 45, ["5d", "20"]), none = scan(19, 45, []);
  for (const lines of [[more, none], [none, more]]) assert.deepEqual(device.i2cScans(lines)[0].a, ["20", "5d"]);
  const retried = [{ t: "touch_reset", sda: 19, scl: 45 }, scan(19, 45, [])];
  assert.deepEqual(device.i2cScans([none, ...retried])[0].tried, ["reset"]);
  assert.deepEqual(device.i2cScans([...retried.slice(0, 1), none, none])[0].tried, ["reset"]);
});

test("a line's touch pair is judged by the touch answer, so a bare 0x38 elsewhere refuses no line", () => {
  const fields = { bus: "spi", sig: "1,2,-1,-1,3,-1,-1,-1", tsda: "19", tscl: "45" };
  const pins = Object.fromEntries([1, 2, 3].map((gpio) => [String(gpio), { state: "free", mv: 0, mv_up: 0 }]));
  const fit = (lines) => br.lineFit(fields, { ...br.inventoryFromRecord(RECORD, {}, lines), pins });
  assert.equal(fit([BARE]).touch, "not_measured");
  assert.equal(fit([BARE]).fit, true);
  assert.equal(fit([scan(11, 12, ["5d"])]).fit, false, "a touch part that only a touch part uses, on another pair, still refuses it");
});

// A small deterministic generator, so a failure names its shuffle.
const generator = (seed) => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
const shuffled = (list, next) => { const out = [...list]; for (let at = out.length - 1; at > 0; at--) { const to = Math.floor(next() * (at + 1)); [out[at], out[to]] = [out[to], out[at]]; } return out; };

test("1200 shuffles of the scan records over the library samples give the same inventory, touch bus and ranking", () => {
  const records = [BARE, GT911, GT911_FAILED, scan(11, 12, ["38", "20"]), scan(7, 8, ["15"]), { t: "i2c", sda: 5, scl: 6, addr: "5d", confirmed: true }, { t: "i2c", sda: 5, scl: 6, addr: "38", confirmed: true }];
  const next = generator(12345);
  let total = 0;
  for (const sample of samples) {
    const base = (lines) => { const inventory = br.inventoryFromRecord(sample.fp, {}, lines); return shown({ inventory, ranked: br.rankPinMaps(inventory, corpus) }); };
    const expected = base(records);
    for (let round = 0; round < 60; round++, total++) assert.equal(base(shuffled(records, next)), expected, `${sample.sample} shuffle ${round}`);
  }
  assert.equal(total, 1200);
});

// Mutation: a copy of the source with one rule undone must fail the tests above.
let mutants = 0;
const mutant = async (file, from, to) => {
  const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  assert.ok(source.includes(from), `the mutation target moved: ${from}`);
  const path = new URL(`./${file.replace(".js", "")}.mutant.${process.pid}.${mutants++}.js`, import.meta.url);
  writeFileSync(path, source.replace(from, to).replaceAll('from "./', 'from "../'));
  try { return await import(path.href); } finally { unlinkSync(path); }
};
const touchBusOf = (module, lines) => { const inventory = br.inventoryFromRecord(RECORD, {}, lines); return module.touchBus(inventory.i2c); };

test("mutation: undoing each rule turns a test red", async () => {
  const arrival = await mutant("device.js", ".sort((one, other) => +certain(other) - +certain(one) || sources.indexOf(one.source) - sources.indexOf(other.source) || one.sda - other.sda || one.scl - other.scl)", "");
  assert.notDeepEqual([touchBusOf(arrival, [BARE, GT911]), touchBusOf(arrival, [GT911, BARE])].map((bus) => bus.sda), [19, 19], "the first pair seen decides again");
  const sharedCounts = await mutant("device.js", "+certain(other) - +certain(one) ||", "");
  assert.notEqual(touchBusOf(sharedCounts, [BARE, GT911]).sda, 19, "a bare 0x38 counts as much as a GT911");
  const lastwins = await mutant("device.js", "if (!known || known.source !== \"i2cscan\" || outweighs(scan, known))", "if (true)");
  assert.equal(lastwins.i2cScans([GT911, GT911_FAILED])[0].outcome, "failed", "the last scan of a pair replaces an earlier answer");
  const wide = await mutant("rank.js", "const tb = touchAnswer(inv) ?? { sda: -1, scl: -1 };", "const tb = inv.touch_bus ?? { sda: -1, scl: -1 };");
  assert.equal(wide.rankPinMaps(br.inventoryFromRecord(RECORD, {}, [BARE]), corpus).matched, "m5dial", "a bare 0x38 names the file again");
  const silent = await mutant("rank.js", "ruledOut.push({ id: c.id, by: \"i2c\", why: `a touch part answered on ${tb.sda}", "({ id: c.id, by: \"i2c\", why: `a touch part answered on ${tb.sda}");
  assert.ok(!silent.rankPinMaps(br.inventoryFromRecord(RECORD, {}, [GT911]), corpus).ruled_out.some((entry) => entry.id === "ad35_s3"), "the removal is silent again");
  const lineWide = await mutant("rank.js", "measured = touchAnswer(inv);", "measured = inv.touch_bus;");
  const pins = Object.fromEntries([1, 2, 3].map((gpio) => [String(gpio), { state: "free", mv: 0, mv_up: 0 }]));
  assert.equal(lineWide.lineFit({ bus: "spi", sig: "1,2,-1,-1,3,-1,-1,-1", tsda: "19", tscl: "45" }, { ...br.inventoryFromRecord(RECORD, {}, [BARE]), pins }).fit, false, "a bare 0x38 refuses the line again");
});
