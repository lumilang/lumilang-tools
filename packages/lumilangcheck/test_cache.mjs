/* `cache` on a surface (display-fleet UI-94). `node packages/lumilangcheck/test_cache.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const doc = (root) => ({ lumilang: 1, id: "c", root });
const found = (d) => check(d).filter((f) => f.severity !== "info").map((f) => `${f.severity} ${f.rule}`);
const glow = { type: "box", width: "100%", height: "100%", at: [50, 50], cache: true, children: [{ type: "label", text: "x" }] };
const list = { type: "col", id: "list", scroll: "y", children: [{ type: "label", text: "row" }] };

assert.deepEqual(found(doc({ type: "box", children: [glow, list] })), [], "a still backdrop under a list");
assert.deepEqual(found(doc({ type: "shapes", width: 40, height: 40, cache: true, children: [] })), [], "a shapes group");
assert.deepEqual(found(doc({ type: "box", cache: true, children: [list] })), ["warning cache"], "a list inside the copy");
assert.deepEqual(found(doc({ type: "col", id: "l", scroll: "y", cache: true, children: [] })), ["warning cache"],
  "a scrolling surface");
for (const [bad, why] of [[{ ...glow, cache: "yes" }, "a string"], [{ type: "label", text: "x", cache: true }, "a label"]]) {
  assert.ok(found(doc(bad)).some((e) => e === "error schema"), `the schema refuses ${why}`);
}
console.log("test_cache: ok");
