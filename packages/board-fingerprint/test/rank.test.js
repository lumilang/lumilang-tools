// The server's ranking is the probe's: on the owner's run it prints the shortlist the probe printed, rank for rank.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as br from "../rank.js";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const corpus = read("../corpus.json"), run = read("../vectors/inputs/rank_run.json");
const printed = run.printed.map((c) => ({ rank: c.rank, id: c.id, score: c.score, source: c.source ?? "corpus" }));
const shown = (r) => r.candidates.map(({ rank, id, score, source }) => ({ rank, id, score, source }));

test("from the run's console lines, the shortlist is the one the probe printed", () => {
  assert.deepEqual(shown(br.rankPinMaps(br.inventoryFromLines(run.lines), corpus)), printed);
});

test("from the fingerprint record alone, the same shortlist", () => {
  assert.deepEqual(shown(br.rankPinMaps(br.inventoryFromRecord(run.record), corpus)), printed);
});

test("the corpus is the one the probe compiled: its counts", () => {
  assert.deepEqual([corpus.boards.length, corpus.candidates.length, corpus.refs.length], [7, 157, 38]);
});

test("by decay alone the bench's repeats of one unit are the same unit and every two designs differ", () => {
  const lib = read("../library.json");
  const runs = Object.entries(lib.boards).flatMap(([b, x]) => x.samples.filter((s) => s.fp.decay).map((s) => ({ b, fp: s.fp })));
  assert.ok(runs.length >= 5);
  for (let i = 0; i < runs.length; i++) for (let j = i + 1; j < runs.length; j++) {
    const v = br.designDistance(runs[i].fp, runs[j].fp).verdict;
    assert.equal(v, runs[i].b === runs[j].b ? "same_unit" : "different_design", `${runs[i].b} / ${runs[j].b}`);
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
    assert.equal(v, !chip ? "different_chip" : runs[i].b === runs[j].b ? "same_model" : "different_design", `${runs[i].b} / ${runs[j].b}`);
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
