/* A shapes group inside a repeat (display-fleet UI-59): clean, with the repeat's names read by the group's own shapes
 * and a repeat or `binding` that reads them refused. `node packages/lumilangcheck/test_shapes_in_repeat.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const dot = (extra = {}) => ({ type: "box", class: "dot", at: [50, 50], width: "6%", height: "6%", ...extra });
const group = (kids, extra = {}) => ({ type: "shapes", width: "100%", height: "100%", hidden: { expr: "code != 1" }, children: kids, ...extra });
const doc = (g) => ({ lumilang: 1, id: "t", classes: { dot: { "background-color": "#ffffff" } }, root: { type: "row", width: "fill", height: "fill", children: [
  { type: "repeat", count: 5, binding: { code: { $: "codes" } }, children: [{ type: "box", width: "fill", height: "fill", children: [g] }] }] } });
const errors = (d) => check(d, { state: { codes: [1, 2, 3, 4, 5], n: 1 } }).filter((f) => f.severity === "error").map((f) => f.message);
const refused = (d, pattern) => assert.ok(errors(d).some((m) => pattern.test(m)), `refused ${pattern}: ${errors(d).join(" | ")}`);

assert.deepEqual(errors(doc(group([dot({ hidden: { expr: "code != 2" } }), dot({ hidden: { $: "code", ne: 3 } })]))), [], "a shape reads the copy's name");
assert.deepEqual(errors(doc(group([{ type: "repeat", count: 3, children: [dot({ hidden: { expr: "i > 0" } })] }]))), [], "an inner repeat reads its own index");
assert.deepEqual(errors(doc(group([{ type: "repeat", count: 3, binding: { c: { $: "codes" } }, children: [dot({ hidden: { expr: "c != 2" } })] }]))), [],
  "an inner repeat binds its own array");
assert.deepEqual(errors(doc(group([dot()], { binding: { v: { expr: "n * 2" } } }))).filter((m) => /'n'/.test(m)), [], "a binding reads state");

refused(doc(group([{ type: "repeat", count: 3, children: [dot({ hidden: { expr: "code != 2 + i" } })] }])),
  /^this repeat in the group reads 'code', which the repeat around the group binds: /);
refused(doc(group([{ type: "repeat", count: 3, children: [dot({ hidden: { $: "code", ne: 2 } })] }])), /^this repeat in the group reads 'code'/);
refused(doc(group([dot()], { binding: { v: { expr: "code * 2" } } })), /^this group's `binding` reads 'code'/);
assert.deepEqual(errors(doc(group([{ type: "repeat", count: 3, binding: { code: { $: "codes" } }, children: [dot({ hidden: { expr: "code != 2" } })] }]))), [],
  "an inner repeat that binds the name itself reads its own");

// An `each` row builds apart from the group's update: still refused.
refused({ lumilang: 1, id: "t", classes: { dot: { "background-color": "#ffffff" } }, root: { type: "col", children: [
  { type: "col", each: { $: "rows", limit: 4 }, children: [group([dot()])] }] } }, /^this shapes group is inside an `each` list: /);
console.log("test_shapes_in_repeat: ok");
