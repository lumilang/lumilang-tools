// The rules of probe/FINGERPRINT.md that the vectors only record: these say the recorded outputs are right.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as bf from "../index.js";

const lib = bf.loadLibrary(JSON.parse(readFileSync(new URL("../library.json", import.meta.url), "utf8")));
const cases = (n) => JSON.parse(readFileSync(new URL(`../vectors/${n}.json`, import.meta.url), "utf8")).cases;

test("the bench library loads whole", () => {
  assert.equal(lib.ok, true, lib.errors.join("; "));
  const files = readdirSync(new URL("../library/samples/", import.meta.url)).filter((name) => name.endsWith(".json"));
  assert.deepEqual(Object.keys(lib.library.boards).sort(), [...new Set(files.map((name) => name.split("--")[0].replace(/^corpus_/, "corpus:")))].sort());
});

test("every bench scan matches its own board, and a board left out is never matched to another", () => {
  for (const c of cases("match_bench")) {
    if (c.name.endsWith("its sample left out") && c.out.best !== null && c.truth) {
      if (c.truth === "corpus:ttgo_t4_display") continue; // the only ESP32 sample: nothing left to match
      if (lib.library.boards[c.truth].samples.length < 2) continue; // a board of one sample has none left
      assert.equal(c.out.decision, "match", c.name);
      assert.equal(c.out.best, c.truth, c.name);
    }
    if (c.name.endsWith("its board left out")) assert.notEqual(c.out.decision, "match", c.name);
  }
});

test("an answer adds exactly its likelihood ratio to a board, and a contradiction lowers it", () => {
  const all = cases("match_bench");
  const base = all.find((x) => x.name === "bench esp32-4848s040c 2026-09-18a-inv, its sample left out");
  const contra = all.find((x) => x.name === "a contradicting answer demotes the right board");
  const attrs = lib.library.catalogue["esp32-4848s040c"].attrs;
  const L = (c) => c.out.candidates.find((x) => x.board === "esp32-4848s040c").L;
  const w = bf.answerEvidence("shape", "round", attrs);
  assert.ok(w < 0);
  assert.equal(L(contra), L(base) + w);
});

// Two boards with identical wiring (a glass-size group, DETECTION-STRATEGY §4) that only the diagonal tells apart.
function twins() {
  const raw = JSON.parse(readFileSync(new URL("../library.json", import.meta.url), "utf8"));
  const s = raw.boards["esp32-4848s040c"].samples[0];
  const attrs = (d) => ({ shape: "rect", tech: "colour", diag_in: d, touch: true, res: "800x480" });
  return {
    record: bf.parseRecord(raw.boards["esp32-4848s040c"].samples[1].fp).record,
    library: bf.loadLibrary({
      format: "board-fingerprint-library", v: 1, version: "twins",
      boards: { "corpus:a43": { samples: [{ ...s, unit: "u1" }] }, "corpus:b70": { samples: [{ ...s, unit: "u1" }] } },
      catalogue: [{ id: "corpus:a43", chip: "ESP32-S3", attrs: attrs(4.3) }, { id: "corpus:b70", chip: "ESP32-S3", attrs: attrs(7.0) }],
    }).library,
  };
}

test("glass-size twins are ambiguous, the diagonal is the question asked, and its answer decides", () => {
  const { record, library } = twins();
  const r = bf.match(record, library, { can: [] });
  assert.equal(r.decision, "ambiguous");
  assert.deepEqual(r.group, ["corpus:a43", "corpus:b70"]);
  assert.equal(r.question.id, "diagonal");
  const a = bf.match(record, library, { can: [], answers: { diagonal: "6to8" } });
  assert.equal(a.decision, "match");
  assert.equal(a.best, "corpus:b70");
  const dk = bf.match(record, library, { can: [], answers: { diagonal: "dont_know" } });
  assert.equal(dk.decision, "ambiguous");
});

test("the embedded model is model/model.json, and every weight is an integer", () => {
  const m = JSON.parse(readFileSync(new URL("../model/model.json", import.meta.url), "utf8")).model;
  assert.deepEqual(JSON.parse(JSON.stringify(bf.MODEL)), m);
  const ints = (x) => (typeof x === "number" ? true : Array.isArray(x) ? x.every(ints) : Object.values(x).every(ints));
  for (const k of ["pins", "mv", "decay", "i2c", "usb", "strap", "thresholds"]) {
    const v = { ...m[k] };
    if (k === "thresholds") delete v.MIN_LOADED;
    assert.ok(ints(v) && JSON.stringify(v).match(/\d\.\d/) === null, k);
  }
});

test("capacity never changes the evidence", () => {
  const raw = JSON.parse(readFileSync(new URL("../library.json", import.meta.url), "utf8"));
  const a = raw.boards["esp32-4848s040c"].samples[0].fp;
  const b = { ...a, flash: { mb: 4, mfr: "c8", dev: null }, psram: { mb: 2, mode: "quad", vid: null, src: "efuse" } };
  const x = bf.parseRecord(a).record, y = bf.parseRecord(b).record, s = bf.parseRecord(raw.boards["esp32-4848s040c"].samples[1].fp).record;
  assert.deepEqual(bf.evidence(x, s), bf.evidence(y, s));
  assert.equal(bf.variant(y, s), "other");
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
  assert.ok(bf.CONTRIBUTION_LICENCE_TEXT.includes("CC0 1.0") && bf.CONTRIBUTION_LICENCE_TEXT.includes("deleted afterwards"));
  assert.ok(!/operator|waive/i.test(bf.CONTRIBUTION_LICENCE_TEXT));
});

test("a single confirmation is never promoted without a maintainer, and an approval needs a glass keep or a QR scan", () => {
  for (const c of cases("promote")) {
    for (const x of c.out) {
      if (x.promotable && !x.approved) {
        assert.ok(x.sessions >= bf.PROMOTE.SESSIONS && x.days >= bf.PROMOTE.DAYS && x.score >= bf.PROMOTE.SCORE, c.name);
        assert.equal(x.outlier, false, c.name);
      }
      if (x.promotable) assert.ok(x.glass + x.qr >= 1, c.name);
      if (x.sessions === 1 && !x.approved) assert.equal(x.promotable, false, c.name);
    }
  }
});

test("a record is additive within its version: unknown fields are warnings, never errors, and never copied on", () => {
  const r = bf.parseRecord({ v: 2, src: "probe", fw: "x", chip: "ESP32-S3", rev: 2, flash: { mb: 16, jedec: "684018" }, newfield: 1 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.warnings, ["flash.jedec:unknown", "newfield:unknown"]);
  for (const v of [1, 5]) assert.deepEqual(bf.parseRecord({ v, src: "probe", fw: "x", chip: "ESP32-S3", rev: 2, flash: { mb: 16 } }).errors, ["v:version"]);
  const p = bf.buildSetupPayload({ client: { kind: "page" }, record: { v: 2, src: "probe", fw: "x", chip: "ESP32-S3", rev: 2, flash: { mb: 16, jedec: "1" }, mac: "02:00:00:00:00:01" } });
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
  const schemas = Object.fromEntries(bf.RECORD_VERSIONS.map((v) => [v, JSON.parse(readFileSync(new URL(`../schema/record.v${v}.schema.json`, import.meta.url), "utf8"))]));
  for (const rs of Object.values(schemas)) assert.deepEqual(rs.properties.chip.enum, bf.CHIPS);
  const ss = JSON.parse(readFileSync(new URL("../schema/setup.v1.schema.json", import.meta.url), "utf8"));
  assert.equal(ss.properties.notice, undefined);
  assert.deepEqual(ss.properties.asked.items.enum, bf.QUESTIONS.map((q) => q.id));
  for (const c of JSON.parse(readFileSync(new URL("../vectors/parse.json", import.meta.url), "utf8")).cases) {
    if (!c.out.ok) continue;
    const obj = typeof c.in === "string" ? JSON.parse(c.in.slice(c.in.indexOf("{"))) : c.in;
    const rs = schemas[obj.v];
    for (const k of Object.keys(obj)) assert.ok(k in rs.properties || c.out.warnings.includes(`${k}:unknown`), `${c.name}: ${k}`);
    if (obj.pins) assert.match(obj.pins, new RegExp(rs.properties.pins.pattern));
    if (obj.decay && typeof obj.decay === "object") assert.match(obj.decay.pins, new RegExp(rs.properties.decay.properties.pins.pattern), c.name);
  }
});

test("a transcript keeps every line outside the credential rule, in order, and stops at the byte bound", () => {
  const text = ["a", "setup ssid=x pass=y", "b", "c"].join("\n");
  const s = bf.sessionFromTranscript(text);
  assert.deepEqual(s.log, ["a", "b", "c"]);
  assert.equal(s.dropped, 1);
  const cut = bf.sessionFromTranscript(text, { maxBytes: 4 });
  assert.deepEqual([cut.log, cut.truncated], [["a", "b"], true]);
});

test("scans rederive the recorded classes, and read as the quick sweep they agree with the full one (m as n) on 97%", () => {
  const dir = new URL("../library/samples/", import.meta.url);
  let n = 0, agree = 0;
  for (const f of readdirSync(dir)) {
    const s = JSON.parse(readFileSync(new URL(f, dir), "utf8"));
    for (const sc of Object.values(s.scan || {})) {
      const full = bf.deriveDecay(sc, s.fp.chip);
      assert.deepEqual(full, bf.decayClasses(s.fp.decay, s.fp.chip), f);
      assert.deepEqual(Object.fromEntries(Object.entries(bf.parseDecayPins(s.fp.decay.pins)).map(([g, p]) => [g, p.c])), full, f);
      const quick = bf.deriveDecay(sc, s.fp.chip, { capUs: 1000, trials: 1, skipHeld: true });
      const folded = bf.foldDecay(full);
      for (const [g, c] of Object.entries(quick)) {
        n++;
        if (folded[g] === c) agree++;
      }
    }
  }
  assert.ok(n >= 100);
  assert.ok(agree / n >= 0.97, `${agree}/${n}`);
});
