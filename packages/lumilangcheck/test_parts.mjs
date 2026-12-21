/* A panel built without the engine's scroll, lists, lines, routes, flows, paths, shape_text, drag or a drag's own part, a kind of field, a pattern, a part of a fill, pictures or image_transform (lumilang-engine UI-208) refuses
 * a document that uses it. `node packages/lumilangcheck/test_parts.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const doc = (node) => ({ lumilang: 1, id: "p", root: { type: "col", id: "r", width: "fill", height: "fill", children: [node] } });
const lacking = (node, features) => check(doc(node), { manifest: { types: ["col", "label", "line", "shapes", "box", "path", "repeat", "arc", "slider", "input"], features: features && [...features, "inline_values"] } })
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
assert.deepEqual(lacking(plain, ["lines"]), [], "boxes and a line need none of the four");
const boxes = group([{ type: "box", at: [0, 0], width: 10, height: 10 }, { type: "repeat", count: 3, children: [{ type: "box", at: ["{i * 12}", 0], width: 10, height: 10 }] }]);
assert.deepEqual(lacking(boxes, []), [], "a group of boxes and their repeat needs no lines");
for (const lined of [plain, group([{ type: "repeat", count: 2, children: [{ type: "polygon", points: [[0, 0], [10, 0], [0, 10]] }] }])]) {
  assert.ok(lacking(lined, SHAPES).some((m) => m.includes("uses lines")), `a group's line or polygon without the part: ${JSON.stringify(lined.children)}`);
}
assert.deepEqual(lacking(group([{ type: "polygon", points: [[0, 0], [1, 0], [0, 1]] }], { camera: { angle: 0 } }), ["scene3d"]), [], "a 3D scene is judged by scene3d");
assert.deepEqual(lacking({ ...uses.routes, points: [[0, 0], [10, 0]] }, []), [], "points win over `route`");
assert.deepEqual(lacking(group([{ type: "label", text: "a" }], { camera: { angle: 0 } }), ["scene3d"]), [], "a 3D scene draws its own labels");
const DRAG = ["drag", "drag_polar", "drag_fling", "drag_spring", "drag_threshold", "drag_ease"];
const box = (drag, extra = {}) => ({ type: "box", id: "d", width: 100, height: 40, drag, ...extra });
const x = { set: "v", min: 0, max: 10 };
const dragUses = {
  drag_polar: [box({ angle: x }), box({ radius: x }), { type: "arc", id: "ring", bind: { $: "v", min: 0, max: 10 } }],
  drag_fling: [box({ x, release: "fling" })],
  drag_spring: [box({ x: { ...x, rest: 0 }, release: "spring" })],
  drag_threshold: [box({ x: { ...x, threshold: 9 } }), box({ x, past: "near" }), box({ x }, { on: { threshold: { set: { done: 1 } } } })],
  drag_ease: [box({ y: { ...x, ease: { duration: 200 } } })],
};
for (const [part, nodes] of Object.entries(dragUses)) {
  for (const node of nodes) {
    assert.ok(lacking(node, DRAG.filter((name) => name !== part)).some((m) => m.includes(`uses ${part}`)), `${part} without its part: ${JSON.stringify(node)}`);
    assert.ok(!lacking(node, DRAG).some((m) => m.includes("uses drag")), `${part} with it`);
  }
}
const linear = box({ x, mode: "relative", pressed: "held", release: "restore", start: "press" });
assert.deepEqual(lacking(linear, ["drag"]), [], "a linear drag needs none of a drag's own parts");
assert.ok(lacking({ type: "slider", id: "s", bind: { $: "v", min: 0, max: 10 } }, []).some((m) => m.includes("uses drag")), "a bound slider needs drag");
assert.deepEqual(lacking({ type: "arc", id: "gauge", value: 4 }, []), [], "an arc that shows a value needs no drag");
for (const odd of [true, "x", 3]) assert.doesNotThrow(() => lacking(box(odd, { on: "tap" }), []), `a drag of ${JSON.stringify(odd)} is judged, not thrown on`);

const INPUTS = ["input_select", "input_multiselect", "input_segmented", "input_number", "input_patterns"];
const fields = {
  input_select: { type: "input", id: "pick", kind: "select", options: ["a", "b"] },
  input_multiselect: { type: "input", id: "picks", kind: "multiselect", options: ["a", "b"] },
  input_segmented: { type: "input", id: "side", kind: "segmented", options: ["a", "b"] },
  input_number: { type: "input", id: "amount", kind: "number" },
  input_patterns: { type: "input", id: "mail", pattern: "email" },
};
for (const [part, node] of Object.entries(fields)) {
  assert.ok(lacking(node, INPUTS.filter((name) => name !== part)).some((m) => m.includes(`uses ${part}`)), `${part} without its part`);
  assert.deepEqual(lacking(node, INPUTS), [], `${part} with it`);
}
assert.deepEqual(lacking({ type: "input", id: "name", kind: "pin" }, []), [], "a text or pin field needs none of the five");
assert.deepEqual(lacking({ type: "input", id: "code", kind: "pin", pattern: "digits" }, []), [], "a pattern only a text field reads");

const FILLS = ["fill_ramp", "fill_radial", "fill_grain", "fill_glow"];
const filled = (body, features) => check({ lumilang: 1, id: "t", classes: { lit: { "background-color": "accent", ...body } }, root: { type: "box", id: "b", class: "lit" } },
  { manifest: { types: ["box"], features: [...features, "inline_values"] } }).filter((f) => f.severity === "error" && f.rule === "capability").map((f) => f.message)
  .filter((m) => m.includes("image lacks"));   /* the fill's features alone: this manifest states no style keys or colours */
const bodies = { fill_radial: { "gradient-to": "surface-2", "gradient-shape": "radial" }, fill_grain: { "gradient-to": "surface-2", "fill-grain": 8 }, fill_glow: { "fill-glow": 60 } };
for (const [part, body] of Object.entries(bodies)) {
  assert.ok(filled(body, FILLS.filter((name) => name !== part)).some((m) => m.includes(`(${part})`)), `${part} without its part`);
  assert.deepEqual(filled(body, FILLS), [], `${part} with it`);
}
assert.deepEqual(filled({ "gradient-to": "surface-2", "fill-grain": 0, "fill-dither": true }, ["fill_ramp"]), [], "a ramp with no grain needs none of the three");
const lit = (root) => check({ lumilang: 1, id: "t", classes: { lit: { "background-color": "accent", "fill-glow": 100 } }, root },
  { manifest: { types: ["box", "shapes", "col"], features: ["fill_ramp", "inline_values"] } }).filter((f) => f.severity === "error" && f.message.includes("(fill_glow)"));
const light = { type: "box", class: "{i > 1 ? 'lit' : 'dim'}", width: 4, height: 4 };
assert.deepEqual(lit({ type: "shapes", id: "s", width: 100, height: 100, children: [light] }), [], "a shapes light keeps its glow without the part");
assert.equal(lit({ type: "col", id: "c", children: [{ type: "shapes", id: "s", width: 100, height: 100, children: [light] }, { ...light, id: "b" }] }).length, 1,
  "a node outside the group picking the class still needs it");

// the parts of a 3D scene: each refuses what uses it, and a scene of fixed solids, faces and boxes needs none of them
const SCENE = ["scene_text", "scene_shadows", "scene_leads", "scene_press", "scene_turn"];
const scene = (children, camera = {}) => ({ type: "shapes", id: "s", width: 100, height: 100, camera: { angle: 30, pitch: 30, scale: [3, 4], at: [50, 60], ...camera }, children });
const block = { type: "cuboid", id: "block", position: [0, 0, 0], size: [2, 2, 2] };
const sceneUses = {
  scene_text: scene([{ ...block, children: [{ type: "label", text: "A", lie: true, "on-face": 0 }] }]),
  scene_shadows: scene([{ ...block, cast: true }]),
  scene_leads: scene([{ type: "polyline", points: [[0, 0, 0], [0, 0, 2]], lead: [[10, 10], [90, 10]] }]),
  scene_press: { type: "box", id: "tap", width: 50, height: 50, "hit-items": "block", on: { tap: "t.tap" } },
  scene_turn: scene([block], { angle: "{yaw}" }),
};
const sceneLacking = (node, features) => lacking(node, [...features, "scene3d"]).filter((m) => m.includes("uses scene_"));
for (const [part, node] of Object.entries(sceneUses)) {
  assert.ok(sceneLacking(node, SCENE.filter((name) => name !== part)).some((m) => m.includes(`uses ${part}`)), `${part} without its part`);
  assert.deepEqual(sceneLacking(node, SCENE), [], `${part} with it`);
}
assert.deepEqual(sceneLacking(scene([block, { type: "face", points: [[0, 0, 0], [1, 0, 0], [0, 1, 0]] }, { type: "box", position: [0, 0, 3], width: 4, height: 4 }]), []), [],
  "fixed solids, faces and boxes need none of the scene's parts");
assert.deepEqual(sceneLacking(scene([{ type: "label", text: "A" }]), []), [], "a label that does not lie is no lying label");
const IMAGE = ["pictures", "image_transform"];
const imageLacking = (node, features, classes) => check({ ...doc(node), ...(classes && { classes }) },
  { manifest: { types: ["col", "row", "image"], image_formats: ["A8", "RGB565"], images: { "mdi:home": { cf: "A8" }, logo: { cf: "RGB565" } },
    features: [...features, "inline_values"] } })
  .filter((f) => f.severity === "error" && f.rule === "capability").map((f) => f.message);
const icon = { type: "image", id: "i", src: "mdi:home", alt: "Home" };
const imageUses = {
  pictures: [{ ...icon, src: "https://example.com/cover.png" }, { ...icon, src: { data: "GQ4AAAEAAQABAAAA/w==" } }, { ...icon, src: "logo" }],
  image_transform: [{ ...icon, width: 40, height: 40 }, { ...icon, grow: 1 }, { ...icon, while: [{ state: "{n > 1}", rotate: 90 }] }],
};
for (const [part, nodes] of Object.entries(imageUses)) {
  for (const node of nodes) {
    assert.ok(imageLacking(node, IMAGE.filter((name) => name !== part)).some((m) => m.includes(`uses ${part}`)), `${part} without its part: ${JSON.stringify(node)}`);
    assert.deepEqual(imageLacking(node, IMAGE), [], `${part} with it`);
  }
}
assert.deepEqual(imageLacking(icon, []), [], "an icon at its own size needs neither part");
assert.deepEqual(imageLacking({ ...icon, width: 40, height: 40, fit: "none" }, []), [], "a fit of none only places the icon");
assert.ok(imageLacking({ ...icon, class: "spin" }, ["pictures"], { spin: { while: [{ state: "{n > 1}", scale: 120 }] } })
  .some((m) => m.includes("image_transform")), "a class's look that scales an image without image_transform");
const grid = (child) => ({ type: "row", id: "g", columns: 2, children: [child] });
assert.ok(imageLacking(grid(icon), ["pictures", "grid"]).some((m) => m.includes("stretches this image")), "a grid stretches an image with no size over its cell");
assert.deepEqual(imageLacking(grid(icon), [...IMAGE, "grid"]), [], "a grid's image with image_transform");
assert.deepEqual(imageLacking(grid({ ...icon, fit: "none" }), ["grid"]), [], "a fit of none only places the icon in its cell");
assert.deepEqual(imageLacking(grid({ ...icon, width: 40, height: 40, fit: "none" }), ["grid"]), [], "a sized icon a fit of none places");
console.log("test_parts: ok");
