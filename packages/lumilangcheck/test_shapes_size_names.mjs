/* A shapes group's binding reads the group's laid-out size as `w` and `h` (UI-31), so a binding of either name is
 * refused, and its safe fix renames it and what reads it. `node test_shapes_size_names.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";
import { applyOperations } from "./fixops.js";
import { EXPR_RULE_NAMES } from "./lumiexpr.js";
import OWN from "./own-names.json" with { type: "json" };

const state = { turn: 10 };
const refused = (doc) => check(doc, { state }).filter((f) => f.severity === "error");
const dial = (binding, rotate) => ({ lumilang: 1, id: "dial", root: { type: "box", children: [{ type: "shapes", width: 100, height: 100, binding, children: [
  { type: "line", points: [[50, 50], [50, 10]], rotate, style: { "stroke-color": "#ffffff", "stroke-width": 2 } }] }] } });

assert.deepEqual(refused(dial({ r: "{min(w, h) / 2}", turned: "{turn}" }, "{turned + r}")), [], "a group's binding reads its size as w and h");

const named = dial({ h: { expr: "turn", ease: {} }, r: "{min(w, 40) / 2}" }, "{h * 2 + r}");
const [finding, ...others] = refused(named);
assert.deepEqual(others, [], "only the binding's name is refused");
assert.match(finding.message, /the binding 'h' has the name of the group's height/);
assert.equal(finding.fix_safe, true, "the rename keeps what the document meant, so it is safe");
const fixed = applyOperations(named, finding.fix_ops);
assert.deepEqual(fixed.root.children[0].binding, { height_value: { expr: "turn", ease: {} }, r: "{min(w, 40) / 2}" },
  "the binding is renamed in its own form; `w` stays the group's width");
assert.equal(fixed.root.children[0].children[0].rotate, "{height_value * 2 + r}", "a shape reading it is renamed");
assert.deepEqual(refused(fixed), [], "the fixed document passes");

const taken = refused(dial({ w: "{turn}", width_value: "{turn}" }, "{w}"))[0];
assert.equal(taken.data.to, "width_value_", "a name the group already binds is not taken");

/* A state key named like a word of the language: the message says to rename the key, and a silent one is named. */
const page = (...children) => ({ lumilang: 1, id: "s", root: { type: "box", width: "fill", height: "fill", children } });
const label = (text) => ({ type: "label", at: [50, 50], font: "title", text });
const said = (node, state) => check(page(node), { state }).filter((f) => f.severity !== "info" && /Rename the state key/.test(f.fix));

for (const word of ["i", "total", "tick", "progress", "mm", "pct", "vw", "vh"]) {
  const [finding] = said(label(`{${word} + 1}`), { [word]: 62 });
  assert.equal(finding?.severity, "error", word);
  assert.match(finding.message, new RegExp(`the state's '${word}' is not read here`));
  assert.match(finding.fix, new RegExp(`'${word}_value'`));
  assert.deepEqual(said(label(`{${word} + 1}`), {}), [], `${word}: without such a key the old advice stands`);
}
const drawing = (node) => ({ type: "shapes", at: [50, 50], width: 200, height: 200, children: [node] });
const hand = (rotate) => drawing({ type: "line", points: [[50, 50], [50, 10]], rotate, "stroke-color": "#ffffff", "stroke-width": 4 });
assert.match(said(hand("{h * 30}"), { h: 3 })[0].message, /state 'h' has the name of the drawing's height/);
assert.deepEqual(said(hand("{hour * 30}"), { hour: 3 }), []);
assert.deepEqual(said(hand("{min(w, h)}"), { h: 3 }), [], "with the width beside it, `h` is the size");
assert.deepEqual(said(label("{h + 1}"), { h: 3 }), [], "outside a drawing `h` is the state's");
const { _: _what, ...own } = OWN, listed = Object.values(own).flat();
assert.equal(new Set(listed).size, listed.length);
for (const word of Object.keys(EXPR_RULE_NAMES)) if (!word.includes(".")) assert.ok(listed.includes(word), `own-names.json names ${word}`);
const tap = (key) => check(page({ type: "box", id: "x", width: 80, height: 80, on: { tap: { set: { [key]: `{${key} + 1}` } } } }), { state: { [key]: 1 } }).some((f) => f.severity === "error");
for (const word of own.unset) assert.ok(tap(word), `a touch can set '${word}': it need not be in own-names.json`);
for (const word of ["value", "level", "name", "color", "w"]) assert.ok(!tap(word), word);
console.log("test_shapes_size_names: ok");
