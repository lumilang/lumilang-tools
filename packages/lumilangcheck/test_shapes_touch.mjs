/* A shapes group that takes touch (display-fleet UI-59): an `on` action, a `drag` along x or about its centre and a
 * `padding` its children are placed inside, so a toggle, a slider or an arc is one widget; a child still takes none.
 * `node packages/lumilangcheck/test_shapes_touch.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const kids = [{ type: "box", width: "100%", height: 14 }, { type: "box", width: 24, height: 24, at: { x: "{v}", y: 50 } }];
const doc = (group) => ({ lumilang: 1, id: "t", root: { type: "box", width: "fill", height: "fill", children: [
  { type: "shapes", id: "g", width: 200, height: 24, children: kids, ...group }] } });
const errors = (d) => check(d, { state: { v: 40, on: 1 } }).filter((f) => f.severity === "error").map((f) => f.message);

assert.deepEqual(errors(doc({ on: { tap: { set: { on: "{on ? 0 : 1}" }, emit: "change" } } })), [], "a tap on the group");
assert.deepEqual(errors(doc({ padding: 12, drag: { x: { set: "v", min: 0, max: 100, step: 1 } }, on: { "drag-end": "change" } })), [],
  "a linear drag on a padded group");
assert.deepEqual(errors(doc({ width: 120, height: 120, drag: { angle: { set: "v", min: 0, max: 100, "min-angle": 135, "max-angle": 405 } } })), [],
  "a polar drag on the group");
assert.ok(errors(doc({ children: [{ type: "box", width: 24, height: 24, on: { tap: { emit: "x" } } }] })).length > 0,
  "a child of the group still takes no action");
assert.ok(errors(doc({ padding: "wide" })).length > 0, "a padding that is not a length is refused");
assert.deepEqual(errors(doc({ width: "{v}%", height: "{v * 1mm}" })), [], "the group's size follows state, as the panel draws it");
console.log("test_shapes_touch: ok");
