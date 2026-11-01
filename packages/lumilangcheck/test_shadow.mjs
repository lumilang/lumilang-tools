/* Shadow and glow keys (display-fleet UI-137). `node packages/lumilangcheck/test_shadow.mjs` */
import assert from "node:assert/strict";
import { check, checkBudget, checkCapability, BUDGET_BYTES } from "./lumilangcheck.js";

const doc = (classes, node) => ({ lumilang: 1, id: "s", classes: { f: classes }, root: { type: "box", width: 100, height: 100, children: [node] } });
const box = { type: "box", class: "f", width: 40, height: 40 };
const found = (d) => check(d).filter((f) => f.severity !== "info").map((f) => `${f.severity} ${f.rule}`);
const infos = (d) => check(d).filter((f) => f.severity === "info" && f.rule === "shadow").map((f) => f.what ?? f.message);
const shadow = { "background-color": "surface-1", "shadow-blur": 8, "shadow-y": 4, "shadow-opacity": 30, "shadow-color": "#000000" };

assert.deepEqual(found(doc(shadow, box)), [], "a shadowed box");
assert.deepEqual(found(doc({ "background-color": "surface-1", "shadow-blur": 12, "shadow-spread": 2 }, { ...box, type: "button" })), [], "a glow");
assert.deepEqual(found(doc({ ...shadow, when: { round: { "shadow-blur": 3 } } }, box)), [], "a size class's patch");

/* the schema bounds every value */
for (const bad of [{ "shadow-blur": 65 }, { "shadow-blur": -1 }, { "shadow-spread": 33 }, { "shadow-x": 65 }, { "shadow-y": -65 }, { "shadow-opacity": 101 }, { "shadow-opacity": -1 }, { "shadow-blur": 2.5 }]) {
  assert.ok(found(doc({ ...shadow, ...bad }, box)).includes("error schema"), `refused ${JSON.stringify(bad)}`);
}

/* the forms the panel does not draw are refused, named */
const refused = (node, classes = shadow) => check(doc(classes, node)).filter((f) => f.severity === "error" && f.rule === "shadow");
assert.equal(refused({ type: "line", class: "f", ticks: { count: 12, inner: 30, outer: 45 } }).length, 1, "ticks");
assert.equal(refused({ type: "line", class: "f", points: [[0, 0], [10, 10], [20, 0]] }).length, 1, "a polyline");
assert.equal(refused({ type: "line", class: "f", points: [[0, 0], [10, 10]] }).length, 0, "a two-point line");
assert.equal(refused({ type: "polygon", class: "f", points: [[0, 0], [10, 0], [5, 8]] }).length, 0, "a triangle");

/* told, not refused */
assert.ok(infos(doc(shadow, { type: "polygon", class: "f", points: [[0, 0], [10, 0], [5, 3], [5, 8]] })).some((m) => /not convex/.test(m)), "a concave outline");
assert.ok(infos(doc({ ...shadow, "shadow-opacity": 0 }, box)).some((m) => /opacity. 0/.test(m)), "an opacity of 0");
assert.ok(!infos(doc({ ...shadow, "shadow-opacity": 0, when: { round: { "shadow-opacity": 50 } } }, box)).some((m) => /opacity. 0/.test(m)), "a size class's opacity");
assert.ok(infos(doc(shadow, { type: "arc", class: "f", width: 40, height: 40 })).some((m) => /arc/.test(m)), "an arc");
assert.ok(infos(doc(shadow, { type: "label", text: "x", class: "f" })).some((m) => /glyphs/.test(m)), "a label's is its box's");

/* CSS names get the key that does the job */
const hint = (key) => check({ lumilang: 1, id: "s", root: { type: "box", width: 40, height: 40, [key]: 1 } }).find((f) => f.rule === "schema")?.fix ?? "";
assert.match(hint("box_shadow"), /shadow-blur/, "box_shadow");
assert.match(hint("text_shadow"), /box behind it/, "text_shadow");
assert.match(hint("backdrop_filter"), /cannot blur what is behind/, "backdrop_filter");

/* a node that states a shadow is charged its event */
{
  const cost = (classes, node) => { const out = []; checkBudget({ lumilang: 1, id: "p", classes: { f: classes }, root: node }, { pool_bytes: 1 }, out); return out[0].data.bytes; };
  const flat = cost({ "background-color": "surface-1" }, box);
  assert.equal(cost(shadow, box) - flat, BUDGET_BYTES.shadow, "a shadow is charged");
  assert.equal(cost({ "background-color": "surface-1", when: { compact: { "shadow-blur": 4 } } }, box) - flat, BUDGET_BYTES.shadow, "a size class's shadow is charged");
  const group = { type: "shapes", width: 40, height: 40, children: [{ type: "polygon", class: "f", points: [[0, 0], [10, 0], [5, 8]] }] };
  assert.equal(cost(shadow, group), cost({ "background-color": "surface-1" }, group), "a shape's shadow, in a group's own table, is not charged the pool");
}

/* a panel whose image lacks the shadow refuses it */
{
  const lacking = (features) => { const out = []; checkCapability(doc(shadow, box), { features }, out); return out.filter((f) => /\(shadow\)/.test(f.message)); };
  assert.equal(lacking(["shadow"]).length, 0, "an image with shadows");
  assert.equal(lacking(["fill_ramp"]).length, 1, "an image without");
}

/* a shadow colour is a theme token the panel must have */
{
  const theme = (tokens) => { const out = []; checkCapability(doc({ ...shadow, "shadow-color": "glow_accent" }, box), { features: ["shadow"], tokens }, out); return out.filter((f) => /glow_accent/.test(f.message)); };
  assert.equal(theme(["glow_accent", "surface-1"]).length, 0, "a token the theme has");
  assert.equal(theme(["surface-1"]).length, 1, "a token the theme lacks");
}
console.log("test_shadow: ok");
