/* A shapes group's binding reads the group's laid-out size as `w` and `h` (UI-31), so a binding of either name is
 * refused, and its safe fix renames it and what reads it. `node test_shapes_size_names.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";
import { applyOperations } from "./fixops.js";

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
console.log("test_shapes_size_names: ok");
