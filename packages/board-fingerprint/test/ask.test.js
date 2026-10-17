// The adaptive owner questions: every question offers don't know, a question is asked only when it can split, and the bucket cut and the gain order are held by mutation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as bf from "../index.js";

const here = new URL("../", import.meta.url);
const cases = JSON.parse(readFileSync(new URL("vectors/questions.json", here), "utf8")).cases;
const board = (id, over = {}) => ({ id, attrs: { shape: "rect", tech: "colour", diag_in: 3.5, touch: true, res: "480x320", ...over }, w: 1 });

// One pool per question where only that question splits.
const SPLITS = {
  shape: [board("a"), board("b", { shape: "round" })],
  tech: [board("a"), board("b", { tech: "epaper" })],
  touch: [board("a"), board("b", { touch: false })],
  diagonal: [board("a"), board("b", { diag_in: 7 })],
  resolution: ["320x240", "480x320", "800x480", "1024x600", "240x240", "128x64"].map((res, at) => board(`r${at}`, { res })),
};

test("every question id is asked on its own pool and ends with don't know", () => {
  assert.deepEqual(Object.keys(SPLITS).sort(), bf.QUESTIONS.map((q) => q.id).sort());
  for (const q of bf.QUESTIONS) {
    const chosen = bf.chooseQuestion(SPLITS[q.id], []);
    assert.equal(chosen?.id, q.id, q.id);
    assert.equal(chosen.answers.at(-1), "dont_know", q.id);
    assert.equal(chosen.answers.filter((a) => a === "dont_know").length, 1, q.id);
  }
});

test("a question that cannot split the candidates is not asked", () => {
  for (const q of bf.QUESTIONS) {
    const same = SPLITS[q.id].map((c) => ({ ...c, attrs: { ...SPLITS[q.id][0].attrs } }));
    assert.equal(bf.chooseQuestion(same, []), null, q.id);
    const unknown = SPLITS[q.id].map((c) => ({ ...c, attrs: { shape: null, tech: null, diag_in: null, touch: null, res: null } }));
    assert.equal(bf.chooseQuestion(unknown, []), null, q.id);
  }
});

test("a diagonal answer is a printed size, other or a model bucket, and only those", () => {
  const user = (diagonal) => bf.parseRecord({ v: 2, src: "probe", fw: "x", chip: "ESP32-S3", rev: 2, flash: { mb: 16 }, user: { qs: 2, diagonal } });
  for (const good of ["7", "3.5", "10.1", "other", "3to4"]) assert.deepEqual(user(good).warnings, [], good);
  for (const bad of ["huge", "7.123", "lt5.5", "-3"]) assert.deepEqual(user(bad).warnings, ["user.diagonal:value"], bad);
});

test("the offered sizes are printed ones: no measured value, at most seven, nothing for one size", () => {
  const sized = (...inches) => inches.map((diag_in, at) => board(`s${at}`, { diag_in, res: null }));
  assert.deepEqual(bf.offeredSizes(sized(3.5, 6.94, 7)), [3.5, 7]);
  assert.deepEqual(bf.offeredSizes(sized(3.45, 3.5, 3.6)), [3.5]);
  assert.equal(bf.offeredSizes(sized(1.3, 1.69, 2.0, 2.4, 2.8, 3.2, 3.5, 4.3, 5.0, 7.0)).length, 7);
  for (const size of bf.offeredSizes(sized(1.3, 6.94, 10.08, 3.52))) assert.ok(bf.MARKETED_SIZES.includes(size), String(size));
});

test("the size score by distance: a table for a 7 inch answer", () => {
  const rows = [[6.94, 0.99956], [5, 0.51013], [4.3, 0.243716], [3.5, 0.1], [2.4, 0.1]];
  for (const [inches, score] of rows) assert.equal(bf.sizeScore("7", { diag_in: inches, res: null }).score, score, String(inches));
  assert.ok(rows.every(([, score], at) => at === 0 || score <= rows[at - 1][1]), "falls with distance and never reaches zero");
  assert.ok(bf.sizeScore("7", { diag_in: 6.94, res: null }).score >= 0.95);
});

// The chooser module with one source line changed, run against the vectors of the questions group.
function mutated(name, from, to) {
  const source = readFileSync(new URL("index.js", here), "utf8");
  const changed = source.replace(from, to);
  assert.notEqual(changed, source, name);
  const file = join(mkdtempSync(join(tmpdir(), "ask-mutation-")), `${name}.mjs`);
  writeFileSync(file, changed);
  return import(pathToFileURL(file).href);
}
const scores = JSON.parse(readFileSync(new URL("vectors/size_score.json", here), "utf8")).cases;
const differs = (got, want) => { try { assert.deepEqual(JSON.parse(JSON.stringify(got)), want); return false; } catch { return true; } };
const failsAVector = (module) =>
  cases.some((c) => differs(module.chooseQuestion(c.in.pool, c.in.asked, undefined, c.in.measured), c.out.choose)) || scores.some((c) => differs(module.sizeScore(...c.in), c.out));

test("the unmutated chooser passes the vectors", () => assert.equal(failsAVector(bf), false));

test("a bucketed score instead of the smooth kernel fails a vector", async () => {
  assert.ok(failsAVector(await mutated("kernel", "Math.exp(-((Math.log(+answer / inches)) ** 2) / (2 * K.SIZE_SIGMA ** 2))", "(Math.abs(Math.log(+answer / inches)) < 0.1 ? 1 : 0)")));
});

test("no floor under the score fails a vector", async () => {
  assert.ok(failsAVector(await mutated("floor", "Math.max(K.SIZE_FLOOR, Math.exp(", "(Math.exp(")));
});

test("offering the measured value instead of the printed size fails a vector", async () => {
  assert.ok(failsAVector(await mutated("snap", "if (size !== null) found.set(size,", "if (size !== null) found.set(inches,")));
});

test("choosing the lowest gain instead of the highest fails a vector", async () => {
  assert.ok(failsAVector(await mutated("order", "(best === null || g > best.gain)", "(best === null || g < best.gain)")));
});

test("ignoring what the probe measured fails a vector", async () => {
  assert.ok(failsAVector(await mutated("measured", 'if (asked.includes(base.id) || settled(base.id, measured)) continue;', "if (asked.includes(base.id)) continue;")));
});

test("the order of two askable questions follows their gain, and the chosen one carries it", () => {
  const pool = [board("a"), board("b", { tech: "epaper" }), board("c", { shape: "round" }), board("d", { shape: "round" })];
  const shape = bf.QUESTIONS.find((q) => q.id === "shape"), tech = bf.QUESTIONS.find((q) => q.id === "tech");
  assert.ok(bf.gain(shape, pool) > bf.gain(tech, pool));
  const first = bf.chooseQuestion(pool, []);
  assert.equal(first.id, "shape");
  assert.equal(bf.chooseQuestion(pool, ["shape"]).id, "tech");
  assert.ok(first.left > 1 && first.left < 4);
});

test("a size answer outside 10 percent removes the board, one inside only weighs; an e-paper answer is final; don't know changes nothing", () => {
  const pool = [board("a", { diag_in: 7 }), ...[1.28, 2.4, 3.5, 4.2].map((diag_in, at) => board(`b${at}`, { diag_in }))];
  const wrong = bf.driveOrder(pool, { diagonal: "3.5" });
  assert.deepEqual(wrong.removed, ["a", "b0", "b1", "b3"], "only 3.5 itself is within 10 percent of 3.5");
  assert.equal(wrong.fallback, false);
  assert.equal(bf.driveOrder(pool, {}).offered[0], "a");
  assert.deepEqual(bf.driveOrder(pool, { diagonal: "7.5" }).removed, ["b0", "b1", "b2", "b3"], "7 inch is 6.9 percent from 7.5");
  assert.deepEqual(bf.driveOrder(pool, { diagonal: "9" }), { ...bf.driveOrder(pool, { diagonal: "9" }), removed: [], fallback: true }, "every board outside: none removed, the soft order stands");
  const mixed = [board("lcd"), board("paper", { tech: "epaper" }), board("unknown", { tech: null })];
  assert.deepEqual(bf.driveOrder(mixed, { tech: "epaper" }).removed, ["lcd"]);
  const round = [board("r", { shape: "round", touch: false }), board("t", { shape: "rect", touch: true }), board("u", { shape: null, touch: null })];
  assert.deepEqual(bf.driveOrder(round, { shape: "rect" }).removed, ["r"]);
  assert.deepEqual(bf.driveOrder(round, { touch: "no" }).removed, ["t"]);
  assert.deepEqual(bf.driveOrder(round, { touch: "yes" }).removed, ["r"]);
  assert.deepEqual(bf.driveOrder(mixed, { tech: "colour" }).removed, ["paper"]);
  assert.deepEqual(bf.driveOrder(pool, { diagonal: "dont_know", tech: "dont_know" }), bf.driveOrder(pool, {}));
  assert.deepEqual(bf.driveOrder(mixed, { tech: "epaper" }, undefined, undefined, { tech: "t" }).effects.map((e) => e.at).filter(Boolean), ["t", "t"]);
});

test("an answered size changes no board fact: the pool is read, never written, and no dpi or setup field comes out", () => {
  const pool = [board("a", { diag_in: 6.94, res: "1024x600" }), board("b", { diag_in: 3.5 })];
  const before = JSON.stringify(pool);
  const frozen = JSON.parse(before);
  for (const c of frozen) Object.freeze(c.attrs);
  const order = bf.driveOrder(frozen, { diagonal: "7" });
  bf.chooseQuestion(frozen, []);
  assert.equal(JSON.stringify(frozen), before);
  assert.deepEqual(Object.keys(order).sort(), ["effects", "fallback", "offered", "removed", "rest"]);
  for (const e of order.effects) assert.deepEqual(Object.keys(e).sort(), ["answer", "class", "id", "question", "weight"]);
});
