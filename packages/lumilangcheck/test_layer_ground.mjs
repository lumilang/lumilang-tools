/* A layer's root carries its own fill: the sheet under it paints nothing. `node packages/lumilangcheck/test_layer_ground.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const layer = (root, extra = {}) => ({ lumilang: 1, id: "g", root: { type: "label", text: "x" }, ...extra,
  layers: [{ id: "s", dismiss: "none", hidden: { $: "open", eq: 0 }, root }] });
const ground = (d) => check(d).filter((f) => f.rule === "layer-ground").map((f) => f.path);
const kid = [{ type: "label", text: "hi" }];

assert.deepEqual(ground(layer({ type: "col", children: kid })), ["layers/0/root"], "a bare col sits on the scrim");
assert.deepEqual(ground(layer({ type: "col", style: { "background-color": "surface-2" }, children: kid })), [], "an inline fill");
assert.deepEqual(ground(layer({ type: "col", class: "card", children: kid }, { classes: { card: { "background-color": "surface-2" } } })), [], "a style's fill");
assert.deepEqual(ground(layer({ type: "col", class: "pad", children: kid }, { classes: { pad: { padding: "1mm" } } })), ["layers/0/root"], "a style with no fill");
assert.deepEqual(ground(layer({ type: "button", text: "OK", on: { tap: { emit: "ok" } } })), [], "a button paints itself");
const comp = (rootStyle) => ({ components: { sheet: { classes: { face: rootStyle }, root: { type: "col", class: "face", children: kid } } } });
assert.deepEqual(ground(layer({ type: "sheet", id: "sh" }, comp({ "background-color": "surface-2" }))), [], "a component root's own fill");
assert.equal(ground(layer({ type: "sheet", id: "sh" }, comp({ padding: "1mm" }))).length, 1, "a component root with no fill");
console.log("test_layer_ground: ok");
