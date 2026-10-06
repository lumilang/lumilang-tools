/* A document's `shared` keys (PRO-7): in the schema, not a global, noted when unused. `node packages/lumilangcheck/test_shared.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const doc = (shared, extra = {}) => ({ lumilang: 1, id: "t", ...(shared ? { shared } : {}), ...extra,
  root: { type: "col", id: "r", children: [{ type: "label", id: "l", text: { $: "page" } },
    { type: "box", id: "b", width: 40, height: 40, on: { tap: { set: { page: 1 } } } }] } });
const all = (d) => check(d).map((f) => `${f.severity}: ${f.message}`);
const errors = (d) => all(d).filter((m) => m.startsWith("error"));

assert.deepEqual(errors(doc(["page"])), [], "a state key the document reads and writes may be shared");
assert.ok(all(doc(["nothing"])).some((m) => m.startsWith("info") && m.includes("is shared and nothing reads or writes it")));
assert.ok(errors(doc(["g.time.hour"], { globals: { "g.time.hour": 1 } })).some((m) => m.includes("is a global")));
assert.ok(errors(doc(["a", "b", "c", "d", "e"])).length > 0, "at most four");
assert.ok(errors(doc(["page", "page"])).length > 0, "a key once");
assert.ok(errors(doc(["k".repeat(32)])).length > 0, "a key a panel can hold: 31 bytes");
assert.ok(errors(doc([1])).length > 0, "names only");
console.log("test_shared: ok");
