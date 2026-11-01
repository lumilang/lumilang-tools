/* A `%` child of a parent sized by its content is warned of, not refused (display-fleet SEC-22). `node packages/lumilangcheck/test_percent_of_hug.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const doc = (root) => ({ lumilang: 1, id: "t", root });
const said = (d) => check(d).filter((f) => f.rule === "percent-of-hug").map((f) => `${f.severity} ${f.path}`);

assert.deepEqual(said(doc({ type: "col", children: [{ type: "box", height: "50%" }, { type: "box", height: "50%" }] })),
  ["warning root/0", "warning root/1"], "two 50% boxes in a hugging col (fuzz finding B-F03)");
assert.deepEqual(said(doc({ type: "col", height: 200, children: [{ type: "box", height: "50%" }] })), [], "a col with a height");
assert.deepEqual(said(doc({ type: "col", children: [{ type: "box", width: "100%" }] })), [], "100% across is the floor's");
assert.deepEqual(said(doc({ type: "col", children: [{ type: "box", height: "100%" }] })), ["warning root/0"], "100% along it is a share");
assert.deepEqual(said(doc({ type: "row", "min-width": 0, children: [{ type: "arc", width: "100%" }, { type: "box" }] })),
  ["warning root/0"], "a minimum only bounds a hugging row (display-fleet #2077)");
assert.deepEqual(said(doc({ type: "col", children: [{ type: "row", columns: 3, children: [{ type: "box", span: 3, height: "100%" }, { type: "box" }] }] })),
  ["warning root/0/0"], "100% in a hugging grid (display-fleet #2094)");
assert.deepEqual(said(doc({ type: "col", children: [{ type: "row", width: 2, wrap: true, children: [{ type: "box", height: "fill" }] }] })),
  ["warning root/0/0"], "a fill across a wrapping row's lines (B-F03b)");
assert.deepEqual(said(doc({ type: "col", children: [{ type: "row", width: 2, wrap: true, children: [{ type: "box" }] }] })),
  ["warning root/0/0"], "a box's default fill across them too");
assert.ok(check(doc({ type: "col", children: [{ type: "box", height: "50%" }] })).every((f) => f.severity !== "error"), "never refused");
console.log("test_percent_of_hug: ok");
