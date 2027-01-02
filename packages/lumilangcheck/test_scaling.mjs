/* lumilangcheck's cost grows with the document, not with its square. `node packages/lumilangcheck/test_scaling.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";
import { init, schemaErrors } from "./schemacheck.js";
import { withWork } from "./work.js";
import { lumilangSchema } from "#data";

/* `n` labels, each reading its own key and u0, under a state declaring them and n - 1 more nothing reads. */
function bound(n) {
  const labels = Array.from({ length: n }, (_, i) => ({ type: "label", text: `{k${i}}`, hidden: `{k${i} + u0 == 1}` }));
  const cols = [];
  for (let a = 0; a < n; a += 32) cols.push({ type: "col", children: labels.slice(a, a + 32) });
  const state = Object.fromEntries(Array.from({ length: 2 * n }, (_, i) => [i < n ? `k${i}` : `u${i - n}`, 0]));
  return [{ lumilang: 1, id: "s", root: { type: "col", children: [{ type: "col", children: cols.slice(0, 60) }, { type: "col", children: cols.slice(60) }] } }, state];
}
/* Counted in steps of work (work.js), which a busy machine does not change. */
const workOf = (n) => {
  const [doc, state] = bound(n);
  return withWork((work) => {
    const found = check(doc, { state });
    assert.ok(!found.some((f) => f.severity === "error"), `the ${n}-label document is accepted`);
    assert.equal(found.filter((f) => f.message.includes("nothing reads it")).length, n - 1, "every unread key is named once");
    return work.steps;
  }, Infinity);
};
workOf(200);
const [small, large] = [workOf(500), workOf(2000)];
assert.ok(small > 500 && large / small < 4.5, `2000 labels took ${large} steps, ${(large / small).toFixed(1)}x 500's ${small}`);

/* A node condition on anything but `type` turns the per-type schema memo off: each node resolves on its own data. */
const odd = structuredClone(lumilangSchema);
odd.$defs.named = { required: ["id"] };
odd.$defs.node.allOf.push({ if: { properties: { text: { const: "long" } }, required: ["text"] }, then: { $ref: "#/$defs/named" } });
init(odd);
const doc = { lumilang: 1, id: "o", root: { type: "col", children: [{ type: "label", text: "ok" }, { type: "label", text: "long" }] } };
assert.deepEqual(schemaErrors(doc).map((e) => [e.pointer, e.what]), [["#/root/children/1", "`id` is missing"]], "the second label resolves with its own text");
init(lumilangSchema);
assert.deepEqual(schemaErrors(doc), [], "the shipped schema takes both");
console.log(`test_scaling: ok (500 labels ${small} steps, 2000 labels ${large})`);
