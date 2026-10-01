import assert from "node:assert/strict";
import { test } from "node:test";
import { GENERATORS, find, run } from "../src/registry.js";
import { ParamError, resolveCtx, resolveParams, schemaProblems } from "../src/params.js";

const schema = {
  n: { type: "integer", min: 2, max: 9, default: 3, unit: "ms", description: "a count" },
  x: { type: "number", min: 0.5, max: 1.5, default: 1, description: "a size" },
  on: { type: "boolean", default: false, description: "a switch" },
  mode: { type: "enum", enum: ["a", "b"], default: "a", description: "a pick" },
  label: { type: "string", maxLength: 4, default: "ab", description: "a name" },
};

test("defaults fill in and the resolved set is complete", () => {
  assert.deepEqual(resolveParams("t", schema, {}), { n: 3, x: 1, on: false, mode: "a", label: "ab" });
  assert.deepEqual(resolveParams("t", schema, undefined), { n: 3, x: 1, on: false, mode: "a", label: "ab" });
});

test("a value out of range is refused with the range named, never clamped", () => {
  for (const [name, v] of [["n", 1], ["n", 10], ["x", 0.4], ["x", 1.6], ["n", -5]]) {
    assert.throws(() => resolveParams("t", schema, { [name]: v }), (e) => e instanceof ParamError && e.code === "param_invalid" && e.param === name && /the range is/.test(e.message) && e.message.includes(String(v)));
  }
  assert.deepEqual(resolveParams("t", schema, { n: 2 }).n, 2);
  assert.deepEqual(resolveParams("t", schema, { n: 9 }).n, 9);
  assert.throws(() => resolveParams("t", schema, { n: 1 }), /'n' is 1; the range is 2..9 ms\. Use a value in range; nothing is clamped\./);
});

test("wrong types, non-finite numbers, long strings, unknown enum values and unknown names are refused", () => {
  for (const bad of [{ n: 2.5 }, { n: "3" }, { x: NaN }, { x: Infinity }, { on: 1 }, { mode: "c" }, { label: "abcde" }, { label: 5 }]) {
    assert.throws(() => resolveParams("t", schema, bad), (e) => e.code === "param_invalid", JSON.stringify(bad));
  }
  assert.throws(() => resolveParams("t", schema, { nope: 1 }), (e) => e.code === "param_unknown" && /Parameters: n, x, on, mode, label/.test(e.message));
  assert.throws(() => resolveParams("t", schema, []), (e) => e.code === "param_invalid");
  assert.throws(() => resolveParams("t", schema, null), (e) => e.code === "param_invalid");
});

test("ctx wants a uint32 seed", () => {
  assert.deepEqual(resolveCtx(undefined), { seed: 0 });
  assert.deepEqual(resolveCtx({ seed: 4294967295 }), { seed: 4294967295 });
  for (const bad of [{ seed: -1 }, { seed: 1.5 }, { seed: 4294967296 }, {}, null, { seed: "1" }]) assert.throws(() => resolveCtx(bad), (e) => e.code === "ctx_invalid");
});

test("a schema without both bounds, or whose default is out of range, is found", () => {
  assert.match(schemaProblems({ n: { type: "integer", default: 1, description: "d" } }).join(), /needs min and max/);
  assert.match(schemaProblems({ n: { type: "integer", min: 1, max: 2, default: 5, description: "d" } }).join(), /default is refused/);
  assert.match(schemaProblems({ Bad: { type: "boolean", default: true, description: "d" } }).join(), /name must match/);
  assert.deepEqual(schemaProblems(schema), []);
});

test("every registered generator: sound schema, every number bounded, defaults accepted", () => {
  assert.ok(GENERATORS.length >= 2);
  for (const g of GENERATORS) {
    assert.deepEqual(schemaProblems(g.params), [], g.id);
    for (const [name, s] of Object.entries(g.params)) {
      if (s.type === "integer" || s.type === "number") assert.ok(Number.isFinite(s.min) && Number.isFinite(s.max), `${g.id}.${name}`);
      if (/_ms$/.test(name)) assert.ok(s.min >= 150, `${g.id}.${name}: a step under 150 ms is refused (the panel redraws every frame below it)`);
    }
  }
});

test("every bound is enforced end to end: one below min and one above max are refused for every parameter", () => {
  for (const g of GENERATORS) {
    for (const [name, s] of Object.entries(g.params)) {
      if (s.type !== "integer" && s.type !== "number") continue;
      const step = s.type === "integer" ? 1 : 0.1;
      for (const v of [s.min - step, s.max + step]) {
        assert.throws(() => run(g.id, { [name]: v }), (e) => e instanceof ParamError && e.code === "param_invalid" && e.param === name, `${g.id}.${name}=${v}`);
      }
    }
  }
});

test("an unknown generator is named with the list", () => {
  assert.throws(() => run("nope"), (e) => e.code === "param_invalid" && /Generators: energy_house, heatpump_house/.test(e.message));
  assert.equal(find("nope"), undefined);
});
