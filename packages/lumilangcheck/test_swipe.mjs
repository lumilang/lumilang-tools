/* A document swipe may carry a local `set` (display-fleet UI-53). `node packages/lumilangcheck/test_swipe.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const doc = (swipe) => ({ lumilang: 1, id: "s", on: { swipe }, root: { type: "label", id: "l", text: { $: "page" } } });
const errors = (d, opts) => check(d, opts).filter((f) => f.severity === "error").map((f) => `${f.rule}: ${f.message}`);
const PAGE = { expr: "page >= 1 ? 0 : page + 1" };
const man = (features) => ({ lumilang: 1, types: ["label"], actions: ["emit", "nav", "set"], features });

assert.deepEqual(errors(doc({ left: { emit: "page.next" } })), [], "the emit-only form is unchanged");
assert.deepEqual(errors(doc({ left: { set: { page: PAGE }, emit: "page.next" }, right: { set: { page: 0 } } })), [],
  "a set with an expr, a literal set, and either beside an emit");
assert.deepEqual(errors(doc({ up: { set: { mode: "home", dim: true } } })), [], "a string and a boolean literal");

for (const [swipe, why] of [[{ left: {} }, "an empty action"], [{ left: { set: {} } }, "an empty set"],
  [{ left: { set: { page: { $: "x" } } } }, "a bound set value"], [{ left: { nav: "x", set: { page: 1 } } }, "nav"],
  [{ down: { set: { page: 1 } } }, "down"], [{ left: { set: { "Bad Key": 1 } } }, "a key that is no name"]]) {
  assert.ok(errors(doc(swipe)).some((e) => e.startsWith("schema")), `the schema refuses ${why}`);
}
assert.ok(errors(doc({ left: { set: { page: { expr: "page + i" } } } })).some((e) => e.includes("reads 'i', which has no value at the swipe")),
  "a set expression reads only state");
assert.ok(errors(doc({ left: { set: { page: { expr: "page +" } } } })).length, "a malformed set expression is refused");
assert.ok(errors(doc({ left: { set: { page: 1 }, emit: "sys.back" } })).some((e) => e.startsWith("swipe")),
  "the emit beside a set is held to UI-53");

const both = doc({ left: { set: { page: PAGE }, emit: "page.next" } });
assert.deepEqual(errors(both, { manifest: man(["swipe", "swipe_set"]) }), []);
assert.ok(errors(both, { manifest: man(["swipe"]) }).some((e) => e.includes("needs swipe_set")),
  "a panel without swipe_set is told its set would be dropped");
assert.deepEqual(errors(doc({ left: { emit: "page.next" } }), { manifest: man(["swipe"]) }), [],
  "an emit-only swipe needs no swipe_set");
console.log("test_swipe: ok");
