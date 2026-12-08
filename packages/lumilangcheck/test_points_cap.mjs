/* A shape takes 256 points and refuses the 257th; a shadow follows a polygon of 16 at most. `node packages/lumilangcheck/test_points_cap.mjs` @req UI-43 */
import assert from "node:assert/strict";
import { check, lumilangSchema } from "./lumilangcheck.js";

const ring = (count) => Array.from({ length: count }, (_, at) => [50 + 40 * Math.cos(at / count * 2 * Math.PI), 50 + 40 * Math.sin(at / count * 2 * Math.PI)].map(Math.round));
const doc = (points, shadowed = false) => ({ lumilang: 1, id: "t", ...(shadowed ? { classes: { s: { "shadow-y": 4, "shadow-blur": 6 } } } : {}),
  root: { type: "box", id: "r", width: "fill", height: "fill", children: [
    { type: "polygon", id: "p", width: 100, height: 100, ...(shadowed ? { class: "s" } : {}), points }] } });
const errors = (document) => check(document).filter((finding) => finding.severity === "error").map((finding) => finding.message);
const repeated = (count) => [{ repeat: { count, x: "{50 + 40 * cos(i * 360 / total)}", y: "{50 + 40 * sin(i * 360 / total)}" } }];

assert.equal(lumilangSchema.$defs.points.maxItems, 256, "the schema's literal points stop where the panel's do");
assert.deepEqual(errors(doc(ring(256))), [], "256 literal points are sent");
assert.deepEqual(errors(doc([...repeated(255), [50, 50]])), [], "255 repeated points and one more are sent");
assert.ok(errors(doc([...repeated(255), [50, 50], [60, 60]])).some((message) => message.includes("257 points, past the panel's 256")), "the 257th point refuses the shape");
assert.deepEqual(errors(doc(ring(16), true)), [], "a polygon of 16 points casts its shadow");
assert.ok(errors(doc(ring(17), true)).some((message) => message.includes("polygon of 17 points states a shadow")), "a shadow on 17 points is refused");
console.log("test_points_cap: ok");
