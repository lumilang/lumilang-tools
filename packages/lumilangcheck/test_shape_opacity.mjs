/* A shape's own `opacity` binds in a `shapes` group and nowhere else (display-fleet UI-50).
 * `node packages/lumilangcheck/test_shape_opacity.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const ink = { "fill-color": "accent", "background-color": "accent", "stroke-color": "accent", "stroke-width": 3, color: "accent" };
const kinds = {
  box: { type: "box", width: 20, height: 20 },
  path: { type: "path", width: 20, height: 20, d: "M 10 10 L 90 10 L 50 90 Z" },
  polygon: { type: "polygon", width: 20, height: 20, points: [[10, 10], [90, 10], [50, 90]] },
  line: { type: "line", width: 20, height: 20, points: [[10, 10], [90, 90]] },
  label: { type: "label", text: "Fade" },
};
const group = (kid, classes = { ink }) => ({ lumilang: 1, id: "o", classes,
  root: { type: "shapes", width: "100%", height: "100%", children: [kid] } });
const errors = (d) => check(d).filter((f) => f.severity === "error").map((f) => f.rule);
const used = (kind) => (kind === "path" ? { ink: { "fill-color": "accent" } } : kind === "label" ? { ink: { color: "accent" } }
  : kind === "line" ? { ink: { "stroke-color": "accent", "stroke-width": 3 } } : kind === "box" ? { ink: { "background-color": "accent" } } : { ink: { "fill-color": "accent" } });

for (const [kind, node] of Object.entries(kinds)) {
  for (const opacity of ["{50 + 40 * sin(g.uptime / 300)}", "{fade * 100}", { expr: "fade * 100", ease: {} }, 40]) {
    assert.deepEqual(errors(group({ ...node, class: "ink", opacity }, used(kind))), [], `a ${kind}'s own opacity ${JSON.stringify(opacity)}`);
  }
}
assert.deepEqual(errors(group({ type: "repeat", count: 8, children: [{ ...kinds.polygon, class: "ink", opacity: "{i * 12}" }] }, used("polygon"))), [],
  "a repeat's copies fade by their index");
assert.ok(errors(group({ ...kinds.polygon, class: "ink", opacity: "{50 +}" }, used("polygon"))).length, "a broken expression is refused");
assert.ok(errors(group({ ...kinds.polygon, class: "ink" }, { ink: { "fill-color": "accent", opacity: "{fade * 100}" } })).includes("schema"),
  "a class's opacity stays a fixed number");
assert.ok(errors({ lumilang: 1, id: "w", root: { type: "box", width: 40, height: 40, opacity: "{fade * 100}" } }).includes("schema"),
  "a widget's opacity stays a fixed number");
assert.ok(errors({ lumilang: 1, id: "w", root: { type: "box", width: 40, height: 40, style: { opacity: "{fade * 100}" } } }).includes("schema"),
  "a widget's style opacity stays a fixed number");
assert.ok(errors(group({ ...kinds.polygon, class: "ink", opacity: 140 }, used("polygon"))).includes("schema"), "a fixed opacity stays within 0-100");
console.log("shape opacity: ok");
