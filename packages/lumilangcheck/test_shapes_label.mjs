/* A label in a shapes group (display-fleet UI-59): a text the group draws itself, literal or bound, placed by `at`,
 * painted by its class; a size, a pick, an action or a text layout key of its own refused.
 * `node packages/lumilangcheck/test_shapes_label.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const classes = { tag: { font: "caption", color: "accent", opacity: 60 } };
const doc = (kids) => ({ lumilang: 1, id: "t", classes, root: { type: "box", width: "fill", height: "fill", children: [
  { type: "shapes", width: 200, height: 200, binding: { turn: { expr: "v * 3" } }, children: kids }] } });
const errors = (d) => check(d, { state: { v: 4, word: "on" } }).filter((f) => f.severity === "error").map((f) => f.message);
const label = (extra = {}) => ({ type: "label", text: "12", ...extra });

assert.deepEqual(errors(doc([label()])), [], "a literal label");
assert.deepEqual(errors(doc([label({ text: { $: "word" }, class: "tag", at: { radius: 40, angle: { expr: "turn" } }, hidden: { expr: "v > 9" } })])), [],
  "a bound, classed label placed and hidden by expressions");
assert.deepEqual(errors(doc([{ type: "repeat", count: 9, as: "k", children: [label({ at: { radius: 35, angle: { expr: "k * 33.75 + 135" } } })] }])), [],
  "labels in a repeat");
for (const [extra, why] of [[{ width: 40 }, "a size"], [{ text: { $: "v", gt: 2, then: "hi", else: "lo" } }, "a pick"],
  [{ "text-align": "center" }, "an alignment"], [{ on: { tap: { emit: "x" } } }, "an action"], [{ "max-lines": 2 }, "a line count"]]) {
  assert.ok(errors(doc([label(extra)])).length > 0, `a group label with ${why} is refused`);
}
assert.ok(errors(doc([{ type: "label" }])).length > 0, "a group label with no text is refused");
console.log("test_shapes_label: ok");
