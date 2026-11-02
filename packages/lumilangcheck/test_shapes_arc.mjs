/* An arc in a shapes group (display-fleet UI-59): stroked by the group with lv_draw_arc, `from` and `to` literal or
 * bound, its stroke from arc-color / arc-width; an arced slider is a group with a polar drag, two arcs and a knob.
 * `node packages/lumilangcheck/test_shapes_arc.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const classes = { track: { "arc-color": "surface-3", "arc-width": 24 }, lit: { "arc-color": "accent", "arc-width": 24 },
  knob: { "background-color": "fg", "border-radius": 12 } };
const doc = (kids, group = {}) => ({ lumilang: 1, id: "t", classes, root: { type: "box", width: "fill", height: "fill", children: [
  { type: "shapes", id: "dial", width: 200, height: 200, binding: { val: { $: "v", ease: "follow" } }, children: kids, ...group }] } });
const errors = (d) => check(d, { state: { v: 40 } }).filter((f) => f.severity === "error").map((f) => f.message);
const arc = (extra = {}) => ({ type: "arc", class: "track", from: 135, to: 45, ...extra });

assert.deepEqual(errors(doc([arc()])), [], "a literal arc");
assert.deepEqual(errors(doc([arc(), arc({ class: "lit", to: { expr: "135 + val * 2.7" }, hidden: { expr: "val < 1" } }),
  { type: "box", class: "knob", width: 25, height: 25, at: { radius: 44, angle: { expr: "135 + val * 2.7" } } }],
  { drag: { angle: { set: "v", min: 0, max: 100, step: 1, "min-angle": 135, "max-angle": 45 } } })), [], "an arced slider");
assert.deepEqual(errors(doc([arc({ style: { "arc-width": 8, opacity: 50 }, width: "50%", height: "50%", at: [25, 25] })])), [],
  "an arc in a quarter of the group, its stroke inline");
for (const [extra, why] of [[{ to: undefined }, "no end"], [{ points: [[0, 0], [1, 1]] }, "points"],
  [{ on: { tap: { emit: "x" } } }, "an action"], [{ rotate: 30 }, "a rotate"], [{ from: "north" }, "a word for an angle"]]) {
  const a = arc(extra);
  for (const k of Object.keys(a)) if (a[k] === undefined) delete a[k];
  assert.ok(errors(doc([a])).length > 0, `an arc with ${why} is refused`);
}
console.log("test_shapes_arc: ok");
