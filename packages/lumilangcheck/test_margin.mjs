/* `margin`: where it is refused, the CSS shorthand, and the touch-gap math counting facing margins. `node test_margin.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";
import { applyOperations } from "./fixops.js";
import { touchFaults } from "./touch.js";

const page = (root, extra = {}) => ({ lumilang: 1, id: "t", ...extra, root: { type: "col", width: "fill", height: "fill", children: [root] } });
const label = (text) => ({ type: "label", text });
const rule = (doc, name) => check(doc).filter((finding) => finding.rule === name);

// --- where margin is refused ----------------------------------------------------------------------

assert.equal(rule(page({ type: "row", width: "fill", children: [{ ...label("a"), margin_left: "1mm" }, label("b")] }), "margin").length, 0, "a margin in a row");
assert.equal(rule(page({ type: "box", width: "fill", height: 40, children: [{ ...label("a"), margin: "1mm" }] }), "margin").length, 1, "a box keeps no room for it");
assert.equal(rule(page({ type: "row", width: "fill", children: [{ type: "box", grow: 1, height: 10, margin_left: "1mm" }, label("b")] }), "margin").length, 1,
  "along a growing child's main axis");
assert.equal(rule(page({ type: "row", width: "fill", children: [{ type: "box", grow: 1, height: 10, margin_top: "1mm" }, label("b")] }), "margin").length, 0,
  "across a growing child's main axis");

// --- the CSS shorthand --------------------------------------------------------------------------------

const shorthand = page({ type: "row", width: "fill", children: [{ ...label("a"), margin: "1mm 2mm" }, label("b")] });
const css = check(shorthand).find((finding) => finding.fix_ops && /shorthand/i.test(finding.message ?? ""));
assert.ok(css, "the shorthand is refused with a fix");
assert.deepEqual(applyOperations(shorthand, css.fix_ops).root.children[0].children[0],
  { ...label("a"), margin_top: "1mm", margin_right: "2mm", margin_bottom: "1mm", margin_left: "2mm" });

// --- the touch gap counts the margins that face each other -----------------------------------------------

const button = (id, extra = {}) => ({ type: "button", id, width: "9mm", height: "9mm", on: { tap: { emit: id } }, ...extra });
const gaps = (kids) => touchFaults({ root: { type: "row", gap: "1mm", children: kids } }, null).filter((fault) => fault.rule === "touch-gap");
assert.equal(gaps([button("a"), button("b")]).length, 1, "1 mm apart");
assert.equal(gaps([button("a", { margin_right: "1mm" }), button("b")]).length, 0, "2 mm apart with the margin");
assert.equal(gaps([button("a", { margin_left: "1mm" }), button("b")]).length, 1, "a margin on the far side spaces nothing");
assert.equal(gaps([button("a", { margin: "0.5mm" }), button("b", { margin_left: "0.5mm" })]).length, 0, "both facing margins add");

console.log("test_margin: ok");
