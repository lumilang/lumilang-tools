/* A text field's rules (display-fleet UI-106). `node packages/lumilangcheck/test_input.mjs` */
import assert from "node:assert/strict";
import { INPUT_MAX_FIELDS, check } from "./lumilangcheck.js";

const doc = (...fields) => ({ lumilang: 1, id: "t", root: { type: "col", children: fields } });
const field = (more) => ({ type: "input", id: "name", on: { submit: "name.set" }, ...more });
const findings = (d, severity = "error") => check(d).filter((f) => f.severity === severity).map((f) => `${f.rule}: ${f.message}`);

assert.deepEqual(findings(doc(field({ placeholder: "Name", value: { $: "name" }, max_length: 24 }))), [], "a plain field");
assert.deepEqual(findings(doc(field({ kind: "pin", value: "0420", min_length: 4, max_length: 8 }))), [], "a pin keeps its leading zero");
assert.deepEqual(findings(doc(field({ on: { submit: { nav: "next" } } }))), [], "enter may navigate");
assert.ok(findings(doc({ type: "input", on: { submit: "x" } })).some((e) => e.startsWith("schema")), "a field needs an id");
assert.ok(findings(doc(field({ max_length: 65 }))).some((e) => e.startsWith("schema")), "max_length is at most 64");
assert.ok(findings(doc(field({ kind: "email" }))).some((e) => e.startsWith("schema")), "kind is closed");
assert.ok(findings(doc(field({ kind: "password", value: "hunter2" }))).some((e) => e.includes("password field has a `value`")));
assert.ok(findings(doc(field({ kind: "password", value: { $: "pw" } }))).some((e) => e.includes("password field has a `value`")));
assert.ok(findings(doc(field({ min_length: 10, max_length: 4 }))).some((e) => e.includes("min_length 10 is more than max_length 4")));
assert.ok(findings(doc(field({ value: "abcdef", max_length: 4 }))).some((e) => e.includes("past max_length 4")));
assert.ok(findings(doc(field({ kind: "pin", value: "12a4" }))).some((e) => e.includes("not digits only")));
assert.ok(findings(doc(field({ on: { submit: { set: { a: 1 }, emit: "x" } } }))).some((e) => e.includes("both `set` and `emit`")));
assert.ok(findings(doc({ type: "input", id: "q" }), "warning").some((e) => e.includes("no on.submit")));
const repeated = { lumilang: 1, id: "t", root: { type: "col", children: [{ type: "repeat", count: 2, children: [field({})] }] } };
assert.ok(findings(repeated).some((e) => e.includes("inside a `repeat`")));
const many = doc(...Array.from({ length: INPUT_MAX_FIELDS + 1 }, (_, index) => field({ id: `f${index}` })));
assert.ok(findings(many).some((e) => e.includes(`past ${INPUT_MAX_FIELDS}`)));
assert.deepEqual(findings({ ...doc(field({})), classes: { f: { border_color: "accent" } }, root: { type: "col", children: [
  field({ while: [{ state: "edited", border_color: "accent" }] })] } }), [], "the edited look");
assert.deepEqual(findings(doc(field({ kind: "number", value: 21.5, min: 5, max: 30, decimals: 1 }))), [], "a number field");
assert.deepEqual(findings(doc(field({ kind: "number", value: { $: "setpoint" }, min: -20, max: 40 }))), [], "a bound, signed number field");
assert.deepEqual(findings(doc(field({ kind: "number" })), "warning"), [], "a number field with the default range");
assert.ok(findings(doc(field({ kind: "number", decimals: 4 }))).some((e) => e.startsWith("schema")), "decimals is at most 3");
assert.ok(findings(doc(field({ kind: "number", min: 10, max: 10 }))).some((e) => e.includes("min 10 is not below max 10")));
assert.ok(findings(doc(field({ kind: "number", value: 120 }))).some((e) => e.includes("outside min 0 to max 100")));
assert.ok(findings(doc(field({ kind: "number", value: "12" }))).some((e) => e.includes("number field has text")));
assert.ok(findings(doc(field({ value: 12 }))).some((e) => e.includes("text field has a number")));
assert.ok(findings(doc(field({ kind: "pin", max: 9 })), "warning").some((e) => e.includes("on a pin field")));
assert.ok(findings(doc(field({ kind: "number", min_length: 2 })), "warning").some((e) => e.includes("min_length on a number field")));
const modes = ["off", { value: "heat", label: "Heat" }, { value: "cool", label: "Cool" }];
assert.deepEqual(findings(doc(field({ kind: "select", options: modes, value: { $: "mode" } }))), [], "a select");
assert.deepEqual(findings(doc(field({ kind: "segmented", options: modes, value: "heat" }))), [], "a segmented row");
assert.ok(findings(doc(field({ kind: "select" }))).some((e) => e.includes("has no `options`")));
assert.ok(findings(doc(field({ kind: "select", options: ["a", "a"] }))).some((e) => e.includes("is there twice")));
assert.ok(findings(doc(field({ kind: "segmented", options: ["a", "b", "c", "d", "e", "f"] }))).some((e) => e.includes("past 5")));
assert.ok(findings(doc(field({ kind: "select", options: modes, value: "auto" }))).some((e) => e.includes("not one of the options")));
assert.ok(findings(doc(field({ kind: "select", options: ["only"] }))).some((e) => e.startsWith("schema")), "two options at least");
assert.ok(findings(doc(field({ options: modes })), "warning").some((e) => e.includes("on a text field")));
console.log("test_input: ok");
