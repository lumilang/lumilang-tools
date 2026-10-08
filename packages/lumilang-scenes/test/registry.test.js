import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { check } from "@lumilang/check";
import { dropNotes } from "@lumilang/check/lumilangwalk";
import { formatJson } from "@lumilang/format";
import { stateText } from "../src/common.js";
import { GENERATORS, run } from "../src/registry.js";
import { checkNotes, countNodes } from "../src/notes.js";

const sha = (s) => createHash("sha256").update(s).digest("hex");
const golden = JSON.parse(readFileSync(new URL("./golden.json", import.meta.url), "utf8"));
const doc = (out) => formatJson(JSON.stringify(dropNotes(out.document)));

test("the registry entry has the documented shape", () => {
  for (const g of GENERATORS) {
    assert.match(g.id, /^[a-z][a-z0-9_]*$/);
    assert.equal(typeof g.title, "string");
    assert.equal(typeof g.summary, "string");
    assert.match(g.version, /^\d+\.\d+\.\d+$/);
    assert.equal(typeof g.run, "function");
    assert.equal(g.cost.basis, "counted");
    assert.ok(Array.isArray(g.cost.boards) && g.cost.boards.length);
    assert.ok(g.cost.min_step_ms === null || g.cost.min_step_ms >= 150);
  }
});

test("golden: at default parameters the output with its notes dropped is the committed example, byte for byte", () => {
  for (const g of GENERATORS) {
    const out = g.run();
    assert.equal(sha(doc(out)), golden[g.id].document, `${g.id}.lumi.json`);
    // a document that reads only the panel's globals has no state file, as plan() writes none
    const states = out.state ? { [`${g.id}.state.json`]: sha(stateText(out.state)) } : {};
    for (const [c, s] of Object.entries(out.cases ?? {})) states[`${g.id}-${c}.state.json`] = sha(stateText(s));
    assert.deepEqual(states, golden[g.id].states, `${g.id} state files`);
  }
});

test("cost.nodes is the node count of the dropped-notes document", () => {
  for (const g of GENERATORS) assert.equal(g.cost.nodes, countNodes(dropNotes(g.run().document)), g.id);
});

test("deterministic: the same parameters and seed give the same bytes, twice and across seeds and runs in any order", () => {
  const first = GENERATORS.map((g) => JSON.stringify(g.run({}, { seed: 1 })));
  const again = GENERATORS.slice().reverse().map((g) => JSON.stringify(g.run({}, { seed: 99 }))).reverse();
  assert.deepEqual(first, again);
  // a run changes nothing the next run reads
  for (const g of GENERATORS) assert.equal(JSON.stringify(g.run()), JSON.stringify(g.run()));
});

test("the output is plain JSON: it survives a round trip unchanged", () => {
  for (const g of GENERATORS) {
    const out = g.run();
    assert.deepEqual(JSON.parse(JSON.stringify(out.document)), out.document, g.id);
    assert.deepEqual(JSON.parse(JSON.stringify(out.cases)), out.cases, g.id);
  }
});

test("every node with children carries a one-line _comment; dropNotes leaves no _ key", () => {
  for (const g of GENERATORS) {
    const out = g.run();
    assert.deepEqual(checkNotes(out.document), [], g.id);
    assert.ok(JSON.stringify(out.document).includes('"_comment"'));
    assert.ok(!/"_[a-z]/.test(JSON.stringify(dropNotes(out.document))), g.id);
  }
});

test("lumilangcheck accepts the annotated document, at default parameters and at every parameter's extremes", () => {
  for (const g of GENERATORS) {
    const probes = [{}];
    for (const [name, s] of Object.entries(g.params)) if (s.type === "integer" || s.type === "number") probes.push({ [name]: s.min }, { [name]: s.max });
    for (const p of probes) {
      let out;
      try {
        out = g.run(p);
      } catch (e) {
        assert.equal(e.code, "param_invalid", `${g.id} ${JSON.stringify(p)}: only a cross-parameter refusal may stop an extreme`);
        continue;
      }
      const errors = check(out.document).filter((f) => f.severity === "error");
      assert.deepEqual(errors, [], `${g.id} ${JSON.stringify(p)}`);
    }
  }
});

test("parameters reach the document: a changed value changes the output, a default does not", () => {
  const base = GENERATORS.map((g) => doc(g.run()));
  GENERATORS.forEach((g, i) => {
    assert.equal(doc(g.run(Object.fromEntries(Object.entries(g.params).map(([k, s]) => [k, s.default])))), base[i], `${g.id}: explicit defaults`);
    for (const [name, s] of Object.entries(g.params)) {
      if (s.type !== "integer" && s.type !== "number") continue;
      const other = s.default === s.max ? s.min : s.max;
      let changed;
      try {
        changed = doc(g.run({ [name]: other }));
      } catch (e) {
        continue; // a cross-parameter refusal
      }
      assert.notEqual(changed, base[i], `${g.id}.${name} does nothing`);
    }
  });
});

test("cross-parameter rules refuse with the values named", () => {
  assert.throws(() => run("energy_house", { link_ms: 600, beat_ms: 300 }), /'link_ms' is 600; it must be at least four times 'beat_ms' \(1200\)/);
  assert.throws(() => run("heatpump_house", { target_min: 20, target_max: 20.2, target_step: 0.5 }), /'target_max' \(20\.2\) must be at least one 'target_step'/);
});

test("a changed parameter lands where it should", () => {
  const e = JSON.stringify(run("energy_house", { beat_ms: 300 }).document);
  assert.ok(e.includes("floor(g.uptime / 300)") && !e.includes("floor(g.uptime / 150)"));
  const h = JSON.stringify(run("heatpump_house", { target_min: 10, target_max: 30, target_step: 1 }).document);
  assert.ok(h.includes('"min":10,"max":30,"step":1'));
  const f = JSON.stringify(run("heatpump_house", { fan_ms: 400 }).document);
  assert.ok(f.includes("floor(g.uptime / 400)"));
  const b = JSON.stringify(run("energy_house", { battery_low: 35 }).document);
  assert.ok(b.includes("battery_soc > 35"));
});
