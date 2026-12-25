/* A held stepper's rules (display-fleet UI-108). `node packages/lumilangcheck/test_repeat.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const doc = (node) => ({ lumilang: 1, id: "t", root: { type: "col", children: [node] } });
const findings = (d) => check(d).filter((f) => f.severity === "error").map((f) => `${f.rule}: ${f.message}`);
const step = { set: { t: "{clamp(t + 1, 5, 30)}" } };

assert.deepEqual(findings(doc({ type: "button", id: "up", text: "+", on: { tap: step, repeat: step } })), [], "a stepper");
assert.deepEqual(findings(doc({ type: "button", id: "up", text: "+", on: { tap: "t.up", repeat: "t.up" } })), [], "an emitting stepper");
assert.ok(findings(doc({ type: "button", id: "up", text: "+", on: { repeat: step } })).some((e) => e.includes("on.repeat without on.tap")));
assert.ok(findings(doc({ type: "button", id: "up", text: "+", on: { tap: step, repeat: 5 } })).some((e) => e.startsWith("schema")), "repeat is an action");
assert.ok(findings(doc({ type: "button", id: "up", text: "+", on: { tap: step, repeat: step, hold: "x" } })).some((e) => e.includes("on.repeat and on.hold")));
for (const type of ["box", "row", "col"]) {   // only a button runs the held run
  assert.ok(findings(doc({ type, id: "up", on: { tap: step, repeat: step } })).some((e) => e.includes(`on.repeat on a ${type}`)), `a ${type} runs no repeat`);
}
// A tap's set inside a repeat node reads the tapped instance's i, total and binding names (display-fleet UI-51); outside one it is refused.
const keys = (set) => ({ lumilang: 1, id: "k", root: { type: "col", children: [{ type: "repeat", count: 3, binding: { v: { $: "vals" } }, children: [
  { type: "box", id: "key", on: { tap: { set } } }] }] } });
assert.deepEqual(findings(keys({ bin: "{i}", far: "{total - i + v}" })), [], "a repeated key's set reads its i, total and binding name");
assert.ok(findings(doc({ type: "box", id: "key", on: { tap: { set: { bin: "{i}" } } } })).some((e) => e.includes("reads 'i', which has no value at the tap")),
  "outside a repeat a set has no i");
console.log("test_repeat: ok");
