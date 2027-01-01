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
// A list of texts: an item is shown and compared as it is on the panel, so only arithmetic with it, or a compare with a number, computes nothing.
const listed = (prop, value, names = ["A", "B"], inner = null) => check({ lumilang: 1, id: "l", root: { type: "col", children: [{ type: "repeat", count: 2, binding: { s: { $: "names" } },
  children: [inner ?? { type: "label", text: "x", [prop]: value }] }] } }, { state: { names, nums: [1, 2] } }).filter((f) => f.message.includes("values that are not numbers")).length;
for (const [prop, value] of [["text", "{i+1} {s}"], ["text", "{s=='A' ? 'x' : 'y'}"], ["text", "{s ? s : 'none'}"], ["text", "{s=='A' ? i + 1 : 0}"], ["hidden", "{s=='A'}"], ["hidden", "{s=='A' || i==1}"], ["text", "{s=='A' ? s : i}"], ["text", "{(s=='A') + 1}"], ["text", "{fixed(s, 1)}"], ["text", "{pad(s, 2)}"], ["hidden", "{!s}"], ["hidden", "{i >= 2 || (s=='B')}"]]) {
  assert.equal(listed(prop, value), 0, `${prop} ${value} reads a text as a text`);
  assert.equal(listed(prop, value, ["A", 2]), 0, `${prop} ${value} reads texts and numbers`);
}
for (const [prop, value] of [["text", "{s + 1}"], ["text", "{i+1} {s} {s * 2}"], ["text", "{max(s, 2)}"], ["text", "{s < 3 ? 'a' : 'b'}"], ["hidden", "{s == 1}"],
  ["text", "{s==1 ? 'a' : 'b'}"], ["hidden", "{1 == s}"], ["hidden", "{s==1 || i}"], ["hidden", "{(s==1) && !i}"], ["hidden", "{s != -1 || i}"], ["text", "{fixed(s, 1) + 1}"], ["text", "{fixed(2, s)}"], ["text", "{(s=='A' ? s : 0) + 1}"], ["text", "{(s || 0) * 2}"]]) {
  assert.equal(listed(prop, value), 1, `${prop} ${value} reads a text as a number`);
  assert.equal(listed(prop, value, [1, 2]), 0, `${prop} ${value} over numbers`);
}
assert.equal(listed("text", "{i+1} {s}", [{ a: 1 }, null]), 1, "an item that is no text and no number");
const inGroup = (text, inner) => listed("", "", ["A", "B"], { type: "shapes", width: 50, height: 50, children: [{ type: "repeat", count: 2, as: "k", ...inner, children: [{ type: "label", at: [50, 50], text }] }] });
assert.equal(inGroup("{s=='A' ? 'x' : 'y'}", {}), 0, "a repeat inside reads the outer list's texts");
assert.equal(inGroup("{s + 1}", { binding: { s: { $: "nums" } } }), 0, "a repeat inside binds the name to numbers");
console.log("test_repeat: ok");
