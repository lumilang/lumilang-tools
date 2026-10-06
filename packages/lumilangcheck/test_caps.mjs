/* The schema's caps say what the device draws. `node packages/lumilangcheck/test_caps.mjs` */
import assert from "node:assert/strict";
import { check, lumilangSchema } from "./lumilangcheck.js";

const cap = lumilangSchema.$defs.node_shapes.properties.children.maxItems;
const mk = (n) => ({ lumilang: 1, id: "t", root: { type: "box", id: "r", width: "fill", height: "fill", children: [
  { type: "shapes", id: "g", width: "fill", height: "fill", children: Array.from({ length: n }, (_, i) => (
    { type: "polygon", at: [i % 100, 50], width: 3, height: 3, points: [[0, 0], [100, 0], [50, 100]] })) }] } });
const errors = (n) => check(mk(n)).filter((f) => f.severity === "error").map((f) => f.message);

assert.equal(cap, 1024, "the schema's shapes cap is the device's LUMILANG_SHAPES_MAX");
assert.deepEqual(errors(33), []);
assert.deepEqual(errors(1024), []);
assert.ok(errors(1025).some((m) => m.includes("past the panel's 1024")), "lumilangcheck's own count message stays the verdict");
console.log("test_caps: ok");
