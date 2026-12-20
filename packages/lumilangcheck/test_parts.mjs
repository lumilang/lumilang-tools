/* A panel built without the engine's scroll or lists part (lumilang-engine UI-208) refuses a document that scrolls or
 * repeats rows with `each`. `node packages/lumilangcheck/test_parts.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const doc = (node) => ({ lumilang: 1, id: "p", root: { type: "col", id: "r", width: "fill", height: "fill", children: [node] } });
const lacking = (node, features) => check(doc(node), { manifest: { types: ["col", "label"], features: features && [...features, "inline_values"] } })
  .filter((f) => f.severity === "error" && f.rule === "capability").map((f) => f.message);
const pane = { type: "col", id: "pane", height: 40, scroll: "y", children: [{ type: "label", text: "a" }, { type: "label", text: "b" }] };
const rows = { type: "col", id: "rows", each: { $: "rows" }, children: [{ type: "label", text: "row" }] };

for (const axis of ["x", "y", "both"]) {
  assert.ok(lacking({ ...pane, scroll: axis }, ["each"]).some((m) => m.includes("uses scroll")), `scroll ${axis} without the scroll part`);
  assert.deepEqual(lacking({ ...pane, scroll: axis }, ["scroll", "each"]), [], `scroll ${axis} with it`);
}
assert.deepEqual(lacking({ ...pane, scroll: "none" }, []), [], "`scroll: none` needs no part");
assert.ok(lacking(rows, ["scroll"]).some((m) => m.includes("uses each")), "each without the lists part");
assert.deepEqual(lacking(rows, ["scroll", "each"]), [], "each with it");
assert.deepEqual(lacking(pane, null), [], "a manifest that names no features is not judged");
console.log("test_parts: ok");
