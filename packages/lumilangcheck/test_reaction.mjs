/* Only an input runs an action (display-fleet FMT-16): every `on` key is classed, and a watcher with an
 * action is refused in its own words. `node packages/lumilangcheck/test_reaction.mjs` */
import assert from "node:assert/strict";
import { TRIGGERS, lumilangSchema, line } from "./lumilangcheck.js";
import { check } from "./lumilangcheck.js";
import { ACTION_KEYS } from "./looks.js";

const errors = (doc) => check(doc).filter((finding) => finding.severity === "error");
const box = (on) => ({ lumilang: 1, id: "r", root: { type: "box", id: "b", on } });

/* Every `on` the schema declares names only classed triggers, so a new one cannot arrive unjudged. */
const named = new Set();
(function collect(schema) {
  if (Array.isArray(schema)) return schema.forEach(collect);
  if (!schema || typeof schema !== "object") return;
  for (const key of Object.keys(schema.properties?.on?.properties ?? {})) named.add(key);
  Object.values(schema).forEach(collect);
})(lumilangSchema);
assert.deepEqual([...named].sort(), Object.keys(TRIGGERS).sort(), "TRIGGERS classes exactly the schema's `on` keys");

const planted = errors(box({ change: { $: "k", set: { k: "{k + 1}" } } }));
assert.deepEqual(planted.map(line), ["root/on/change: on.change watches `k` and has `set`: a state change would run an action: "
  + "the document is refused: an action a change starts could start itself again, and LumiLang never loops on its own state. "
  + "Put the action on a tap, or write the result into the state from outside."], "the planted document, in exactly these words");
assert.equal(planted[0].rule, "reaction");
assert.equal(planted[0].ref, "FMT-16");

for (const watch of [{ change: { $: "k" } }, { change: { expr: "k > 2" } }]) {
  for (const action of [{ set: { k: 1 } }, { emit: "x" }, { nav: "x" }]) {
    const found = errors(box({ change: { ...watch.change, ...action, opacity: { to: 50 } } }));
    assert.deepEqual(found.map((finding) => finding.rule), ["reaction"], `${JSON.stringify({ ...watch.change, ...action })}: refused once, by reaction`);
  }
}
assert.match(errors(box({ change: { $: "k", set: { k: 1 }, emit: "x" } }))[0].message, /has `set` and `emit`/, "every action is named, in the document's order");
assert.deepEqual(errors(box({ unclassed: { set: { k: 1 } } })).map((finding) => finding.rule), ["reaction"], "a trigger missing from TRIGGERS is a watcher");

/* A word for a tap is not a watcher: the one refusal says to write `tap`. */
for (const word of ["press", "click"]) for (const action of [{ set: { k: 1 } }, { emit: "x" }, { set: { k: 1 }, emit: "x" }]) {
  const found = errors(box({ [word]: action }));
  assert.deepEqual(found.map((finding) => [finding.rule, finding.fix]), [["schema", "Write `tap`"]], `on.${word} ${JSON.stringify(action)}`);
}

/* Inputs keep their actions: a control's own change, a tap, and a watched change that only moves. */
const slider = { lumilang: 1, id: "s", root: { type: "slider", id: "v", value: { $: "v" }, on: { change: { set: { v: "{v}" } } } } };
assert.deepEqual(errors(slider), [], "a slider's own on.change set is an input");
assert.deepEqual(errors(box({ tap: { set: { k: "{k + 1}" } }, change: { $: "k", opacity: { to: 50 }, duration: 200 } })), [], "a tap and a moving watch");

/* The schema says the same to any standard validator. */
const object = lumilangSchema.$defs.change_action.oneOf.find((branch) => branch.type === "object");
assert.deepEqual(object.then.not.anyOf.map((clause) => clause.required[0]).sort(), [...ACTION_KEYS].sort(), "the schema refuses every action on a watch");
console.log("test_reaction: ok");
