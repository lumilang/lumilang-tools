// Decay only separates boards: it can take evidence off a board (up to MODEL.decay.cap), never add any, and a record or sample
// without decay is neutral. A board's best sample carries the board's I2C evidence when it has no scan of its own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as bf from "../index.js";

const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const libraryJson = read("../library.json");
const sevenInch = read("../vectors/inputs/seven_inch_gt911.json");
const withoutDecay = (record) => Object.fromEntries(Object.entries(record).filter(([key]) => key !== "decay" && key !== "temp_dc"));
const parse = (record) => bf.parseRecord(record).record;
const SUNTON = "corpus:esp32_4827s043c";

function libraryWithout(sampleName) {
  const json = structuredClone(libraryJson);
  for (const board of Object.values(json.boards)) board.samples = board.samples.filter((sample) => sample.sample !== sampleName);
  return bf.loadLibrary(json).library;
}
const samples = (boardId) => libraryJson.boards[boardId].samples;

test("a 7-inch panel that agrees with the 4.3-inch Sunton board on decay is new, with or without decay", () => {
  const library = bf.loadLibrary(libraryJson).library;
  const decayed = bf.match(parse(sevenInch), library, { can: [] });
  const plain = bf.match(parse(withoutDecay(sevenInch)), library, { can: [] });
  assert.equal(plain.decision, "new");
  assert.equal(decayed.decision, "new");
  assert.equal(decayed.p_new, plain.p_new);
});

test("decay never turns new into match by itself: no candidate gains from it", () => {
  const records = [sevenInch, ...Object.values(libraryJson.boards).flatMap((board) => board.samples.map((sample) => sample.fp))];
  let compared = 0;
  for (const raw of records.filter((record) => record.decay)) {
    const library = raw === sevenInch ? bf.loadLibrary(libraryJson).library : libraryWithout(Object.values(libraryJson.boards).flatMap((b) => b.samples).find((s) => s.fp === raw).sample);
    const decayed = bf.match(parse(raw), library, { can: [] }), plain = bf.match(parse(withoutDecay(raw)), library, { can: [] });
    for (const candidate of decayed.candidates) {
      assert.ok(candidate.L <= plain.candidates.find((c) => c.board === candidate.board).L, candidate.board);
      assert.ok(candidate.terms.decay >= -bf.MODEL.decay.cap && candidate.terms.decay <= 0);
    }
    if (decayed.decision === "match") assert.equal(plain.decision, "match");
    compared += 1;
  }
  assert.ok(compared >= 6);
});

test("a re-scan of a bench board with decay still matches it", () => {
  for (const [boardId, sampleName] of [["esp32-4848s040c", "2026-09-19a-decay"], ["esp32-4848s040c", "2026-09-20-decay"], [SUNTON, "2026-09-20-decay"], ["nm-epd-420", "2026-09-19-decay"]]) {
    const record = samples(boardId).find((sample) => sample.sample === sampleName).fp;
    const result = bf.match(parse(record), libraryWithout(sampleName), { can: [] });
    assert.equal(result.decision, "match", sampleName);
    assert.equal(result.best, boardId, sampleName);
  }
});

test("decay on one side only is neutral: the evidence is that of the record without it", () => {
  const sunton = samples(SUNTON), decayedRaw = sunton.find((s) => s.fp.decay).fp, plainSample = parse(sunton.find((s) => !s.fp.decay).fp);
  const decayedRecord = parse(sevenInch), plainRecord = parse(withoutDecay(sevenInch));
  assert.deepEqual(bf.evidence(decayedRecord, plainSample), bf.evidence(plainRecord, plainSample));
  assert.deepEqual(bf.evidence(plainSample, parse(decayedRaw)), bf.evidence(plainSample, parse(withoutDecay(decayedRaw))));
  assert.equal(bf.evidence(decayedRecord, plainSample).decayCompared, false);
});

test("differing float classes cost at most the cap, agreeing decay costs nothing", () => {
  const [a, b, c] = samples("esp32-4848s040c").filter((s) => s.fp.decay).map((s) => parse(s.fp));
  for (const [x, y] of [[a, b], [a, c], [b, c]]) assert.equal(bf.evidence(x, y).decay, 0);
  for (const board of ["nm-epd-420", SUNTON]) {
    const other = parse(samples(board).find((s) => s.fp.decay).fp);
    assert.equal(bf.evidence(a, other).decay, -bf.MODEL.decay.cap, board);
  }
});

test("the pull letter is never compared: a v2 pull class carries no board", () => {
  const [a, b] = samples("esp32-4848s040c").filter((s) => s.fp.decay).map((s) => parse(s.fp));
  const pulled = { ...b, decay: Object.fromEntries(Object.entries(b.decay).map(([g, c]) => [g, (c[0] === "v" ? "b" : "v") + c.slice(1)])) };
  assert.equal(bf.evidence(a, pulled).decay, 0);
  assert.equal(bf.evidence(a, { ...b, decay: Object.fromEntries(Object.entries(b.decay).map(([g, c]) => [g, c[0] + (c[1] === "u" ? "n" : "u") + c[2]])) }).decay, -bf.MODEL.decay.cap);
});

test("decay of two methods costs half a class; the owner's v4 scan against the library, numerically", () => {
  const sunton = parse(samples(SUNTON).find((s) => s.fp.decay).fp), owner = parse(sevenInch);
  const { diff, diff_mixed: mixed, cap } = bf.MODEL.decay;
  assert.equal(owner.decay_raw.method, "reg");
  assert.equal(sunton.decay_raw.method, undefined);
  assert.equal(mixed, Math.trunc(diff / 2));
  assert.equal(bf.evidence(owner, sunton).decay, 0); // its only differing pins (0, 45) are declined in the sample
  for (const [board, name] of [["esp32-4848s040c", "2026-09-19a-decay"], ["nm-epd-420", "2026-09-19-decay"]]) {
    assert.equal(bf.evidence(owner, parse(samples(board).find((s) => s.sample === name).fp)).decay, -cap, board);
  }
  const flip = (record, gpios) => ({ ...record, decay: { ...record.decay, ...Object.fromEntries(gpios.map((g) => [g, record.decay[g][0] + (record.decay[g][1] === "u" ? "n" : "u") + record.decay[g][2]])) } });
  const [g1] = Object.keys(owner.decay).filter((g) => owner.pins[g].c === "F" && sunton.decay[g] && sunton.decay[g][0] !== "d");
  assert.equal(bf.evidence(flip(owner, [g1]), sunton).decay, mixed);
  const same = { ...sunton, decay_raw: { ...sunton.decay_raw, method: "reg" } };
  assert.equal(bf.evidence(flip(owner, [g1]), same).decay, diff);
});

test("a declined pin has no decay to compare", () => {
  const [a, b] = samples("esp32-4848s040c").filter((s) => s.fp.decay).map((s) => parse(s.fp));
  const declined = { ...b, decay: Object.fromEntries(Object.entries(b.decay).map(([g, c]) => [g, "dnn"])) };
  assert.equal(bf.evidence(a, declined).decayCompared, false);
});

test("a best sample without an I2C scan keeps its board's I2C evidence; with no scan anywhere it is unknown, not against", () => {
  const sunton = samples(SUNTON), decayedRaw = sunton.find((s) => s.fp.decay).fp, scannedRaw = sunton.find((s) => s.fp.i2c?.length).fp;
  const record = parse({ ...decayedRaw, i2c: scannedRaw.i2c });
  const result = bf.match(record, libraryWithout("2026-09-18-inv"), { can: [] }).candidates.find((c) => c.board === SUNTON);
  assert.equal(result.sample, "2026-09-20-decay");
  assert.equal(result.terms.i2c, bf.MODEL.i2c.same);
  const alone = structuredClone(libraryJson);
  alone.boards[SUNTON].samples = alone.boards[SUNTON].samples.filter((s) => s.sample === "2026-09-20-decay");
  const only = bf.match(record, bf.loadLibrary(alone).library, { can: [] }).candidates.find((c) => c.board === SUNTON);
  assert.equal(only.terms.i2c, 0);
});
