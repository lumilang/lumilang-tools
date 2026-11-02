/* A label's `text` as a list of parts (UI-132): what lumilangcheck accepts, what it refuses and the words it says,
 * the keys and expressions a part reads, and what the list costs.
 * `node packages/lumilangcheck/test_text_list.mjs` */
import assert from "node:assert/strict";
import { check, checkBudget } from "./lumilangcheck.js";

const doc = (text, extra = {}) => ({ lumilang: 1, id: "t", root: { type: "col", width: "fill", height: "fill", children: [{ type: "label", id: "x", text, ...extra }] } });
const state = { home: 2, people: 4, t: 425, name: "Anna" };
const found = (d, s = state) => check(d, { state: s });
const errors = (d, s) => found(d, s).filter((f) => f.severity === "error");
const says = (d, words, s) => errors(d, s).some((f) => f.message.includes(words));
const CLOCK = [{ expr: "floor(t / 60)", digits: 2 }, ":", { expr: "wrap(t, 60)", digits: 2 }];

for (const [text, why] of [
  [["home ", { $: "home" }, " of ", { $: "people" }, " home"], "keys and words"],
  [CLOCK, "a time from minutes"], [[{ $: "name" }, "!"], "a string key"], [[{ $: "home", digits: 2 }], "one padded number"],
  [["T ", { $: "t", step: 0.1 }, " C"], "a step"], [["a", "b", "c", "d", "e", "f", "g", { $: "home" }], "eight parts"],
]) assert.deepEqual(errors(doc(text)), [], `${why} is accepted`);

const refused = [
  [[], "this text list is empty", "an empty list"],
  [["a", "b", "c", "d", "e", "f", "g", "h", { $: "home" }], "has 9 parts", "nine parts"],
  [["a", ["b"]], "is a list", "a nested list"],
  [["a", 7], "is a number", "a number"],
  [["a", { $: "home", min: 0 }], "has `min`", "min on a part"],
  [["a", { $: "home", ease: "follow" }], "has `ease`", "ease on a part"],
  [["a", { $: "home", then: "x" }], "has `then`", "a pick as a part"],
  [["a", { $: "home", expr: "home" }], "both `$` and `expr`", "both"],
  [["a", {}], "neither `$` nor `expr`", "an empty part"],
  [["a", { $: "home", digits: 11 }], "`digits` 11", "digits past 10"],
  [["a", { $: "home", digits: 0 }], "`digits` 0", "digits 0"],
  [["a", { $: "home", step: 0 }], "`step` 0", "step 0"],
  [["a", { $: "home", step: "0.1" }], "`step` \"0.1\"", "step a string"],
  [["x".repeat(60), "y".repeat(40), { $: "home" }], "hold 100 bytes", "literals past 96 bytes"],
  [["é".repeat(50), { $: "home" }], "hold 100 bytes", "literals past 96 bytes in UTF-8"],
  [[{ expr: "tick" }], "never changes here", "tick in an expression"],
  [[{ expr: "zz +" }], "ends too early", "a broken expression"],
];
for (const [text, words, why] of refused) assert.ok(says(doc(text), words), `${why} is refused with "${words}": ${JSON.stringify(errors(doc(text)).map((f) => f.message))}`);
assert.ok(errors(doc([{ $: "gone" }]), state).some((f) => f.rule === "binding"), "an undeclared key in a part is refused");
assert.ok(errors(doc([{ expr: "gone + 1" }]), state).some((f) => f.rule === "binding"), "an undeclared name in a part's expression is refused");

const bare = errors(doc({ expr: "home + ' of ' + people" }));
assert.ok(bare.some((f) => f.message.includes("a bare `expr` is not computed here") && f.fix.includes("list")), `a bare expr in text names the list: ${JSON.stringify(bare)}`);
assert.ok(errors({ lumilang: 1, id: "t", root: { type: "box", children: [{ type: "toggle", value: { expr: "home" } }] } }).some((f) => f.message.includes("a bare `expr`") && !f.fix.includes("list")),
  "another property's bare expr keeps its own fix");

const some = errors(doc([{ $: "name", digits: 2 }, "x".repeat(96)]));
assert.deepEqual(some, [], "96 literal bytes is the limit, and it fits");
assert.ok(found(doc(["a", "b"])).some((f) => f.severity === "warning" && f.data?.code === "text-list-literal"), "a list of strings only is a warning");
for (const [text, kid] of [[["Go ", { $: "home" }], "button"], [["V ", { $: "home" }], "arc"]]) {
  assert.deepEqual(errors({ lumilang: 1, id: "t", root: { type: "col", children: [{ type: kid, text }] } }), [], `a ${kid}'s text may be a list`);
}
assert.deepEqual(errors({ lumilang: 1, id: "t", root: { type: "shapes", width: 100, height: 100, children: [{ type: "label", text: ["n ", { $: "home" }], at: [50, 50] }] } }), [], "a group label may be a list");
assert.ok(errors({ lumilang: 1, id: "t", root: { type: "shapes", width: 100, height: 100, children: [{ type: "label", text: ["n ", { $: "home" }], width: 10 }] } }).length > 0, "a group label with a size is still refused");

/* In a row beside another text, a list whose width moves is a warning until the label holds its width. */
const row = (extra) => ({ lumilang: 1, id: "t", root: { type: "row", children: [{ type: "label", id: "a", text: ["n ", { $: "home" }], ...extra }, { type: "label", text: "x" }] } });
assert.ok(found(row({})).some((f) => f.rule === "stable-text"), "a list in a row warns that its width moves");
assert.ok(!found(row({ reserve: "n 00" })).some((f) => f.rule === "stable-text"), "and not with a reserve");

/* A part's key is read where it is placed: a repeat's index and its own binding. */
const repeated = { lumilang: 1, id: "t", root: { type: "col", children: [{ type: "repeat", count: 3, children: [{ type: "label", text: ["#", { expr: "i + 1" }] }] }] } };
assert.deepEqual(errors(repeated), [], "a part reads a repeat's index");

/* Cost: a list is charged its literals, 64 a key, 20 an expression, at most 129. */
const cost = (text) => { const out = []; checkBudget({ lumilang: 1, id: "t", root: { type: "label", ...(text === undefined ? {} : { text }) } }, { pool_bytes: 1 }, out); return out; };
const bytesOf = (text) => cost(text).find((f) => f.rule === "budget" && f.severity === "error").data.bytes;
const base = bytesOf(undefined);
assert.equal(bytesOf(["ab", { $: "k" }]) - base, 1 + 2 + 64, "literals and a key");
assert.equal(bytesOf([{ expr: "k" }, ":", { expr: "j", digits: 2 }]) - base, 1 + 20 + 1 + 20, "expressions");
assert.equal(bytesOf([{ $: "a" }, { $: "b" }, { $: "c" }]) - base, 129, "at most a whole line");
assert.equal(bytesOf(["é", { $: "k" }]) - base, 1 + 6 + 64, "a literal as the panel counts it, escapes included");

console.log("test_text_list: ok");
