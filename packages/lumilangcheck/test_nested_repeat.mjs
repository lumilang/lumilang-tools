/* A repeat nested one level in a shapes group (display-fleet UI-59). `node packages/lumilangcheck/test_nested_repeat.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const cell = (extra = {}) => ({ type: "box", class: "dot", width: "6%", height: "6%",
  at: { x: { expr: "(i + 0.5) * 100 / total" }, y: { expr: "(row + 0.5) * 100 / row_total" } }, ...extra });
const inner = (kids = [cell()], extra = {}) => ({ type: "repeat", count: 4, children: kids, ...extra });
const outer = (kids = [inner()], extra = {}) => ({ type: "repeat", count: 4, as: "row", children: kids, ...extra });
const doc = (kids, group = {}) => ({ lumilang: 1, id: "t", classes: { dot: { background_color: "#ffffff" } },
  root: { type: "box", id: "r", width: "fill", height: "fill", children: [
    { type: "shapes", id: "g", width: "100%", height: "100%", children: kids, ...group }] } });
const errors = (d, state) => check(d, state ? { state } : {}).filter((f) => f.severity === "error").map((f) => f.message);
const refused = (d, pattern) => assert.ok(errors(d).some((m) => pattern.test(m)), `refused ${pattern}: ${errors(d).join(" | ")}`);

// A grid: clean, `row` and `row_total` are no state keys, and the cost per state change is noted once.
assert.deepEqual(errors(doc([outer()]), {}), []);
const notes = check(doc([outer()])).filter((f) => f.rule === "repeat" && f.severity === "info");
assert.equal(notes.length, 1);
assert.equal(notes[0].path, "root/0/0");
assert.match(notes[0].message, /\+14\.8% Ir nested and \+4\.2% as flat repeats .* flat repeats are cheaper per state change$/);
assert.equal(check(doc([inner()])).filter((f) => f.rule === "repeat").length, 0, "a flat repeat is not noted");
assert.deepEqual(errors(doc([inner([cell()], { as: "col" })])), [], "`as` on a flat repeat in a group");

// Refusals.
refused(doc([outer([outer()])]), /^a repeat nests one level deep in a shapes group: the panel does not draw this one \(F112\)$/);
refused(doc([{ type: "repeat", count: 4, children: [inner()] }]), /^a repeat holding a repeat names its index with `as`/);
refused(doc([outer([inner()], { binding: { v: { $: "vs" } } })]), /^a repeat holding a repeat takes no `binding`/);
refused(doc([outer([inner([cell()], { as: "col" })])]), /^`as` names an outer repeat's index; an inner repeat's is `i`$/);
refused(doc([outer([inner()], { as: "i" })]), /^`as` 'i' is a name the grammar or a `binding` already gives a value$/);
refused(doc([outer()], { binding: { row: { $: "r" } } }), /^`as` 'row' is a name the grammar/);
refused(doc([outer([inner([cell()], { binding: { row: { $: "r" } } })])]), /^`as` 'row' is a name the grammar/);
refused(doc([outer([inner([cell({ width: { expr: "w", ease: "follow" } })])])]), /^nothing under a nested repeat eases/);
refused({ lumilang: 1, id: "w", root: { type: "box", id: "r", width: "fill", height: "fill", children: [
  { type: "repeat", count: 2, children: [{ type: "col", children: [{ type: "repeat", count: 2, children: [{ type: "box" }] }] }] }] } },
/^a repeat nested inside another repeat outside a shapes group is refused$/);

// Nested instances count against the group's 1024 as the panel's shapes_count() counts them.
const full = [outer([inner(Array.from({ length: 4 }, () => cell()), { count: 16 })], { count: 16 })];
assert.deepEqual(errors(doc(full)), []);
refused(doc([...full, cell({ at: [50, 50] })]), /^a shapes group of 1025 shapes \(0 points, repeats expanded\) is past the device's limit of 1024/);
// A shape past 255 repeat entries would lose its outer index (F113): 16 rows of 16 inner repeats is 256.
const wide = (n) => [outer(Array.from({ length: n }, () => inner([cell()], { count: 1 })), { count: 16 })];
assert.deepEqual(errors(doc(wide(15))), []);
refused(doc(wide(16)), /^a shapes group of 256 repeat instances is past the device's limit of 255 - the panel draws none of it \(F113\)$/);
console.log("test_nested_repeat: ok");
