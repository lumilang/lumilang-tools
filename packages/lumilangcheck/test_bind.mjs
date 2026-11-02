/* `bind` on a control (display-fleet UI-57, #3866). `node packages/lumilangcheck/test_bind.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";
import { deriveInterface } from "./lumilanginterface.js";

const doc = (node) => ({ lumilang: 1, id: "b", root: { type: "col", children: [node] } });
const errors = (d) => check(d).filter((f) => f.severity === "error").map((f) => `${f.rule}: ${f.message}`);
const BIND = { $: "sp", min: 16, max: 30, step: 0.5 };
const refused = (node, words, why) => assert.ok(errors(doc(node)).some((e) => e.includes(words)), `${why}: ${errors(doc(node))}`);

assert.deepEqual(errors(doc({ type: "slider", bind: BIND })), [], "a slider binds with a fractional step");
assert.deepEqual(errors(doc({ type: "arc", width: 120, height: 120, bind: { $: "sp" } })), [], "an arc binds, 0 to 100 by default");

refused({ type: "slider", bind: BIND, value: { $: "sp" } }, "both `bind` and `value`", "R18: both");
refused({ type: "arc", bind: BIND, value: 3 }, "both `bind` and `value`", "R18: on an arc too");
for (const type of ["bar", "toggle", "label", "box"]) {
  assert.ok(errors(doc({ type, bind: BIND })).some((e) => e.startsWith("schema")), `R21: ${type} takes no bind`);
}
assert.ok(errors(doc({ type: "slider", bind: "sp" })).some((e) => e.startsWith("schema")), "the current wire form is a binding object");
assert.ok(errors(doc({ type: "slider", bind: { ...BIND, ease: { duration: 100 } } })).some((e) => e.startsWith("schema")), "a finger is never eased");
refused({ type: "slider", bind: BIND, on: { change: "x" } }, "also has on.change", "R2: bind reaches nothing outside by itself");
refused({ type: "slider", bind: { $: "sp", min: 30, max: 16 } }, "bind runs from 30 to 16", "a range must run forwards");
refused({ type: "slider", bind: { $: "sp", max: 1, min: 0, step: 2 } }, "larger than its range", "a step inside the range");
refused({ type: "slider", bind: { $: "a_key_of_sixteen" } }, "longer than 15", "a key the local store holds");
refused({ type: "repeat", count: 2, children: [{ type: "slider", bind: BIND }] }, "inside a repeat", "a plain repeat");
const listed = { type: "col", each: { $: "rows" }, children: [{ type: "slider", bind: BIND }] };
refused(listed, "inside an `each` list", "an each row");

const strip = { lumilang: 1, id: "c", components: { strip: { root: { type: "slider", bind: { $: "gain", min: -60, max: 12 } } } },
  root: { type: "row", children: [{ type: "repeat", count: 2, children: [{ type: "strip", id: "ch" }] }] } };
assert.deepEqual(errors(strip), [], "a repeated instance scopes its key");
const keys = deriveInterface(doc({ type: "slider", bind: BIND })).keys;
assert.deepEqual(keys.map((k) => k.key), ["sp"], "the interface names the bound key");
console.log("test_bind: ok");
