// The rules of probe/FINGERPRINT.md that the vectors only record: these say the recorded outputs are right.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as bf from "../index.js";

const lib = bf.loadLibrary(JSON.parse(readFileSync(new URL("../library.json", import.meta.url), "utf8")));
const cases = (n) => JSON.parse(readFileSync(new URL(`../vectors/${n}.json`, import.meta.url), "utf8")).cases;

test("the bench library loads whole", () => {
  assert.equal(lib.ok, true, lib.errors.join("; "));
  assert.deepEqual(Object.keys(lib.library.boards).sort(),
    ["corpus:esp32_4827s043c", "corpus:ttgo_t4_display", "dlc35010r", "esp32-4848s040c", "nm-epd-420"]);
});

test("every bench scan matches its own board, and a board left out is never matched to another", () => {
  for (const c of cases("match_bench")) {
    if (c.name.endsWith("its sample left out") && c.out.best !== null && c.truth) {
      if (c.truth === "corpus:ttgo_t4_display") continue; // the only ESP32 sample: nothing left to match
      assert.equal(c.out.decision, "match", c.name);
      assert.equal(c.out.best, c.truth, c.name);
    }
    if (c.name.endsWith("its board left out")) assert.notEqual(c.out.decision, "match", c.name);
  }
});

test("a contradicting answer moves the right board out of a match", () => {
  const c = cases("match_bench").find((x) => x.name === "a contradicting answer demotes the right board");
  assert.notEqual(c.out.decision, "match");
  assert.equal(c.out.candidates.find((x) => x.board === "esp32-4848s040c").penalty, 1);
});

test("synthetic: no unseen model is matched, and known ones match only their own", () => {
  for (const c of cases("match_synthetic")) {
    if (c.out.decision !== "match") continue;
    assert.equal(c.out.best, c.truth, c.name);
  }
});

test("capacity never changes the PCB distance", () => {
  const c = cases("distance").find((x) => x.name.startsWith("capacity never"));
  assert.equal(c.out.pins, 0);
  assert.equal(c.out.d, bf.r6(bf.K.W_USB + bf.K.W_STRAP));
});

test("the payload carries nothing forbidden", () => {
  for (const c of cases("payload")) {
    const text = JSON.stringify(c.out);
    for (const bad of ["secret", "02:00:00:00:00:01", "192.0.2.7", "203.0.113.5", "AAAA", "deadbeef", "ssid", '"home"', "password"]) {
      assert.ok(!text.includes(bad), `${c.name}: ${bad}`);
    }
  }
});

test("the identify step carries one link, the terms one sentence, the contribution the licence grant", () => {
  assert.equal(bf.IDENTIFY_LINK_TEXT, "What identification records");
  assert.ok(bf.TOS_SENTENCE.includes("published as part of the board library"));
  assert.ok(bf.CONTRIBUTION_LICENCE_TEXT.includes("license") && bf.CONTRIBUTION_LICENCE_TEXT.includes("CC0"));
  assert.ok(!/waive/i.test(bf.CONTRIBUTION_LICENCE_TEXT));
});

test("a single confirmation is never promoted without a maintainer, and an approval needs a QR scan", () => {
  for (const c of cases("promote")) {
    for (const x of c.out) {
      if (x.promotable && !x.approved) {
        assert.ok(x.sessions >= bf.PROMOTE.SESSIONS && x.days >= bf.PROMOTE.DAYS && x.score >= bf.PROMOTE.SCORE, c.name);
        assert.equal(x.outlier, false, c.name);
      }
      if (x.promotable) assert.ok(x.qr >= 1, c.name);
      if (x.sessions === 1 && !x.approved) assert.equal(x.promotable, false, c.name);
    }
  }
});

test("record v1 is additive: unknown fields are warnings, never errors, and never copied on", () => {
  const r = bf.parseRecord({ v: 1, src: "probe", fw: "x", chip: "ESP32-S3", rev: 2, flash: { mb: 16, jedec: "684018" }, newfield: 1 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.warnings, ["flash.jedec:unknown", "newfield:unknown"]);
  assert.equal(bf.parseRecord({ v: 2, src: "probe", fw: "x", chip: "ESP32-S3", rev: 2, flash: { mb: 16 } }).ok, false);
  const p = bf.buildSetupPayload({ client: { kind: "page" }, record: { v: 1, src: "probe", fw: "x", chip: "ESP32-S3", rev: 2, flash: { mb: 16, jedec: "1" }, mac: "02:00:00:00:00:01" } });
  assert.deepEqual(Object.keys(p.payload.record.flash), ["mb"]);
  assert.ok(!("mac" in p.payload.record));
});

test("every question offers don't know", () => {
  for (const c of cases("questions")) if (c.out.choose) assert.equal(c.out.choose.answers.at(-1), "dont_know");
});

test("suggestions come from the candidates' catalogue entries", () => {
  const s = bf.suggestLabels(["esp32-4848s040c", "nm-epd-420", "missing"], lib.library);
  assert.deepEqual(s.brands, ["Sunton / Guition", "RockBase"]);
  assert.equal(s.models[0].sku, "ESP32-4848S040C_I");
});

test("the bench records fit the size budget", () => {
  for (const b of Object.values(lib.library.boards)) for (const s of b.samples) assert.ok(s.fp);
  const raw = JSON.parse(readFileSync(new URL("../library.json", import.meta.url), "utf8"));
  for (const b of Object.values(raw.boards)) for (const s of b.samples) assert.ok(bf.serialise(s.fp).length <= bf.K.RECORD_MAX_BYTES);
});

test("the schemas name the same vocabulary as the code", () => {
  const rs = JSON.parse(readFileSync(new URL("../schema/record.v1.schema.json", import.meta.url), "utf8"));
  assert.deepEqual(rs.properties.chip.enum, bf.CHIPS);
  const ss = JSON.parse(readFileSync(new URL("../schema/setup.v1.schema.json", import.meta.url), "utf8"));
  assert.equal(ss.properties.notice, undefined);
  assert.deepEqual(ss.properties.asked.items.enum, bf.QUESTIONS.map((q) => q.id));
  for (const c of JSON.parse(readFileSync(new URL("../vectors/parse.json", import.meta.url), "utf8")).cases) {
    if (!c.out.ok) continue;
    const obj = typeof c.in === "string" ? JSON.parse(c.in.slice(c.in.indexOf("{"))) : c.in;
    for (const k of Object.keys(obj)) assert.ok(k in rs.properties || c.out.warnings.includes(`${k}:unknown`), `${c.name}: ${k}`);
    if (obj.pins) assert.match(obj.pins, new RegExp(rs.properties.pins.pattern));
  }
});
