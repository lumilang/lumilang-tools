/* Unrolled sibling runs noted as repeats (display-fleet UI-51). `node packages/lumilangcheck/test_repeat_runs.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const dot = (x, extra = {}) => ({ type: "box", class: "dot", at: [x, 4], ...extra });
const doc = (kids) => ({ lumilang: 1, id: "t", classes: { dot: { width: 4, height: 4, "background-color": "#ffffff" } },
  root: { type: "box", id: "r", width: "fill", height: "fill", children: [
    { type: "shapes", id: "g", width: "100%", height: "100%", children: kids }] } });
const notes = (kids) => check(doc(kids)).filter((f) => f.rule === "repeat" && f.severity === "info");
const grid = (n, f = (i) => dot(1 + i * 2.5)) => Array.from({ length: n }, (_, i) => f(i));

const forty = notes(grid(40));
assert.equal(forty.length, 1);
assert.equal(forty[0].path, "root/0/0");
assert.match(forty[0].message, /^children 0 to 39 differ only by a fixed step in `at`: 3 repeats would save about .* of memory$/);
assert.equal(forty[0].fix, 'Write them as a repeat with at.0: "1 + i * 2.5"');
assert.ok(!check(doc(grid(40))).some((f) => f.severity === "error"), "the unrolled form is still accepted");

// The suggested form is accepted and noted no more.
const rep = (from, count) => ({ type: "repeat", count, children: [dot({ expr: `${from} + i * 2.5` })] });
const written = [rep(1, 16), rep(41, 16), rep(81, 8)];
assert.deepEqual(check(doc(written)).filter((f) => f.severity !== "info"), []);
assert.deepEqual(notes(written), []);

// Not a run: an id, a step in `points` (there `i` is the point index, UI-43), an uneven step, a step outside a placement key.
assert.deepEqual(notes(grid(40, (i) => dot(1 + i * 2.5, { id: `d${i}` }))), []);
assert.deepEqual(notes(grid(40, (i) => ({ type: "line", class: "dot", points: [[10, 10 + i * 2], [90, 10 + i * 2]] }))), []);
assert.ok(notes(grid(40, (i) => dot(1 + i * 2.5 + (i === 20 ? 0.5 : 0)))).every((f) => !f.message.startsWith("children 0 to 39")));
assert.deepEqual(notes(grid(40, (i) => dot(50, { hidden: { $: "k", eq: i } }))), []);

// A sibling reading a state key named i or total would read the instance index inside a repeat.
assert.deepEqual(notes(grid(40, (i) => dot(1 + i * 2.5, { hidden: { expr: "total > 3" } }))), []);

// Widgets in a box run too, and the suggested repeat of them is accepted.
const tick = (y) => ({ type: "label", text: "-", class: "mark", width: "10%", at: [50, y] });
const box = (kids) => ({ lumilang: 1, id: "w", classes: { mark: { font: "caption" } }, root: { type: "box", id: "r", width: "fill", height: "fill", children: kids } });
const ticks = check(box(Array.from({ length: 16 }, (_, i) => tick(4 + i * 6)))).filter((f) => f.rule === "repeat");
assert.equal(ticks.length, 1);
assert.match(ticks[0].message, /a repeat would save/);
assert.match(ticks[0].fix, /at\.1: "4 \+ i \* 6"$/);
const ticksAsRepeat = box([{ type: "repeat", count: 16, children: [tick({ expr: "4 + i * 6" })] }]);
assert.deepEqual(check(ticksAsRepeat).filter((f) => f.severity !== "info"), []);

// The schema's own ceiling, restated: 0 to 255 inclusive (display-fleet UI-51).
const repeatOf = (count) => box([{ type: "repeat", count, children: [tick({ expr: "4 + i * 6" })] }]);
assert.deepEqual(check(repeatOf(255)).filter((f) => f.severity === "error"), [], "255 is in range");
assert.ok(check(repeatOf(256)).some((f) => f.severity === "error" && /^256 is above the greatest value, 255: /.test(f.message)), "256 is refused");

// A repeat of component instances is unrolled before the schema reads it: its count is held to the same 0 to 255 here.
const ofInstances = (count) => ({ lumilang: 1, id: "t", components: { dot: { root: { type: "box", width: 8, height: 8 } } },
  root: { type: "col", width: "fill", height: "fill", children: [{ type: "repeat", count, children: [{ type: "dot", id: "d" }] }] } });
const instanceErrors = (count) => check(ofInstances(count)).filter((f) => f.severity === "error").map((f) => `${f.path}: ${f.message}`);
assert.deepEqual(instanceErrors(255), [], "255 instances are in range");
assert.deepEqual(instanceErrors(256), ["root/0/count: 256 is above the greatest value, 255: the document is refused"], "256 instances are refused");
assert.match(instanceErrors(-1)[0], /^root\/0\/count: -1 is below the least value, 0: /);
assert.match(instanceErrors("3")[0], /^root\/0\/count: "3" is not a whole number: /);

// Key order does not matter, and a falling step is written as a subtraction.
const falling = notes(grid(40, (i) => (i % 2 ? { width: 4, at: [99 - i * 2.5, 4], type: "box", class: "dot" } : dot(99 - i * 2.5, { width: 4 }))));
assert.equal(falling.length, 1);
assert.match(falling[0].fix, /at\.0: "99 - i \* 2\.5"$/);

// A short run saves less than its repeat costs: no note.
assert.deepEqual(notes(grid(3)), []);

// Many short runs are summed in one note at the root.
const rows = [];
for (let r = 0; r < 40; r++) rows.push(...grid(6, (i) => dot(0, { at: [1 + i * 2.5, r] })), { type: "box", class: "dot" });
const sum = notes(rows);
assert.equal(sum.length, 1);
assert.equal(sum[0].path, "root");
assert.match(sum[0].message, /^40 shorter runs of siblings also differ only by a fixed step: as repeats they would save about [0-9.]+ KB of memory in all$/);
console.log("test_repeat_runs: ok");
