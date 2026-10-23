/* Inside `points`, `i` and `total` are the point's own (display-fleet UI-43): a written-out point reading either in a
 * repeat gets the same number in every copy, and is warned. `node packages/lumilangcheck/test_point_index.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const triangle = (step) => ({ type: "polygon", class: "dot",
  points: [[{ expr: `5 + ${step} * 25` }, 20], [{ expr: `20 + ${step} * 25` }, 20], [{ expr: `12 + ${step} * 25` }, 80]] });
const group = (kids) => ({ lumilang: 1, id: "t", classes: { dot: { background_color: "#ffffff" } },
  root: { type: "box", id: "r", width: "fill", height: "fill", children: [{ type: "shapes", id: "g", width: "100%", height: "100%", children: kids }] } });
const warned = (document) => check(document, { state: {} }).filter((finding) => finding.rule === "point-index");
const errors = (document) => check(document, { state: {} }).filter((finding) => finding.severity === "error").map((finding) => finding.message);

// The trap: a repeat of triangles stepped by `i` draws one triangle, its points at 0, 1 and 2 times the step.
const trap = group([{ type: "repeat", count: 4, children: [triangle("i")] }]);
assert.deepEqual(errors(trap), []);
const warnings = warned(trap);
assert.equal(warnings.length, 3);
assert.deepEqual(warnings.map((finding) => finding.severity), ["warning", "warning", "warning"]);
assert.deepEqual(warnings.map((finding) => finding.where), ["root/0/0/0.points[0].x", "root/0/0/0.points[1].x", "root/0/0/0.points[2].x"]);
assert.equal(warnings[1].message, "this point reads 'i', its own index, not the repeat's: every copy gets 1 here");
assert.equal(warnings[0].fix, "Name the repeat's index with `as`, and read that name here");
assert.deepEqual(warnings[0].property, ["points", 0, 0]);
assert.deepEqual(warnings[0].token, { at: 4, end: 5 });
assert.equal(warnings[0].ref, "UI-43");

// With `as`, the fix names it; `total` is the points' count, and its fix names `<as>_total`.
const named = warned(group([{ type: "repeat", count: 4, as: "k", children: [
  { type: "polygon", class: "dot", points: [[{ expr: "i * 25" }, 20], [{ expr: "5 + total" }, 20], { repeat: { count: 2, x: { expr: "50" }, y: { expr: "50" } } }] }] }]));
assert.deepEqual(named.map((finding) => [finding.message, finding.fix]), [
  ["this point reads 'i', its own index, not the repeat's: every copy gets 0 here", "Read the repeat's index as 'k' here instead"],
  ["this point reads 'total', the number of points, not the repeat's: every copy gets 4 here", "Read the repeat's count as 'k_total' here instead"]]);

// The real fix is clean: the outer repeat's `as` reaches its shapes' points.
assert.deepEqual(warned(group([{ type: "repeat", count: 4, as: "k", children: [triangle("k")] }])), []);
// A repeat block's `i` is its own run's index, as meant; one of count 1 is a written-out point.
const block = (count) => group([{ type: "repeat", count: 4, as: "k", children: [{ type: "line", class: "dot",
  points: [[0, 0], { repeat: { count, x: { expr: "i * 10" }, y: { expr: "50 + k * 5" } } }] }] }]);
assert.deepEqual(warned(block(10)), []);
assert.deepEqual(warned(block(1)).map((finding) => finding.message), ["this point reads 'i', its own index, not the repeat's: every copy gets 1 here"]);
// Outside a repeat there is no copy to mean.
assert.deepEqual(warned(group([triangle("i")])), []);

// An inner repeat's index, or a repeat of widgets, has no name points can read: step the copies instead.
const inner = warned(group([{ type: "repeat", count: 4, as: "k", children: [{ type: "repeat", count: 2, children: [triangle("i")] }] }]));
assert.equal(inner.length, 3);
assert.equal(inner[0].fix, "Step the copies with `at` or `rotate`, where 'i' is the repeat's");
const widgets = warned({ lumilang: 1, id: "t", root: { type: "row", width: "fill", height: "fill", children: [
  { type: "repeat", count: 3, children: [{ type: "line", width: 40, height: 40, points: [[{ expr: "i * 10" }, 0], [50, 50]] }] }] } });
assert.deepEqual(widgets.map((finding) => [finding.where, finding.fix]), [["root/0/0.points[0].x", "Step the copies with `at` or `rotate`, where 'i' is the repeat's"]]);

console.log("test_point_index: ok");
