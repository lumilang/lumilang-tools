/* A key the node's kind never reads is refused where it sits (display-fleet FMT-24): on the node, in its size-class
 * patch, or in a class no node naming it reads it from; a key read, inert by design or read by one of a class's
 * nodes passes. `node packages/lumilangcheck/test_kind_keys.mjs` */
import assert from "node:assert/strict";
import { check, line } from "./lumilangcheck.js";

const doc = (children, classes = {}) => ({ lumilang: 1, id: "t", classes,
  root: { type: "box", width: "fill", height: "fill", children } });
const findings = (document) => check(document, {}).filter((finding) => finding.rule === "kind-key");
const refused = (document) => findings(document).map(line);
const row = (extra = {}) => ({ type: "row", width: "fill", height: "hug", children: [{ type: "label", text: "a" }], ...extra });
const box = (extra = {}) => ({ type: "box", width: 60, height: 40, children: [{ type: "label", text: "a", at: [50, 50] }], ...extra });
const arc = (extra = {}) => ({ type: "arc", width: 60, height: 60, value: 40, ...extra });
const group = (kids) => ({ type: "shapes", width: 100, height: 100, children: kids });
const polygon = (extra = {}) => ({ type: "polygon", points: [[0, 0], [100, 0], [0, 100]], width: 40, height: 40, ...extra });

// On the node: a box places its children by `at`, so it never lines them up.
assert.deepEqual(refused(doc([row({ align: "center", gap: 4 })])), [], "a row reads align and gap");
assert.deepEqual(refused(doc([box({ align: "center" })])),
  ["root/0: a box never reads `align`: it changes nothing on the panel, so the document is refused. Remove `align`, or set it on a col or row."],
  "a box's align is refused, naming the kinds that read it");
assert.deepEqual(findings(doc([box({ align: "center" })]))[0].property, ["align"], "the finding names the key");
assert.deepEqual(refused(doc([row({ children: [{ type: "label", text: "a" }, { type: "spacer", width: 8 }] })])), [],
  "a spacer's width in a row is a fixed gap");
assert.deepEqual(refused(doc([row({ children: [{ type: "label", text: "a" }, { type: "spacer", grow: 2 }] })])),
  ["root/0/1: a spacer never reads `grow`: it changes nothing on the panel, so the document is refused. Remove `grow`."],
  "a spacer grows by one share whatever `grow` says");

// In a size-class patch.
assert.deepEqual(refused(doc([row({ when: { compact: { gap: 2 } } })])), [], "a row reads gap from a patch");
assert.equal(refused(doc([box({ when: { compact: { gap: 2 } } })]))[0],
  "root/0: a box never reads `gap` from a size-class patch: it changes nothing on the panel, so the document is refused. Remove `gap`, or set it on a col or row.",
  "a box's patched gap is refused");

assert.deepEqual(check(doc([{ type: "label", text: "a", when: { compact: { padding: 4 } } }]), {}).filter((finding) => finding.rule === "patch-key").map(line),
  ["root/0: a label takes no `padding` of its own: its size-class patch may not set one either, so the document is refused. Remove `padding` from the patch."],
  "a patch carries only what the node may state itself");
const padded = [{ type: "slider", width: 120, height: 30, padding: "2mm", value: 40 },
  { type: "bar", width: 120, height: 30, padding: 4, value: 40, when: { compact: { padding: 2 } } }];
assert.deepEqual(check(doc(padded), {}).filter((finding) => finding.severity === "error").map(line), [],
  "a slider's and a bar's padding insets the fill, on the node and in its patch");

// A scroller states `overscroll` as bounce or clamp, nothing else, and a label states none. @req UI-198
const scroller = (extra) => ({ type: "col", id: "list", width: "fill", height: 100, scroll: "y", children: [{ type: "label", text: "a" }], ...extra });
const errors = (node) => check(doc([node]), {}).filter((finding) => finding.severity === "error").map(line);
assert.deepEqual(errors(scroller({ overscroll: "bounce" })), [], "a scrolling col may bounce");
assert.deepEqual(errors(scroller({ overscroll: "clamp" })), [], "or clamp");
assert.deepEqual(errors(scroller({ overscroll: "elastic" })),
  ['root/0/overscroll: "elastic" is not a value this takes: the document is refused. Use one of "clamp", "bounce".'], "no other word");
assert.deepEqual(errors({ type: "label", text: "a", overscroll: "bounce" }),
  ["root/0/overscroll: `overscroll` is not a property of a label: the document is refused. Set `overscroll` on a box, a row, a col or a button."], "a label never scrolls");

// A scroller that does not snap may be pulled and say it is refreshing; any other node is refused. @req UI-207
const pull = { emit: "rooms.scan" };
assert.deepEqual(errors(scroller({ on: { pull }, refreshing: "{scan == 1}" })), [], "a scrolling col may be pulled");
assert.deepEqual(errors({ type: "col", id: "still", width: "fill", height: 100, on: { pull }, children: [] }),
  ["root/0: this on.pull is on a node that does not scroll: only a scroller that does not snap is pulled, so the document is refused. Put it on the scroller of the list, without `scroll-snap`."], "a col that does not scroll is never pulled");
assert.deepEqual(errors(scroller({ "scroll-snap": "child", on: { pull } })),
  ["root/0: this on.pull is on a node that snaps: only a scroller that does not snap is pulled, so the document is refused. Put it on the scroller of the list, without `scroll-snap`."], "a snapping scroller is never pulled");
assert.equal(errors({ type: "label", text: "a", on: { pull } }).length > 0, true, "a label is never pulled");

// In a class: a warning, and only when no node naming it reads the key (a class is shared by design).
assert.deepEqual(refused(doc([arc({ class: "dial" })], { dial: { "arc-width": 6, align: "center" } })),
  ["style 'dial' sets `align`, which no arc naming it reads: it changes nothing on the panel. Remove `align`, or set it on a col or row."],
  "a class only an arc names, with a row's key");
assert.equal(findings(doc([arc({ class: "dial" })], { dial: { "arc-width": 6, align: "center" } }))[0].severity, "warning",
  "a class's unread key warns: its author may be a library's");
assert.deepEqual(refused(doc([arc({ class: "dial" }), row({ class: "dial" })], { dial: { "arc-width": 6, align: "center" } })), [],
  "the same class named by a row as well");
assert.deepEqual(refused(doc([group([polygon({ class: "paint" })])], { paint: { "background-color": "accent", "fill-color": "accent" } })),
  ["style 'paint' sets `background-color`, which no polygon in a shapes group naming it reads: it changes nothing on the panel. Remove `background-color`."],
  "a group's polygon fills with fill-color alone");
assert.deepEqual(refused(doc([group([polygon({ style: { "fill-color": "accent" } })])])), [], "its inline fill");
assert.deepEqual(refused(doc([group([polygon({ style: { "background-color": "accent" } })])])),
  ["root/0/0.style: this style sets `background-color`, which no polygon in a shapes group naming it reads: it changes nothing on the panel. Remove `background-color`."],
  "its inline background, placed on the node's style");
assert.deepEqual(refused(doc([box()], { unused: { align: "center" } })), [], "a class nothing names is another rule's");

// Inert by design: read, but a settled frame shows none of it.
assert.deepEqual(refused(doc([box({ "transition-property": "opacity", "transition-duration": 300, cache: true })])), [],
  "a transition and a cache pass");
assert.deepEqual(refused(doc([{ type: "input", width: 150, kind: "number", value: "4", min: 0, max: 9, on: { submit: { emit: "n" } } }])),
  [], "a field's keyboard limits pass");

// A value its kind reads and does nothing with.
const rules = (document) => check(document, { state: { v: 0.5 } }).map((finding) => `${finding.severity} ${finding.rule}`);
const stroke = { type: "line", width: 60, height: 20, points: [[0, 50], [100, 50]] };
assert.ok(rules(doc([{ ...stroke, "transition-property": "stroke-color" }])).includes("warning stroke-transition"), "a stroke never eases");
assert.ok(!rules(doc([{ ...stroke, "transition-property": "opacity" }])).includes("warning stroke-transition"), "its opacity does");
assert.ok(rules(doc([box({ "transition-duration": 300 })])).includes("warning lone-duration"), "a duration with nothing to ease");
assert.ok(rules(doc([box({ motion: { kind: "flow" } })])).includes("error flow-off-line"), "dots flow along a line alone");
assert.ok(!rules(doc([{ ...stroke, motion: { kind: "flow" } }])).includes("error flow-off-line"), "a line's flow");
assert.ok(rules(doc([row({ "scroll-snap": "child" })])).includes("warning lone-snap"), "a snap with nothing scrolling");
assert.ok(!rules(doc([row({ class: "scroller", "scroll-snap": "child" })], { scroller: { scroll: "y" } })).includes("warning lone-snap"),
  "a snap whose class scrolls");
assert.ok(rules(doc([arc({ value: { $: "v", min: 0, max: 1.5 } })])).includes("error whole-range"), "a fractional bound range");
assert.ok(!rules(doc([arc({ value: { $: "v", min: 0, max: 10 } })])).includes("error whole-range"), "a whole one");
assert.ok(rules(doc([{ ...stroke, motion: { kind: "flow", speed: 2 } }])).includes("error motion-key"), "a flow's unknown key");
assert.ok(!rules(doc([box({ motion: { kind: "rain", density: 0.3 } })])).includes("error motion-key"), "a kind no panel draws yet");
console.log("test_kind_keys: ok");
