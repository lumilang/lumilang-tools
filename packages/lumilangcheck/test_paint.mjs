/* Procedural fill keys (display-fleet UI-134). `node packages/lumilangcheck/test_paint.mjs` */
import assert from "node:assert/strict";
import { check, checkCapability } from "./lumilangcheck.js";

const doc = (classes, node = { type: "box", class: "f", width: 40, height: 40 }) => ({ lumilang: 1, id: "p", classes: { f: classes }, root: node });
const found = (d) => check(d).filter((f) => f.severity !== "info").map((f) => `${f.severity} ${f.rule}`);
const ground = { "background-color": "surface-1" };

assert.deepEqual(found(doc({ ...ground, "gradient-to": "accent", "gradient-shape": "radial", "gradient-via": "heat", "gradient-via-at": 30, "fill-dither": false })), [], "a three-stop radial");
assert.deepEqual(found(doc({ ...ground, "gradient-to": "accent", "gradient-shape": "conic", "fill-grain": 8, "fill-seed": 7 })), [], "a grained conic");
assert.deepEqual(found(doc({ ...ground, "fill-pattern": "lines", "fill-color": "outline", "fill-level": 20, "fill-pitch": "0.6mm", "fill-angle": 135, "fill-jitter": 30, "fill-alpha": 60 })), [], "lines");
assert.deepEqual(found(doc({ ...ground, "fill-pattern": "dots", "fill-pitch": 8 })), [], "dots");
for (const p of ["streaks", "rings", "grid"]) assert.deepEqual(found(doc({ ...ground, "fill-pattern": p, "fill-seed": 1 })), [], p);
assert.deepEqual(found(doc({ ...ground, "fill-pattern": "spokes", "fill-count": 24 })), [], "spokes");
assert.deepEqual(found(doc({ ...ground, "gradient-to": "accent", "gradient-direction": "to-bottom", "fill-dither": true })), [], "a dithered linear ramp");
assert.deepEqual(found({ lumilang: 1, id: "p", classes: { f: { ...ground, "fill-pattern": "dither" } }, root: { type: "shapes", class: "f", width: 40, height: 40, children: [] } }), [], "a shapes ground");

/* the schema bounds every value */
for (const bad of [{ "gradient-shape": "spiral" }, { "gradient-via-at": 0 }, { "gradient-via-at": 100 }, { "fill-grain": 21 }, { "fill-seed": 256 }, { "fill-pattern": "waves" },
  { "fill-level": 0 }, { "fill-level": 100 }, { "fill-pitch": 1 }, { "fill-pitch": 65 }, { "fill-angle": 30 }, { "fill-angle": 180 }, { "fill-jitter": 101 }, { "fill-alpha": 0 }, { "fill-count": 1 }, { "fill-count": 129 }, { "fill-dither": "yes" }]) {
  assert.ok(found(doc({ ...ground, "gradient-to": "accent", ...bad })).includes("error schema"), `refused ${JSON.stringify(bad)}`);
}

/* a key whose partner is missing is warned about, once per class */
const warned = (cls) => found(doc(cls));
assert.deepEqual(warned({ ...ground, "gradient-via": "heat" }), ["warning fill"], "via with no far stop");
assert.deepEqual(warned({ ...ground, "gradient-shape": "radial" }), ["warning fill"], "radial with no far stop");
assert.deepEqual(warned({ ...ground, "fill-dither": false }), [], "dither alone: it switches the ramp another class states");
assert.deepEqual(warned({ ...ground, "gradient-to": "accent", "gradient-via-at": 40 }), ["warning fill"], "via_at with no via");
assert.deepEqual(warned({ ...ground, "fill-seed": 3 }), ["warning fill"], "seed with no grain");
assert.deepEqual(warned({ ...ground, "fill-level": 30 }), ["warning fill"], "level with no pattern");
assert.deepEqual(warned({ ...ground, "fill-pattern": "dots", "fill-angle": 45 }), ["warning fill"], "angle on dots");
assert.deepEqual(warned({ "fill-pattern": "lines" }), ["warning fill"], "no near colour");
assert.deepEqual(warned({ ...ground, "fill-glow": 100 }), [], "a glow");
assert.deepEqual(warned({ "fill-glow": 100 }), ["warning fill"], "a glow with no colour");
assert.deepEqual(warned({ ...ground, "fill-blur": 30 }), ["warning fill"], "blur with no pattern");
assert.deepEqual(warned({ ...ground, "fill-pattern": "rings", "fill-blur": 30 }), [], "blur on rings");
assert.deepEqual(found(doc({ ...ground, "fill-pattern": "lines", when: { round: { "fill-pattern": "dots", "fill-angle": 45 } } })), ["warning fill"], "a size class's patch is read with its class");

/* no key colours the filled part of a bar or slider: said also with a `background-color` beside it, which paints the track */
const colour = (type, body) => check(doc(body, { type, class: "f", width: 40, height: 10, value: 40 })).filter((f) => f.rule === "paint").map((f) => f.message);
for (const type of ["bar", "slider"]) {
  assert.match(colour(type, { ...ground, "fill-color": "heat" })[0] ?? "", /always the theme's accent/, `a coloured ${type} on a track`);
  assert.match(colour(type, { "fill-color": "heat" })[0] ?? "", /always the theme's accent/, `a coloured ${type}`);
  assert.deepEqual(colour(type, { ...ground, "fill-pattern": "dots", "fill-color": "heat" }), [], `the marks on a ${type}`);
  assert.deepEqual(colour(type, ground), [], `a plain ${type}`);
}
assert.deepEqual(colour("box", { ...ground, "fill-color": "heat" }), [], "a class that polygons share");

/* none of the keys, none of the findings */
assert.deepEqual(found(doc({ ...ground, "gradient-to": "accent" })), [], "an old gradient is as it was");
console.log("test_paint: ok");

/* a panel whose image lacks the fill refuses it, by kind */
{
  const refused = (features, classes) => { const out = []; checkCapability({ lumilang: 1, id: "p", classes: { f: classes }, root: { type: "box", class: "f", width: 40, height: 40 } }, { features }, out); return out.map((f) => f.message).filter((w) => /\(fill_(ramp|pattern)\)/.test(w)); };
  const radial = { ...ground, "gradient-to": "accent", "gradient-shape": "radial" };
  const dotted = { ...ground, "fill-pattern": "dots" };
  assert.equal(refused(["fill_ramp", "fill_pattern"], dotted).length, 0, "a full image takes a pattern");
  assert.equal(refused(["fill_ramp"], radial).length, 0, "a ramps image takes a radial ramp");
  assert.match(refused(["fill_ramp"], dotted)[0], /fill_pattern/, "a ramps image refuses a pattern");
  assert.match(refused(["fill_ramp"], { ...radial, "gradient-shape": "conic" })[0], /fill_pattern/, "a ramps image refuses the conic ramp");
  assert.match(refused([], radial)[0], /fill_ramp/, "an image without fills refuses a radial ramp");
  assert.match(refused([], { ...ground, "fill-glow": 100 })[0], /fill_ramp/, "an image without fills refuses a glow, which it would draw as a square");
  assert.equal(refused(["fill_ramp"], { ...ground, "fill-glow": 100 }).length, 0, "a ramps image takes a glow");
  assert.equal(refused([], { ...ground, "gradient-to": "accent" }).length, 0, "a plain gradient is LVGL's, in every image");
  assert.equal(refused(null, dotted).length, 0, "a panel that lists no features is not graded");
}
