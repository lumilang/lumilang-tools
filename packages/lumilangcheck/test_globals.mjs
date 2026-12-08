/* A document's `globals` held to globals.json, the published contract (UI-89). `node packages/lumilangcheck/test_globals.mjs` */
import assert from "node:assert/strict";
import { globalsData } from "./lumilangcheck.js";
import { check } from "./lumilangcheck.js";
import { readFileSync } from "node:fs";
import * as jsl from "json-schema-library";

const Draft07 = jsl.Draft07 || jsl.default.Draft07;
const shape = JSON.parse(readFileSync(new URL("./contract.schema.json", import.meta.url), "utf8"));
assert.deepEqual(new Draft07(shape).validate(globalsData).map((e) => e.message), [], "globals.json has the contract's shape");
assert.deepEqual(new Draft07(shape).validate({ ...globalsData, keys: { "g.x": { type: "integer" } } }).length > 0, true,
  "a key missing its contract fields is refused");

const doc = (globals, root, extra = {}) => ({ lumilang: 1, id: "t", ...(globals ? { globals } : {}), ...extra,
  root: { type: "col", id: "r", children: [root] } });
const label = (text) => ({ type: "label", id: "l", text });
const errors = (d, opts) => check(d, opts).filter((f) => f.severity === "error").map((f) => f.message);
const all = (d, opts) => check(d, opts).map((f) => `${f.severity}: ${f.message}`);

for (const [k, s] of Object.entries(globalsData.keys)) {
  assert.ok(k.length <= 15 && /^g\.[a-z]/.test(k), `${k}: a g. name of at most 15 bytes, an expr name`);
  assert.ok(["integer", "number", "string"].includes(s.type) && s.since <= globalsData.version, k);
  assert.ok(["stable", "experimental"].includes(s.stability) && s.wanted_when.startsWith(s.declare === "never" ? "never declared" : "declared"), k);
}
assert.ok(globalsData.changelog.some((c) => c.version === globalsData.version), "every version has a changelog entry");
const battery = Object.keys(globalsData.keys).filter((k) => k.startsWith("g.batt."));
assert.deepEqual(battery, ["g.batt.present", "g.batt.level", "g.batt.state", "g.batt.alert", "g.batt.est"], "the five battery keys (UI-125)");
for (const key of battery) assert.ok(globalsData.keys[key].wanted_when === "declared" && globalsData.keys[key].hysteresis, key);
const { hysteresis: _, ...noHysteresis } = globalsData.keys["g.batt.level"];
assert.ok(new Draft07(shape).validate({ ...globalsData, keys: { "g.batt.level": noHysteresis } }).length > 0, "a key without its hysteresis is refused");

const ok = doc({ "g.time.hour": 12 }, label("{g.time.hour}"));
assert.deepEqual(errors(ok), []);
assert.deepEqual(errors(ok, { state: { other: 1 } }).filter((m) => m.includes("undeclared")), [], "a global is not server state");
assert.deepEqual(errors(doc({ "g.time.hour": 12 }, { type: "box", id: "b", hidden: "{g.time.hour >= 18}" })), []);

assert.ok(errors(doc(null, label("{g.time.hour}")))[0].includes("does not declare it"));
assert.ok(errors(doc({ "g.time.hours": 1 }, label("{g.time.hours}"))).length === 1);
assert.ok(check(doc({ "g.time.hours": 1 }, label("{g.time.hours}"))).some((f) => f.fix === "Did you mean 'g.time.hour'?"));
assert.ok(errors(doc({ "g.time.hour": 25 }, label("{g.time.hour}")))[0].includes("outside 0 to 23"));
assert.ok(errors(doc({ "g.time.hour": 1.5 }, label("{g.time.hour}")))[0].includes("not a whole number"));
assert.ok(all(doc({ "g.time.minute": 0 }, label("x"))).some((m) => m.startsWith("info") && m.includes("nothing reads it")));
/* Every bad default is refused, battery keys included (UI-125). */
const batteryDefaults = { "g.batt.present": 0, "g.batt.level": 0, "g.batt.state": 0, "g.batt.alert": 0, "g.batt.est": 1 };
const meter = (globals) => doc(globals, { type: "box", id: "b", hidden: `{${battery.join(" + ") + " < 0"}}` });
assert.deepEqual(errors(meter(batteryDefaults)), []);
for (const [key, bad, says] of [["g.batt.level", 101, "outside 0 to 100"], ["g.batt.level", -1, "outside 0 to 100"],
  ["g.batt.state", 5, "outside 0 to 4"], ["g.batt.alert", 1.5, "not a whole number"], ["g.batt.est", "1", "not a whole number"],
  ["g.batt.present", true, "not a whole number"]]) {
  assert.deepEqual(errors(meter({ ...batteryDefaults, [key]: bad })).map((message) => message.includes(says)), [true], `${key}: ${JSON.stringify(bad)}`);
}
/* The Android app's screen keys (APP-12, APP-27): a wallpaper's declaration passes, and a panel that does not feed them warns. */
const wallpaper = doc({ "g.screen.locked": 0, "g.screen.pages": 1, "g.screen.scroll": 0, "g.screen.page": 0, "g.screen.way": 0 },
  { type: "box", id: "b", hidden: "{g.screen.scroll * g.screen.pages + g.screen.page + g.screen.way + g.screen.locked > 99}" });
assert.deepEqual(errors(wallpaper), []);
assert.ok(errors(doc({ "g.screen.scroll": 1.5 }, label("{g.screen.scroll}")))[0].includes("outside 0 to 1"));
assert.ok(all(wallpaper, { manifest: { globals: [] } }).some((m) => m.startsWith("warning") && m.includes("does not supply 'g.screen.scroll'")));
/* A number or string key's default is held to its type too; planted, as no shipped key has one. */
globalsData.keys["g.test.ratio"] = { type: "number", min: 0, max: 1 };
globalsData.keys["g.test.name"] = { type: "string" };
try {
  const typed = (globals) => errors(doc(globals, { type: "label", id: "l", text: "{g.test.name}", hidden: "{g.test.ratio > 0}" }));
  assert.deepEqual(typed({ "g.test.ratio": 0.5, "g.test.name": "kitchen" }), []);
  assert.ok(typed({ "g.test.ratio": "0.5", "g.test.name": "kitchen" }).some((m) => m.includes("not a number")));
  assert.ok(typed({ "g.test.ratio": 0.5, "g.test.name": 3 }).some((m) => m.includes("not a string")));
} finally {
  delete globalsData.keys["g.test.ratio"];
  delete globalsData.keys["g.test.name"];
}

const setter = { type: "box", id: "b", on: { tap: { set: { "g.time.hour": 3 } } } };
assert.ok(errors(doc({ "g.time.hour": 12 }, setter)).some((m) => m.includes("a global the panel supplies")));
const dragger = { type: "box", id: "b", width: 100, height: 100, drag: { x: { set: "g.time.hour", min: 0, max: 23 } } };
assert.ok(errors(doc({ "g.time.hour": 12 }, dragger)).some((m) => m.includes("a global the panel supplies")));

assert.ok(all(ok, { state: { "g.time.hour": 3 } }).some((m) => m.startsWith("warning") && m.includes("is a global the panel supplies")));
assert.ok(all(ok, { manifest: { globals: [] } }).some((m) => m.startsWith("warning") && m.includes("shows the default, 12")));
assert.ok(!all(ok, { manifest: { globals: ["g.time.hour"] } }).some((m) => m.includes("shows the default")));

/* Inside a component a declared global is never scoped; an instance named g keeps its own keys. */
const comp = (id) => ({ lumilang: 1, id: "t", globals: { "g.time.hour": 12 },
  components: { clock: { root: { type: "label", text: "{g.time.hour}" } } },
  root: { type: "col", id: "r", children: [{ type: "clock", id }] } });
assert.deepEqual(errors(comp("c1")), []);
assert.deepEqual(errors(comp("g")), []);

assert.ok(errors({ ...ok, globals: { "g.time.hour": 12, "time.hour": 1 } }).some((m) => m.includes("is not a global's name")));
assert.ok(errors({ ...ok, globals: { "g.time.hour": 12, "g.a.very.long.key": 1 } }).length > 0, "the schema holds a key to 15 bytes");
/* g.uptime is read in an expression undeclared; `tick` is no alias of it any more, only a key. */
const spin = (expr) => doc(null, { type: "shapes", width: 100, height: 100, children: [{ type: "box", width: 10, height: 10, at: { x: `{${expr}}`, y: 50 } }] });
assert.deepEqual(all(spin("g.uptime % 1000 / 10")), []);
assert.ok(errors(doc({ "g.uptime": 0 }, { type: "box", id: "b", hidden: "{g.uptime > 5}" })).some((m) => m.includes("'g.uptime' is declared")));
assert.ok(errors(doc(null, label("{g.uptime}"))).some((m) => m.includes("which never changes here")), "g.uptime in braces is the clock: read once outside a group");
assert.ok(errors(doc(null, { type: "box", id: "b", width: "{g.uptime % 100}", height: 10 })).some((m) => m.includes("'g.uptime', which never changes here")));
console.log("test_globals: ok");
