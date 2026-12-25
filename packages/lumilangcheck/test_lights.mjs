/* Lights: `fill-glow` on a node or on a box in a `shapes` group, placed by `fill-glow-at` (display-fleet UI-134).
 * `node packages/lumilangcheck/test_lights.mjs` */
import assert from "node:assert/strict";
import { check, checkCapability } from "./lumilangcheck.js";

const page = { "background-color": "bg" };
const light = { "background-color": "ok", "fill-glow": 100, "fill-glow-at": 88, opacity: 45 };
const ray = { type: "box", class: "ray", width: 20, height: 80, at: [50, 50] };
const doc = (rayClass, kid = ray, more = {}) => ({ lumilang: 1, id: "l", classes: { page, ray: rayClass, ...more },
  root: { type: "box", class: "page", width: "fill", height: "fill", children: [{ type: "shapes", width: "100%", height: "100%", children: [kid] }] } });
const found = (d) => check(d).filter((f) => f.severity !== "info").map((f) => `${f.severity} ${f.rule}`);

assert.deepEqual(found(doc(light)), [], "a light in a shapes group");
assert.deepEqual(found(doc({ "background-color": "ok", "fill-glow": 100 })), [], "a light at its centre");
assert.deepEqual(found(doc(light, { type: "repeat", count: 40, children: [{ type: "box", class: "ray", width: 10, height: 90, at: { x: "{i * 2.5}", y: 40 } }] })), [],
  "a run of lights");
assert.deepEqual(found({ lumilang: 1, id: "n", classes: { g: { ...light, "background-opacity": 45 } }, root: { type: "box", class: "g", width: 40, height: 90 } }).filter((f) => f !== "warning opacity"), [],
  "a node's glow reads its focus too");

/* the schema holds the focus to a percentage inside the box */
for (const bad of [0, 100, 0.88, 88.5, "88%"]) assert.ok(found(doc({ ...light, "fill-glow-at": bad })).includes("error schema"), `refused fill-glow-at ${JSON.stringify(bad)}`);

/* what a light leaves out is named, once; a light with no colour has no near colour, as any fill */
assert.deepEqual(found(doc({ ...light, "border-radius": 4 })), [], "a light's corner is not said: the light is the ellipse in its box either way");
assert.deepEqual(found(doc({ ...light, "gradient-to": "accent", "border-width": 1 })), ["warning light"], "a light draws no ramp and no border, said once");
assert.deepEqual(found(doc({ "fill-glow": 100, "fill-glow-at": 88 })), ["warning fill"], "a light with no background-color");
assert.deepEqual(found(doc({ "background-color": "ok", "border-radius": 4 })), [], "a box with no glow keeps its corner");
assert.deepEqual(found(doc({ "background-color": "ok", "fill-glow": 0, "border-radius": 4 })), [], "a box at fill-glow 0 is no light and keeps its corner");
assert.deepEqual(found(doc({ "background-color": "ok", "fill-glow": 100 }, { ...ray, class: ["ray", "round"] }, { round: { "border-width": 1 } })), ["warning light"],
  "a border in a second class of the light's is named too");
/* each dropped key is named by itself; a shadow is one: a light is soft by itself, a box's shadow would frame it */
{
  const said = (more) => check(doc({ ...light, ...more })).filter((f) => f.rule === "light").map((f) => f.message).join(" ");
  for (const [key, value] of [["gradient-to", "accent"], ["border-width", 1], ["shadow-blur", 12], ["shadow-color", "accent"], ["shadow-opacity", 80], ["shadow-x", 2], ["shadow-y", 2], ["shadow-spread", 3]]) {
    assert.ok(said({ [key]: value }).includes(`\`${key}\``), `a light's ${key} is named`);
  }
  assert.deepEqual(found(doc({ ...light, "shadow-blur": 12, "shadow-color": "accent", "shadow-opacity": 80 })), ["warning light"], "a light's shadow is named, once");
}

/* a focus with no light, a focus in a class of its own, a focus at its default */
assert.deepEqual(found(doc({ "background-color": "ok", "fill-glow-at": 88 })), ["warning fill"], "a focus with no light");
assert.deepEqual(found(doc({ "background-color": "ok", "fill-glow-at": 50 })), ["warning fill"], "a focus at 50 with no light is named once");
assert.deepEqual(found(doc({ "background-color": "ok", "fill-glow": 0, "fill-glow-at": 20 })), ["warning fill"], "a focus over fill-glow 0 has no light");
assert.deepEqual(found(doc({ "background-color": "ok" }, { ...ray, class: ["ray", "low"] }, { low: { "fill-glow-at": 20 } })), ["warning fill"],
  "a focus in a second class with no light anywhere");
assert.deepEqual(found(doc({ "background-color": "ok", "fill-glow": 100 }, { ...ray, class: ["ray", "low"] }, { low: { "fill-glow-at": 20 } })), [],
  "a focus beside the light's own class");
assert.deepEqual(found(doc({ ...light, "fill-glow-at": 50 })), ["warning fill"], "a focus stated at its default");

/* a light is a box's alone */
assert.deepEqual(found(doc({ "fill-color": "ok", "fill-glow": 100 }, { type: "polygon", class: "ray", points: [[0, 0], [100, 0], [50, 100]] })), ["warning kind-key", "warning fill"],
  "a polygon in a group reads no fill-glow, and the fill has no near colour");

/* an image without fills refuses a light rather than draw a flat box; every board image has them */
{
  const refused = (features) => { const out = []; checkCapability(doc(light), { features }, out); return out.map((f) => f.message).filter((m) => /fill_ramp/.test(m)); };
  assert.equal(refused(["fill_ramp"]).length, 0, "a ramps image takes a light");
  assert.equal(refused(["fill_ramp", "fill_pattern"]).length, 0, "a patterns image takes a light");
  assert.equal(refused([]).length, 1, "an image without fills refuses it, once");
  assert.equal(refused(null).length, 0, "a panel that lists no features is not graded");
}

console.log("test_lights: ok");
