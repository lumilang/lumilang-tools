/* A repeat with several elements builds them together for every instance: a note says so (info, never a refusal). `node test_repeat_elements.mjs [--mutants]` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";
import { runSlips } from "./plantedslips.mjs";

const doc = (children) => ({ lumilang: 1, id: "t", root: { type: "col", width: "fill", height: "fill", children: [{ type: "repeat", count: 3, children }] } });
const notes = (d) => check(d).filter((f) => f.rule === "repeat-elements");
const pair = [{ type: "box", width: 4, height: 4 }, { type: "box", width: 6, height: 6 }];

assert.deepEqual(notes(doc([pair[0]])), [], "one element is one node per instance: nothing to say");
const [note] = notes(doc(pair));
assert.equal(note.severity, "info", "a note, never a refusal");
assert.equal(note.message, "this repeat builds 2 elements per instance: instance 0's 2 come first, then instance 1's 2, and so on");
assert.equal(note.fix, "Keep one element in `children` if you want one node per instance");
assert.equal(note.path, "root/0");
assert.match(notes(doc([...pair, ...pair, pair[0]]))[0].message, /^this repeat builds 5 elements per instance: instance 0's 5 come first/);
assert.ok(!check(doc(pair)).some((f) => f.severity === "error" || f.severity === "warning"), "several elements are valid: no error, no warning");
assert.deepEqual(notes({ lumilang: 1, id: "t", root: { type: "col", width: "fill", height: "fill", children: pair } }), [], "a container with several children is just a container");
const inGroup = { lumilang: 1, id: "t", root: { type: "shapes", width: 40, height: 40, children: [{ type: "repeat", count: 2, children: [{ type: "box", width: 2, height: 2 }, { type: "box", width: 3, height: 3 }] }] } };
assert.equal(notes(inGroup).length, 1, "also in a shapes group");
const layer = { lumilang: 1, id: "t", root: { type: "box", width: 5, height: 5 }, layers: [{ id: "over", root: { type: "col", width: "fill", height: "fill", children: [{ type: "repeat", count: 2, children: pair }] } }] };
assert.equal(notes(layer)[0]?.path, "layers/0/root/0", "also in a layer");
const component = { lumilang: 1, id: "t", components: { pairs: { root: { type: "col", children: [{ type: "repeat", count: 2, children: pair }] } } }, root: { type: "col", width: "fill", height: "fill", children: [{ type: "pairs", id: "p1" }] } };
assert.equal(notes(component).length, 1, "and in a component an instance uses");
console.log("test_repeat_elements: ok");

if (process.argv.includes("--mutants")) {
  await runSlips("test_repeat_elements.mjs", [
    ["lumilangcheck.js", "if (count > 1) {\n      problems.push(info(\"repeat-elements\"", "if (count > 99) {\n      problems.push(info(\"repeat-elements\"", "the note is never made"],
    ["lumilangcheck.js", "problems.push(info(\"repeat-elements\"", "problems.push(warn(\"repeat-elements\"", "the note is a warning"],
    ["lumilangcheck.js", "const count = n.type === \"repeat\" && Array.isArray(n.children)", "const count = Array.isArray(n.children)", "every container is noted"],
  ]);
}
