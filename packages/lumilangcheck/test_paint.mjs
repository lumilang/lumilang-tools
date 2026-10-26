/* Procedural fill keys (display-fleet UI-134). `node packages/lumilangcheck/test_paint.mjs` */
import assert from "node:assert/strict";
import { check, checkBudget, checkCapability, BUDGET_BYTES } from "./lumilangcheck.js";

const doc = (classes, node = { type: "box", class: "f", width: 40, height: 40 }) => ({ lumilang: 1, id: "p", classes: { f: classes }, root: node });
const found = (d) => check(d).filter((f) => f.severity !== "info").map((f) => `${f.severity} ${f.rule}`);
const ground = { background_color: "surface_1" };

assert.deepEqual(found(doc({ ...ground, gradient_to: "accent", gradient_shape: "radial", gradient_via: "heat", gradient_via_at: 30, fill_dither: false })), [], "a three-stop radial");
assert.deepEqual(found(doc({ ...ground, gradient_to: "accent", gradient_shape: "conic", fill_grain: 8, fill_seed: 7 })), [], "a grained conic");
assert.deepEqual(found(doc({ ...ground, fill_pattern: "lines", fill_color: "outline", fill_level: 20, fill_pitch: "0.6mm", fill_angle: 135, fill_jitter: 30, fill_alpha: 60 })), [], "lines");
assert.deepEqual(found(doc({ ...ground, fill_pattern: "dots", fill_pitch: 8 })), [], "dots");
for (const p of ["streaks", "rings", "grid"]) assert.deepEqual(found(doc({ ...ground, fill_pattern: p, fill_seed: 1 })), [], p);
assert.deepEqual(found(doc({ ...ground, fill_pattern: "spokes", fill_count: 24 })), [], "spokes");
assert.deepEqual(found(doc({ ...ground, gradient_to: "accent", gradient_direction: "to_bottom", fill_dither: true })), [], "a dithered linear ramp");
assert.deepEqual(found({ lumilang: 1, id: "p", classes: { f: { ...ground, fill_pattern: "dither" } }, root: { type: "shapes", class: "f", width: 40, height: 40, children: [] } }), [], "a shapes ground");

/* the schema bounds every value */
for (const bad of [{ gradient_shape: "spiral" }, { gradient_via_at: 0 }, { gradient_via_at: 100 }, { fill_grain: 21 }, { fill_seed: 256 }, { fill_pattern: "waves" },
  { fill_level: 0 }, { fill_level: 100 }, { fill_pitch: 1 }, { fill_pitch: 65 }, { fill_angle: 30 }, { fill_angle: 180 }, { fill_jitter: 101 }, { fill_alpha: 0 }, { fill_count: 1 }, { fill_count: 129 }, { fill_dither: "yes" }]) {
  assert.ok(found(doc({ ...ground, gradient_to: "accent", ...bad })).includes("error schema"), `refused ${JSON.stringify(bad)}`);
}

/* a key whose partner is missing is warned about, once per class */
const warned = (cls) => found(doc(cls));
assert.deepEqual(warned({ ...ground, gradient_via: "heat" }), ["warning fill"], "via with no far stop");
assert.deepEqual(warned({ ...ground, gradient_shape: "radial" }), ["warning fill"], "radial with no far stop");
assert.deepEqual(warned({ ...ground, fill_dither: true }), ["warning fill"], "dither with no ramp");
assert.deepEqual(warned({ ...ground, gradient_to: "accent", gradient_via_at: 40 }), ["warning fill"], "via_at with no via");
assert.deepEqual(warned({ ...ground, fill_seed: 3 }), ["warning fill"], "seed with no grain");
assert.deepEqual(warned({ ...ground, fill_level: 30 }), ["warning fill"], "level with no pattern");
assert.deepEqual(warned({ ...ground, fill_pattern: "dots", fill_angle: 45 }), ["warning fill"], "angle on dots");
assert.deepEqual(warned({ fill_pattern: "lines" }), ["warning fill"], "no near colour");
assert.deepEqual(found(doc({ ...ground, fill_pattern: "lines", when: { round: { fill_pattern: "dots", fill_angle: 45 } } })), ["warning fill"], "a size class's patch is read with its class");

/* none of the keys, none of the findings */
assert.deepEqual(found(doc({ ...ground, gradient_to: "accent" })), [], "an old gradient is as it was");
console.log("test_paint: ok");

/* a node that states a fill is charged its paint record, from its class or a size class's patch of it */
{
  const cost = (classes, node) => { const out = []; checkBudget({ lumilang: 1, id: "p", classes: { f: classes }, root: node }, { pool_bytes: 1 }, out); return out[0].data.bytes; };
  const box = { type: "box", class: "f", width: 40, height: 40 };
  const flat = cost(ground, box);
  assert.equal(cost({ ...ground, fill_pattern: "dots" }, box) - flat, BUDGET_BYTES.fill, "a pattern is charged");
  assert.equal(cost({ ...ground, when: { compact: { fill_grain: 4 } } }, box) - flat, BUDGET_BYTES.fill, "a size class's fill is charged");
  assert.equal(cost({ ...ground, gradient_to: "accent" }, box), flat, "a plain ramp is not");
}

/* a panel whose image lacks the fill refuses it, by kind */
{
  const refused = (features, classes) => { const out = []; checkCapability({ lumilang: 1, id: "p", classes: { f: classes }, root: { type: "box", class: "f", width: 40, height: 40 } }, { features }, out); return out.map((f) => f.message).filter((w) => /\(fill_(ramp|pattern)\)/.test(w)); };
  const radial = { ...ground, gradient_to: "accent", gradient_shape: "radial" };
  const dotted = { ...ground, fill_pattern: "dots" };
  assert.equal(refused(["fill_ramp", "fill_pattern"], dotted).length, 0, "a full image takes a pattern");
  assert.equal(refused(["fill_ramp"], radial).length, 0, "a ramps image takes a radial ramp");
  assert.match(refused(["fill_ramp"], dotted)[0], /fill_pattern/, "a ramps image refuses a pattern");
  assert.match(refused(["fill_ramp"], { ...radial, gradient_shape: "conic" })[0], /fill_pattern/, "a ramps image refuses the conic ramp");
  assert.match(refused([], radial)[0], /fill_ramp/, "an image without fills refuses a radial ramp");
  assert.equal(refused([], { ...ground, gradient_to: "accent" }).length, 0, "a plain gradient is LVGL's, in every image");
  assert.equal(refused(null, dotted).length, 0, "a panel that lists no features is not graded");
}
