/* Decimal at/points coordinates (display-fleet #1404). `node packages/lumilangcheck/test_coords.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

let n = 0;
const doc = (children) => ({ lumilang: 1, id: "t", root: { type: "box", id: "r", width: "fill", height: "fill", children: children.map((c) => ({ ...c, id: `n${n++}` })) } });
const line = (points) => ({ type: "line", id: "l", width: "fill", height: "fill", points });
const label = (at) => ({ type: "label", id: "t", text: "a", at });
const msgs = (children, sev) => check(doc(children)).filter((f) => !sev || f.severity === sev).map((f) => f.message);

assert.deepEqual(msgs([label([45.52, 0.5]), label({ x: 13.5, y: 99.99 }), label({ radius: 20.25, angle: 33.5 })], "error"), []);
assert.deepEqual(msgs([line([[1.5, 2], { x: 3.25, y: 4 }, { radius: 20.5, angle: 90 }])], "error"), []);
for (const bad of ["45.5", null, true, [1], { expr: 5 }]) assert.ok(msgs([label([bad, 1])], "error").length, `at ${JSON.stringify(bad)}`);
assert.ok(msgs([label([101.5, 1])], "error").length && msgs([label([-0.5, 1])], "error").length, "range");
assert.ok(msgs([label([1.255, 1])], "error").some((m) => m.includes("two decimals")));
assert.ok(msgs([line([[1, 2], [3, 4.001]])], "error").some((m) => m.includes("two decimals")));
assert.ok(msgs([label([Number.NaN, 1])], "error").length, "NaN");
assert.ok(msgs([label([Infinity, 1])], "error").length, "Infinity");
const info = msgs([label([{ expr: "31.5" }, 1]), line([[{ expr: "45.52" }, 2], [3, 4]])], "info");
assert.deepEqual(info, ['{"expr": "31.5"} is a constant: an expression costs memory a number does not', '{"expr": "45.52"} is a constant: an expression costs memory a number does not']);
assert.deepEqual(msgs([label([{ expr: "i*2" }, { expr: "150" }, ])], "info"), [], "not constant / out of range");
console.log("test_coords: ok");
