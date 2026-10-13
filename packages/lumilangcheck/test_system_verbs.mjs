/* No checked document sends `sys.` from any trigger (display-fleet SEC-20). `node packages/lumilangcheck/test_system_verbs.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const node = (on, type = "button") => ({ type, id: "b", ...(type === "button" ? { text: "ok" } : {}), on });
const doc = (...children) => ({ lumilang: 1, id: "s", root: { type: "col", children } });
const refusals = (d) => check(d).filter((f) => f.rule === "system-verb");

for (const [on, why] of [[{ tap: "sys.restart" }, "a tap shorthand"], [{ tap: { emit: "sys.wifi" } }, "a tap emit"],
  [{ hold: { emit: "sys.ota_check" } }, "a hold"], [{ hold: "sys.netsetup" }, "a hold shorthand"]]) {
  const found = refusals(doc(node(on)));
  assert.equal(found.length, 1, `${why} naming sys. is refused`);
  assert.equal(found[0].severity, "error");
}
assert.equal(refusals(doc(node({ change: { emit: "sys.wifi.scan" } }, "slider"))).length, 1, "a change");
assert.equal(refusals({ lumilang: 1, id: "s", root: { type: "col", children: [{ type: "repeat", count: 2, children: [node({ tap: "sys.lock" })] }] } }).length, 1,
  "a repeat's child");
assert.deepEqual(refusals(doc(node({ tap: "light.toggle" }), node({ tap: { emit: "system.reboot" } }))), [],
  "a verb that is not `sys.` stays the app's");
assert.deepEqual(refusals(doc({ type: "label", text: "sys.restart" })), [], "text that reads sys. is text");
assert.deepEqual(refusals({ lumilang: 1, id: "s", on: { swipe: { left: { emit: "sys.back" } } }, root: { type: "label", text: "x" } }), [],
  "the document swipe is checkSwipe's, said once");
console.log("test_system_verbs: ok");
