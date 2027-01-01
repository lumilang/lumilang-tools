/* A 3D scene (UI-104): a `camera` group of solids, faces, polylines and boxes is accepted, and what the panel would
 * leave out is refused. `node packages/lumilangcheck/test_scene3d.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const classes = { wall0: { "fill-color": "#404040" }, wall1: { "fill-color": "#808080" }, path: { "stroke-color": "accent", "stroke-width": 2 } };
const scene = (children, extra = {}) => ({ type: "shapes", width: "fill", height: "fill",
  camera: { angle: "{yaw}", pitch: 30, scale: [3, 4], at: [50, 60], light: [-0.3, 0.55, 0.78], levels: [0.3, 0.6], shadow: 0.5 },
  children, ...extra });
const doc = (kids, more = []) => ({ lumilang: 1, id: "s3", classes,
  root: { type: "box", id: "r", width: "fill", height: "fill", children: [scene(kids), ...more] } });
const SCENE = ["scene3d", "flows", "scene_text", "scene_shadows", "scene_leads", "scene_press", "scene_turn"];
const errors = (d, opts) => check(d, opts).filter((f) => f.severity === "error").map((f) => f.message);
const house = [
  { type: "cuboid", id: "walls", class: "wall", position: [0, 0, 0], size: [8, 6, 4], open: [4], children: [
    { type: "face", class: "wall", "on-face": 1, points: [[-1, 3, 1], [1, 3, 1], [1, 3, 2], [-1, 3, 2]] }] },
  { type: "cuboid", class: "wall", cast: true, position: [0, 0, 0], size: [8, 6, 4] },
  { type: "prism", id: "roof", class: "wall", position: [0, 0, 4], size: [8, 6, 4, 6, 0.5] },
  { type: "extrusion", class: "wall", position: [6, 0, 0], size: [2], points: [[0, 0], [1, 0], [0, 1]] },
  { type: "polyline", class: "path", points: [[0, 0, 4], [0, 0, "{lift}"]], lead: [[10, 20], [90, 20]], side: { set: "chip_side" },
    motion: { kind: "flow", value: { $: "kw" }, count: 3 } },
  { type: "box", id: "chip", position: [0, 0, 6], width: 20, height: 10, children: [{ type: "box", position: [0, 0, 7], width: 4, height: 4 }] }];
const man = { types: ["box", "shapes", "cuboid", "prism", "extrusion", "face", "polyline"], actions: ["emit"], features: ["drag"],
  style_keys: ["fill-color", "stroke-color", "stroke-width"] };
const target = (extra, on = { tap: "t.tap" }) => ({ type: "box", id: "t", at: [50, 50], width: "100%", height: "100%", "hit-items": ["walls", "roof"], ...(on && { on }), ...extra });

assert.deepEqual(errors(doc(house, [target()]), { manifest: { ...man, features: [...SCENE, "inline_values"] } }), [], "a house, its decal, shadow, roof, lead, flow and boxes");
assert.ok(errors(doc([...house, { type: "polygon", points: [[0, 0], [1, 0], [0, 1]] }])).some((m) => m.includes("not polygon")), "a 2D shape in a scene");
assert.ok(errors({ lumilang: 1, id: "s", root: { type: "shapes", width: "fill", height: "fill", children: [house[0]] } })
  .some((m) => m.includes("only in a shapes group with a `camera`")), "a solid outside a scene");
assert.ok(errors(doc(house, [target({ "hit-items": "door" })])).some((m) => m.includes("'door' is no 3D item's id")), "a target names an item");
assert.ok(errors(doc(house, [target({}, null)])).some((m) => m.includes("takes no press")), "a target takes a press");
assert.ok(errors(doc([{ ...house[0], class: "brick" }]), { manifest: { ...man, features: [...SCENE, "inline_values"] } }).some((m) => m.includes("'brick' is not defined")), "a ramp needs its first colour");
const decal = { type: "face", "on-face": 0, points: [[0, 0, 0], [1, 0, 0], [0, 0, 1]] };
const many = Array.from({ length: 70 }, (_, i) => ({ type: "cuboid", position: [i, 0, 0], size: [1, 1, 1], children: Array(60).fill(decal) }));
assert.ok(errors(doc(many)).some((m) => m.includes("4270 items, past the panel's 4096")), "the panel's item limit");
const ramps = Array.from({ length: 17 }, (_, i) => ({ type: "face", class: `ramp${i}x`, points: [[0, 0, 0], [1, 0, 0], [0, 1, 0]] }));
const rampClasses = Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`ramp${i}x0`, { "fill-color": "#202020" }]));
assert.ok(errors({ ...doc(ramps), classes: { ...classes, ...rampClasses } }).some((m) => m.includes("17 shade ramps")), "the panel's ramp limit");
assert.ok(errors(doc([{ type: "polyline", class: "path", points: [[0, 0, 0]] }])).some((m) => m.includes("one point and no `lead`")), "a lone point");
assert.deepEqual(errors(doc([{ type: "polyline", class: "path", points: [[0, 0, 0]], lead: [[5, 5], [95, 5]] }])), [], "an anchored lead");
assert.ok(errors(doc([Object.fromEntries(Object.entries(house[4]).filter(([k]) => k !== "lead"))])).some((m) => m.includes("no `lead`")), "a side needs a lead");
assert.ok(errors(doc(house), { manifest: man }).some((m) => m.includes("uses scene3d")), "a panel without the scene3d feature");
assert.deepEqual(errors(doc(house), { manifest: { ...man, features: [...SCENE, "inline_values"] } }).filter((m) => m.includes("scene3d")), []);
// a flow's value is worked out of state too, in a scene and on a 2D line (UI-36)
const flowing = (value) => ({ ...house[4], motion: { kind: "flow", value } });
assert.deepEqual(errors(doc([flowing("{abs(kw)}")])), [], "a scene flow from a value string");
assert.deepEqual(errors(doc([flowing({ expr: "abs(kw)", min: 0, max: 5 })])), [], "a scene flow's expression with a range");
assert.deepEqual(errors({ lumilang: 1, id: "f", classes, root: { type: "line", class: "path", width: "fill", height: "fill", points: [[0, 50], [100, 50]],
  motion: { kind: "flow", value: "{max(kw, 0)}" } } }), [], "a 2D line's flow from a value string");
assert.deepEqual(errors(doc([flowing("{g.uptime % 100}")])), [], "a scene flow reads the clock");
assert.ok(errors({ lumilang: 1, id: "f", classes, root: { type: "line", class: "path", width: "fill", height: "fill", points: [[0, 50], [100, 50]],
  motion: { kind: "flow", value: "{g.uptime % 100}" } } }).some((m) => m.includes("never changes here")), "a 2D line's flow does not");
const noLevels = doc(house); delete noLevels.root.children[0].camera.levels;
assert.ok(errors(noLevels).some((m) => m.includes("the camera no `levels`")), "a ramp without levels draws one colour");
const eased = doc(house); eased.root.children[0].camera.angle = { $: "yaw", ease: "follow" };
assert.ok(errors(eased).some((m) => m.includes("with `ease`")), "a scene runs no ease");
const moving = doc([{ type: "box", position: [0, 0, "{lift}"], width: 4, height: 4 }]);
assert.deepEqual(errors(moving), [], "a box's position may be bound");
const far = doc(house); far.root.children[0].camera.scale = [2e9, 3];
assert.ok(errors(far).some((m) => m.includes("above the greatest value, 1000")), "a camera scale past 1000 (display-fleet SEC-22, A-crafted F6)");
const off = doc(house); off.root.children[0].camera.at = [50, -2e6];
assert.ok(errors(off).some((m) => m.includes("below the least value, -1000")), "an `at` past -1000");
const edge = doc(house); edge.root.children[0].camera.scale = [1000, 1000]; edge.root.children[0].camera.at = [-1000, 1000];
assert.deepEqual(errors(edge), [], "1000 and -1000 are the edges, allowed");
const tag = (extra) => ({ type: "label", text: "{kw_txt}", ...extra });
assert.deepEqual(errors(doc([{ ...house[0], children: [tag({ "on-face": 1 }), tag({ "on-face": 4, position: [0, 0, 4.2] })] },
  tag({ position: [0, 0, "{lift}"] }), tag({})])), [], "labels on a solid's face, at a bound world point and at the origin (UI-130)");
const undrawn = (d) => check(d).filter((f) => f.severity === "warning" && f.message.includes("is not drawn")).length;
assert.equal(undrawn(doc([{ ...house[0], children: [tag({ "on-face": 1 })] }, tag({ position: [0, 0, 1] })])), 2, "an upright label in a scene, which the panel leaves out, is said");
assert.equal(undrawn(doc([{ ...house[0], children: [tag({ "on-face": 1, lie: true })] }], [tag({ at: [50, 50] })])), 0, "one lying on a side and one over the scene are drawn");
assert.ok(errors(doc([tag({ at: [50, 50] })])).some((m) => m.includes("not placed by `at`")), "a scene label's `at`");
assert.ok(errors({ lumilang: 1, id: "s", root: { type: "shapes", width: "fill", height: "fill", children: [tag({ position: [0, 0, 0] })] } })
  .some((m) => m.includes("only in a shapes group with a `camera`")), "a 2D label's `position`");
assert.ok(errors(doc([{ ...house[0], children: [tag({ "on-face": 18 })] }])).length, "a face index past any solid's");
assert.ok(errors(doc([{ ...house[0], children: [tag({ "on-face": 5 })] }])).some((m) => m.includes("face 5 is past this cuboid's 5 faces")), "a face index past a cuboid's");
assert.ok(errors(doc([tag({ "on-face": 0 })])).some((m) => m.includes("no solid whose face")), "a top-level label's `on-face`");
assert.ok(errors(doc([tag({ position: [0, 0] })])).length, "a point of two coordinates");
assert.ok(errors(doc([{ type: "box", position: [0, 0, 0], children: [tag({})] }])).length, "a box holds boxes, not labels");
assert.ok(errors(doc(Array.from({ length: 4097 }, () => tag({ text: "x" })))).some((m) => m.includes("4097 items, past the panel's 4096")), "labels count as items");

// UI-136: a label lies flat in a solid's face, sheared to its shape, instead of standing upright.
assert.deepEqual(errors(doc([{ ...house[0], children: [tag({ "on-face": 1, lie: true })] }])), [], "a label lying on a cuboid's face");
assert.ok(errors(doc([tag({ lie: true })])).some((m) => m.includes("no face to lie on")), "`lie` with no `on-face`");
assert.ok(errors(doc([{ ...house[0], children: [tag({ "on-face": 1, lie: true, position: [0, 0, 0] })] }])).some((m) => m.includes("not `position`")), "`lie` with `position`");
const capExtrusion = { type: "extrusion", class: "wall", position: [6, 0, 0], size: [2], points: [[0, 0], [1, 0], [0, 1]] };
assert.ok(errors(doc([{ ...capExtrusion, children: [tag({ "on-face": 3, lie: true })] }])).some((m) => m.includes("has 3 corners, not 4")), "`lie` on a triangular extrusion end cap");
assert.deepEqual(errors(doc([{ ...capExtrusion, children: [tag({ "on-face": 0, lie: true })] }])), [], "`lie` on an extrusion's rectangular side");
assert.ok(errors(doc([{ ...house[0], children: [tag({ "on-face": 4, lie: true })] }])).some((m) => m.includes("is level, with no")), "`lie` on a cuboid's level top");
// Every number and flag of a camera and its children takes an expression, as a 2D shape's does.
const live = doc([{ type: "cuboid", class: "wall", cast: "{open == 1}", position: ["{lift}", 0, 0], size: [2, "{lift + 1}", 2], open: ["{open}"],
  children: [{ type: "face", class: "wall", "on-face": "{open}", points: [[0, 0, 0], [1, 0, 0], [0, 0, 1]] }, tag({ "on-face": "{open + 1}", lie: true })] },
  { type: "extrusion", class: "wall", position: [0, 0, 0], size: ["{lift}"], points: [[0, 0], [1, 0], [0, "{lift}"]] },
  { type: "polyline", class: "path", points: [[0, 0, 4]], lead: [[10, "{lift}"], [90, 20]] }]);
Object.assign(live.root.children[0].camera, { light: ["{lift}", 0.5, 0.8], levels: ["{lift / 10}", 0.6], ramps: { wall: ["{g.uptime % 2}"] }, shadow: "{lift}" });
assert.deepEqual(errors(live), [], "bound solids, faces and lighting");
const named = doc(house);
named.root.children[0].binding = { turn: "{g.uptime / 20}" };
named.root.children[0].camera.angle = "{turn}";
assert.deepEqual(errors(named), [], "a camera reads its group's `binding`");
named.root.children[0].binding = { turn: { expr: "yaw", ease: "follow" } };
assert.ok(errors(named).some((m) => m.includes("with `ease`")), "a scene's `binding` runs no ease");
console.log("test_scene3d: ok");
