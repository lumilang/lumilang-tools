/* Shadow and glow keys (display-fleet UI-137). `node packages/lumilangcheck/test_shadow.mjs` */
import assert from "node:assert/strict";
import { check, checkCapability } from "./lumilangcheck.js";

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
/* a glow past the box its parent clips it to is said, with its edge and classes (UI-189) */
{
  const glow = { "shadow-color": "danger", "shadow-blur": 20, "shadow-spread": 6 };
  const placed = (child, box = {}) => ({ lumilang: 1, id: "s", classes: { lamp: glow },
    root: { type: "box", width: "fill", height: "fill", children: [{ type: "box", at: [50, 50], width: 200, height: 200, padding: 0, ...box, children: [child] }] } });
  const clipped = (d) => check(d).filter((f) => f.severity === "warning" && f.rule === "shadow").map((f) => f.what ?? f.message);
  const lamp = { type: "box", class: "lamp", at: [50, 10], width: "10%", height: "10%" };
  assert.match(clipped(placed(lamp)).join(), /reaches 16 px past its parent box's top edge on every panel/, "a glow 10 px under the top");
  assert.match(clipped(placed({ ...lamp, at: { radius: 40, angle: 180 } })).join(), /left edge/, "a polar place");
  assert.deepEqual(clipped(placed({ ...lamp, at: { radius: 40, angle: 180 } }, { width: 300 })), [], "a polar radius in a 300 x 200 box reads its shorter side");
  assert.match(clipped(placed({ ...lamp, at: [50, 50] }, { when: { compact: { width: 30, height: 30 } } })).join(), /edge on compact and compact wide panels:/, "a size class that shrinks the box");
  assert.match(clipped(placed({ ...lamp, at: [50, 70], style: { "shadow-y": 60 } })).join(), /36 px past its parent box.s bottom edge/, "an offset");
  assert.deepEqual(clipped(placed({ ...lamp, at: [50, 50] })), [], "a glow inside");
  assert.deepEqual(clipped(placed({ ...lamp, at: [50, 10] }, { padding: 16, width: 232, height: 232 })), [], "padding that holds it");
  assert.deepEqual(clipped(placed({ ...lamp, hidden: true })), [], "a hidden node");
  assert.deepEqual(clipped(placed({ ...lamp, style: { "shadow-opacity": 0 } })), [], "an opacity of 0");
  assert.deepEqual(clipped(placed({ ...lamp, at: [50, "{y}"] })), [], "a bound place");
  assert.deepEqual(clipped(placed({ ...lamp, width: "6mm" })), [], "a size in mm");
  assert.deepEqual(clipped(placed(lamp, { width: "fill" })), [], "a parent it cannot size");
  assert.deepEqual(clipped({ lumilang: 1, id: "s", classes: { lamp: glow }, root: { type: "box", width: 200, height: 200, children: [lamp] } }), [], "the root's child");
}
console.log("test_shadow: ok");
