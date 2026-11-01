/* A repeat nested one level in a shapes group (display-fleet UI-59). `node packages/lumilangcheck/test_nested_repeat.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const cell = (extra = {}) => ({ type: "box", class: "dot", width: "6%", height: "6%",
  at: { x: { expr: "(i + 0.5) * 100 / total" }, y: { expr: "(row + 0.5) * 100 / row_total" } }, ...extra });
const inner = (kids = [cell()], extra = {}) => ({ type: "repeat", count: 4, children: kids, ...extra });
const outer = (kids = [inner()], extra = {}) => ({ type: "repeat", count: 4, as: "row", children: kids, ...extra });
const doc = (kids, group = {}) => ({ lumilang: 1, id: "t", classes: { dot: { "background-color": "#ffffff" } },
  root: { type: "box", id: "r", width: "fill", height: "fill", children: [
    { type: "shapes", id: "g", width: "100%", height: "100%", children: kids, ...group }] } });
const errors = (d, state) => check(d, state ? { state } : {}).filter((f) => f.severity === "error").map((f) => f.message);
const refused = (d, pattern) => assert.ok(errors(d).some((m) => pattern.test(m)), `refused ${pattern}: ${errors(d).join(" | ")}`);

// A grid: clean, `row` and `row_total` are no state keys, and the cost per state change is noted once.
assert.deepEqual(errors(doc([outer()]), {}), []);
const notes = check(doc([outer()])).filter((f) => f.rule === "repeat" && f.severity === "info");
assert.equal(notes.length, 1);
assert.equal(notes[0].path, "root/0/0");
assert.match(notes[0].message, /^this repeat holds a repeat: each state change redraws it about 10% slower than flat repeats, for about 4 KB less memory$/);
assert.equal(check(doc([inner()])).filter((f) => f.rule === "repeat").length, 0, "a flat repeat is not noted");
assert.deepEqual(errors(doc([inner([cell()], { as: "col" })])), [], "`as` on a flat repeat in a group");

// Refusals.
refused(doc([outer([outer()])]), /^this repeat is two levels deep in a shapes group: /);
refused(doc([{ type: "repeat", count: 4, children: [inner()] }]), /^this repeat holds a repeat and has no `as`/);
refused(doc([outer([inner()], { binding: { v: { $: "vs" } } })]), /^this repeat holds a repeat and has a `binding`/);
refused(doc([outer([inner([cell()], { as: "col" })])]), /^an inner repeat has `as`: /);
refused(doc([outer([inner()], { as: "i" })]), /^`as` 'i' is already a name in this expression's scope: /);
refused(doc([outer()], { binding: { row: { $: "r" } } }), /^`as` 'row' is already a name/);
refused(doc([outer([inner([cell()], { binding: { row: { $: "r" } } })])]), /^`as` 'row' is already a name/);
refused(doc([outer([inner([cell({ width: { expr: "w", ease: "follow" } })])])]), /^something under a nested repeat has `ease`/);
refused({ lumilang: 1, id: "w", root: { type: "box", id: "r", width: "fill", height: "fill", children: [
  { type: "repeat", count: 2, children: [{ type: "col", children: [{ type: "repeat", count: 2, children: [{ type: "box" }] }] }] }] } },
/^this repeat is inside another repeat, outside a shapes group: /);

// Nested instances count against the group's 1024 as the panel's shapes_count() counts them.
const full = [outer([inner(Array.from({ length: 4 }, () => cell()), { count: 16 })], { count: 16 })];
assert.deepEqual(errors(doc(full)), []);
refused(doc([...full, cell({ at: [50, 50] })]), /^this group draws 1025 shapes, past the panel's 1024/);
// A shape past 255 repeat entries would lose its outer index (F113): 16 rows of 16 inner repeats is 256.
const wide = (n) => [outer(Array.from({ length: n }, () => inner([cell()], { count: 1 })), { count: 16 })];
assert.deepEqual(errors(doc(wide(15))), []);
refused(doc(wide(16)), /^this group's repeats make 256 copies, past the panel's 255: the panel draws none of it$/);
// The schema's own ceiling on one repeat's own count, restated: 0 to 255 inclusive, same as a flat repeat.
const single = (count) => doc([{ type: "repeat", count, children: [cell()] }]);
assert.deepEqual(errors(single(255)), []);
refused(single(256), /^256 is above the greatest value, 255: /);

// Inside a component, `as` and `<as>_total` stay the repeat's own, not the instance's state keys (#3187).
const burst = (expr, params = {}) => ({ lumilang: 1, id: "as_scope",
  components: { burst: { params, root: { type: "box", children: [{ type: "shapes", width: "100%", height: "100%", children: [
    { type: "repeat", count: 2, as: "k", children: [{ type: "repeat", count: 2, children: [
      { type: "polygon", points: [[50, 50], [49, 3], [51, 3]], rotate: { expr } }] }] }] }] } } },
  root: { type: "box", width: "fill", height: "fill", children: [{ type: "burst", id: "b", width: "100%", height: "100%" }] } });
assert.deepEqual(errors(burst("(k * 2 + i) * 90"), {}), [], "the issue's repro, with a state");
assert.deepEqual(errors(burst("(k * 2 + i) * 90")), [], "the issue's repro, without one");
assert.deepEqual(errors(burst("k * 90 / k_total"), {}), [], "`<as>_total` in a component");
assert.deepEqual(errors(burst("k * 90", { k: 3 }), {}), [], "`as` hides a param of its name, as the panel's outer_name() does");
assert.deepEqual(errors(burst("(k + v) * 90"), {}), ["'rotate' reads 'b.v', which the state does not declare: the document is refused"], "a state key beside it is still the instance's");
assert.deepEqual(errors(burst("(k + v) * 90"), { "b.v": 1 }), []);

console.log("test_nested_repeat: ok");
