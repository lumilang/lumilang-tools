/* A panel built without the engine's scroll, lists, routes, flows, paths or shape_text part (lumilang-engine UI-208) refuses
 * a document that uses it. `node packages/lumilangcheck/test_parts.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const doc = (node) => ({ lumilang: 1, id: "p", root: { type: "col", id: "r", width: "fill", height: "fill", children: [node] } });
const lacking = (node, features) => check(doc(node), { manifest: { types: ["col", "label", "line", "shapes", "box", "path", "repeat"], features: features && [...features, "inline_values"] } })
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

const SHAPES = ["routes", "flows", "paths", "shape_text"];
const group = (children, extra = {}) => ({ type: "shapes", id: "g", width: 100, height: 100, children, ...extra });
const uses = {
  routes: { type: "line", id: "wire", route: { from: "a", to: "b" } },
  flows: { type: "line", id: "stream", points: [[0, 0], [10, 0]], motion: { kind: "flow", count: 3 } },
  paths: group([{ type: "path", width: 10, height: 10, view: [0, 0, 24, 24], d: "M2 2L22 2 22 22Z" }]),
  shape_text: group([{ type: "repeat", count: 2, children: [{ type: "label", text: "{i}", at: ["{i * 10}", 0] }] }]),
};
for (const [part, node] of Object.entries(uses)) {
  const others = SHAPES.filter((name) => name !== part);
  assert.ok(lacking(node, others).some((m) => m.includes(`uses ${part}`)), `${part} without its part`);
  assert.deepEqual(lacking(node, SHAPES), [], `${part} with it`);
}
const plain = group([{ type: "box", at: [0, 0], width: 10, height: 10 }, { type: "line", points: [[0, 0], [10, 10]] }]);
assert.deepEqual(lacking(plain, []), [], "boxes and a line need none of the four");
assert.deepEqual(lacking({ ...uses.routes, points: [[0, 0], [10, 0]] }, []), [], "points win over `route`");
assert.deepEqual(lacking(group([{ type: "label", text: "a" }], { camera: { angle: 0 } }), ["scene3d"]), [], "a 3D scene draws its own labels");
console.log("test_parts: ok");
