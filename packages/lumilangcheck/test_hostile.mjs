/* Documents that are hostile or merely huge get an answer, not a stack trace or a wait: null, nesting thousands deep, tens of thousands of siblings.
 * `node packages/lumilangcheck/test_hostile.mjs` @req WEB-90 */
import assert from "node:assert/strict";
import { check, checkText, jsonDepth } from "./lumilangcheck.js";

const refused = (findings, rule) => findings.filter((f) => f.severity === "error" && f.rule === rule);

assert.equal(refused(check(null), "schema").length, 1, "null is refused in a sentence");
assert.equal(refused(check(5), "schema").length, 1, "a number is refused in a sentence");

for (const nest of [40, 5000, 300000]) {
  const text = `{"lumilang":1,"id":"d","root":{"type":"box","children":[${"[".repeat(nest)}${"]".repeat(nest)}]}}`;
  const found = refused(checkText(text), "depth");
  assert.equal(found.length, 1, `${nest} levels: one depth refusal`);
  assert.match(found[0].message, /nests \d+ levels deep/);
  assert.ok((found[0].where ?? "").length < 200, "the place named is short");
}
assert.equal(jsonDepth(JSON.parse(`${"[".repeat(100000)}${"]".repeat(100000)}`)), 100000, "depth is counted without recursion");

const wide = 20000;
const began = Date.now();
const doc = { lumilang: 1, id: "wide", root: { type: "col", id: "c", children: Array.from({ length: wide }, (_, i) => ({ type: "label", text: `a${i}` })) } };
assert.equal(refused(check(doc), "schema").length, 0);
assert.ok(Date.now() - began < 15000, `${wide} siblings took ${Date.now() - began} ms: a walk that copies the list of siblings per child is quadratic`);
console.log("test_hostile: ok");
