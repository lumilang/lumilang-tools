/* `margin`: where it is refused, the CSS shorthand, and the touch-gap math counting facing margins. `node test_margin.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";
import { applyOperations } from "./fixops.js";
import { touchFaults } from "./touch.js";

const page = (root, extra = {}) => ({ lumilang: 1, id: "t", ...extra, root: { type: "col", width: "fill", height: "fill", children: [root] } });
const label = (text) => ({ type: "label", text });
const rule = (doc, name) => check(doc).filter((finding) => finding.rule === name);

// --- where margin is refused ----------------------------------------------------------------------

assert.equal(rule(page({ type: "row", width: "fill", children: [{ ...label("a"), "margin-left": "1mm" }, label("b")] }), "margin").length, 0, "a margin in a row");
assert.equal(rule(page({ type: "box", width: "fill", height: 40, children: [{ ...label("a"), margin: "1mm" }] }), "margin").length, 1, "a box keeps no room for it");
assert.equal(rule(page({ type: "row", width: "fill", children: [{ type: "box", grow: 1, height: 10, "margin-left": "1mm" }, label("b")] }), "margin").length, 1,
  "along a growing child's main axis");
assert.equal(rule(page({ type: "row", width: "fill", children: [{ type: "box", grow: 1, height: 10, "margin-top": "1mm" }, label("b")] }), "margin").length, 0,
  "across a growing child's main axis");

// A sized spacer and a sized box share one rule; only a spacer with no size along its flow grows.
const inRow = (child) => rule(page({ type: "row", width: "fill", height: 40, children: [child, label("b")] }), "margin").length;
const inCol = (child) => rule(page({ type: "col", width: "fill", height: 40, children: [child, label("b")] }), "margin").length;
assert.equal(inRow({ type: "spacer", "margin-left": "1mm" }), 1, "a spacer with no size grows along its row");
assert.equal(inCol({ type: "spacer", "margin-top": "1mm" }), 1, "and along its col");
assert.equal(inRow({ type: "spacer", grow: 0, "margin-left": "1mm" }), 1, "`grow: 0` does not stop it: the engine grows it anyway");
assert.equal(inRow({ type: "spacer", "margin-top": "1mm" }), 0, "across its row it keeps the margin");
for (const type of ["spacer", "box"]) {
  assert.equal(inRow({ type, width: "5mm", "margin-left": "1mm" }), 0, `a ${type} with a width keeps its margin along a row`);
  assert.equal(inCol({ type, height: "5mm", "margin-top": "1mm" }), 0, `a ${type} with a height keeps its margin along a col`);
  assert.equal(inRow({ type, width: "fill", "margin-left": "1mm" }), 1, `a ${type} that fills its row grows`);
  assert.equal(inRow({ type, width: "5mm", grow: 1, "margin-left": "1mm" }), 1, `a ${type} with \`grow\` grows`);
}
assert.equal(inRow({ type: "spacer", height: "5mm", "margin-left": "1mm" }), 1, "a height does not size a spacer along its row");

// The same rule in every size class: a `when` that sizes a spacer gives it a margin there.
const sized = { type: "spacer", when: { wide: { width: "5mm", "margin-left": "1mm" } } };
assert.equal(inRow(sized), 0, "a spacer sized by the `when` that states its margin keeps it");
assert.equal(inRow({ type: "spacer", "margin-left": "1mm", when: { wide: { width: "5mm" } } }), 1, "with no size it still grows outside that `when`");

// `min-*` and `max-*` take a whole percent, which the engine reads; a fraction it would round is refused.
const limit = (key, value) => check(page({ type: "box", height: 10, [key]: value })).filter((finding) => finding.severity === "error").length;
assert.equal(limit("min-width", "50%"), 0, "a whole percent as a minimum");
assert.equal(limit("max-width", "50%"), 0, "and as a maximum");
assert.equal(limit("min-width", "12.5%"), 1, "a fraction is refused");
assert.equal(limit("gap", "5%"), 1, "and `gap` stays a length");

// A slider, bar, scale or arc left without a size is reported.
const zero = (node) => rule(page({ type: "col", width: "fill", children: [node] }), "zero-size").length;
assert.equal(zero({ type: "slider", value: 1 }), 1, "a slider with no width");
assert.equal(zero({ type: "bar", value: 1, width: "fill" }), 0, "a bar that fills");
assert.equal(zero({ type: "arc", value: 1, width: "9mm" }), 1, "an arc with no height");
// ... and the finding is on the node: the key it lacks is not there to point at.
{
  const [found] = rule(page({ type: "col", width: "fill", children: [{ type: "slider", value: 1 }] }), "zero-size");
  assert.equal(found.path, "root/0/0", "the finding names the node");
  assert.ok(!found.property?.length, "and no property of it");
  assert.equal(found.where, "root/0/0", "so an editor puts it on the node");
}

// --- the CSS shorthand --------------------------------------------------------------------------------

const shorthand = page({ type: "row", width: "fill", children: [{ ...label("a"), margin: "1mm 2mm" }, label("b")] });
const css = check(shorthand).find((finding) => finding.fix_ops && /shorthand/i.test(finding.message ?? ""));
assert.ok(css, "the shorthand is refused with a fix");
assert.deepEqual(applyOperations(shorthand, css.fix_ops).root.children[0].children[0],
  { ...label("a"), "margin-top": "1mm", "margin-right": "2mm", "margin-bottom": "1mm", "margin-left": "2mm" });

// --- the touch gap counts the margins that face each other -----------------------------------------------

const button = (id, extra = {}) => ({ type: "button", id, width: "9mm", height: "9mm", on: { tap: { emit: id } }, ...extra });
const gaps = (kids) => touchFaults({ root: { type: "row", gap: "0.1mm", children: kids } }, null).filter((fault) => fault.rule === "touch-gap");
assert.equal(gaps([button("a"), button("b")]).length, 1, "0.1 mm apart");
assert.equal(gaps([button("a", { "margin-right": "0.1mm" }), button("b")]).length, 0, "0.2 mm apart with the margin");
assert.equal(gaps([button("a", { "margin-left": "0.1mm" }), button("b")]).length, 1, "a margin on the far side spaces nothing");
assert.equal(gaps([button("a", { margin: "0.05mm" }), button("b", { "margin-left": "0.05mm" })]).length, 0, "both facing margins add");

console.log("test_margin: ok");
