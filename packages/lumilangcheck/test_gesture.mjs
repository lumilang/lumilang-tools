/* A knob is dragged up and down, an arc slider's point round its arc: `gesture` on an angle part and on an arc's `bind`. @req UI-68 */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const doc = (node) => ({ lumilang: 1, id: "g", root: { type: "box", children: [node] } });
const found = (node, severity) => check(doc(node)).filter((f) => f.severity === severity && ["drag", "bind", "schema"].includes(f.rule)).map((f) => f.message);
const angle = (part, drag = {}) => ({ type: "box", id: "k", width: "12mm", height: "12mm", drag: { angle: { set: "k", min: 0, max: 100, ...part }, ...drag }, on: { "drag-end": "k.set" } });
const pair = (part) => ({ ...angle({}), drag: { angle: { set: "hue", min: 0, max: 360, ...part }, radius: { set: "sat", min: 0, max: 100 }, zone: { ring: { inner: "3mm" } } } });
const arc = (bind) => ({ type: "arc", id: "a", width: "30mm", height: "30mm", bind: { $: "a", ...bind } });
const clean = (node, why) => assert.deepEqual([...found(node, "error"), ...found(node, "warning")], [], why);
const refused = (node, words, why) => assert.ok(found(node, "error").some((message) => message.includes(words)), `${why}: ${found(node, "error")}`);
const advised = (node, words, why) => {
  assert.deepEqual(found(node, "error"), [], why);
  assert.ok(found(node, "warning").some((message) => message.includes(words)), `${why}: ${found(node, "warning")}`);
};

clean(angle({}), "an angle part alone is a knob");
clean(angle({ gesture: "vertical" }), "and may say so");
clean(angle({ travel: "60mm" }), "a knob states its travel with no mode");
clean(angle({ gesture: "circle", "min-angle": 135, "max-angle": 45 }, { mode: "relative", zone: { ring: { inner: "3mm" } } }), "an arc slider keeps its range, mode and ring");
clean(pair({}), "an angle beside a radius circles");
clean(arc({}), "an arc circles by default");
clean(arc({ gesture: "vertical", travel: "60mm" }), "and may be a knob");
refused(angle({ gesture: "sideways" }), "sideways", "a gesture is vertical or circle");
refused(pair({ gesture: "vertical" }), "radius", "a vertical drag reads one part");
refused(angle({ gesture: "circle", travel: "60mm" }, { mode: "relative" }), "`travel`", "a circled drag has no travel");
refused(arc({ travel: "60mm" }), "`travel`", "nor has a circled arc");
refused({ type: "slider", bind: { $: "s", gesture: "circle" } }, "`gesture`", "a slider has one gesture");
refused(angle({ travel: 0 }), "is 0", "a travel is a distance");
refused(angle({ travel: "{100 + 18}" }), "an expression", "and one the panel can read");
refused(arc({ gesture: "vertical", travel: "{100 + 18}" }), "an expression", "on a bound arc too");
assert.equal(found(pair({ gesture: "vertical", travel: "60mm" }), "error").length, 1, "a vertical part beside a radius is refused once");
advised(angle({}, { mode: "relative" }), "`mode`", "a knob's mode is not read");
advised(angle({}, { zone: { ring: { inner: "3mm" } } }), "`zone.ring`", "nor its ring");
advised(angle({}, { "min-radius": 10 }), "`min-radius`", "nor its dead zone");
advised(angle({ "min-angle": 135, "max-angle": 45 }), "`min-angle`", "nor its angles");
console.log("test_gesture: ok");
