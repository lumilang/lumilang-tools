/* Warnings that were wrong about the panel, each held to what the panel does, beside the case they still catch.
 * `node test_accuracy.mjs` */
import { check } from "./lumilangcheck.js";
import { loadLibs } from "./libload.js";

const libs = loadLibs([new URL("./fixtures/lib", import.meta.url).pathname]);
const fail = [];
const ok = (cond, msg) => { if (!cond) fail.push(msg); console.log(`${cond ? "ok  " : "FAIL"} ${msg}`); };
const doc = (root, extra = {}) => ({ lumilang: 1, id: "t", ...extra, root });
const has = (d, rule, severity, opts = {}) => check(d, opts).some((f) => f.rule === rule && f.severity === severity);

// 1. A library class one of its components reads here, and another component elsewhere, is the library's to place.
const lib = { lumilang: 1, id: "t", use: { d: "demo@1" }, root: { type: "col", children: [{ type: "d.tile", id: "a", name: "A" }] } };
ok(!has(lib, "component", "warning", { libs }), "a library's shared class is not 'used only' by the one component a document uses");
const own = doc({ type: "col", children: [{ type: "pill", id: "p" }] }, {
  classes: { lone: { color: "fg" } }, components: { pill: { root: { type: "label", class: "lone", text: "x" } } } });
ok(has(own, "component", "warning"), "a document's own class one component alone reads still warns");

// 2. Since display-fleet #1639 a `hidden` or picked class flips in place mid-drag, where a node around it has a size of its own.
const TRACK = { type: "box", id: "trk", width: 200, height: 40, drag: { x: { set: "v", min: 0, max: 100, step: 1 }, start: "press", pressed: "dn" }, on: { "drag-end": "v.set" } };
const flag = { type: "box", id: "over", width: 20, height: 20, hidden: { $: "dn", eq: 0 } };
ok(!has(doc({ type: "box", width: 280, height: 200, children: [TRACK, { ...flag, at: [50, 90] }] }), "drag", "warning"),
  "a hidden beside the drag in a sized box flips in place: no warning");
ok(!has(doc({ type: "box", width: 280, height: 200, children: [TRACK,
  { type: "box", id: "o", width: 20, height: 20, at: [50, 90], class: { $: "dn", eq: 1, then: "hot" } }] }, { classes: { hot: { color: "fg" } } }), "drag", "warning"),
  "a class picked by the drag in a sized box flips in place: no warning");
ok(!has(doc({ type: "col", width: 280, height: 200, children: [TRACK, { type: "row", width: "fill", height: 30, children: [{ type: "col", width: "fill",
  children: [{ type: "repeat", count: 4, children: [{ type: "box", width: 10, height: 10, hidden: { expr: "i != floor(v / 25)" } }] }] }] }] }), "drag", "warning"),
  "a hidden in a repeat whose col sits in a sized row flips in place: no warning");
ok(has(doc({ type: "col", children: [TRACK, { type: "col", children: [{ type: "repeat", count: 4,
  children: [{ type: "box", width: 10, height: 10, hidden: { expr: "i != floor(v / 25)" } }] }] }] }), "drag", "warning"),
  "a hidden in a repeat whose every parent sizes to its content holds still: it warns");
ok(has(doc({ type: "col", children: [TRACK, flag] }), "drag", "warning"), "a hidden directly under a root that sizes to its content holds still: it warns");
ok(has(doc({ type: "box", width: 280, height: 200, children: [{ type: "box", id: "w", width: 240, height: 100, class: { expr: "v > 50", then: "hot" },
  children: [TRACK] }] }, { classes: { hot: { color: "fg" } } }), "drag", "warning"), "a class flip on the box that holds the drag holds still: it warns");

// 3. A child's `pressed` look answers its tappable parent's press (lumilang_look.inc's look_control).
const tap = (kids, extra = {}) => doc({ type: "col", children: [{ type: "row", id: "b", on: { tap: { emit: "go" } }, children: kids, ...extra }] });
ok(!has(tap([{ type: "label", text: "x", while: [{ state: "pressed", opacity: 50 }] }]), "while", "warning"), "a pressed look on a child acknowledges the press: no warning");
ok(has(tap([{ type: "label", text: "x" }]), "while", "warning"), "a tap target with no pressed look anywhere still warns");
ok(has(tap([{ type: "button", id: "in", on: { tap: { emit: "x" } }, text: "x", while: [{ state: "pressed", opacity: 50 }] }]), "while", "warning"),
  "a pressed look on a nested tap target answers that target, not this one: it warns");

// 4. A state key named like a line point's own value is shadowed only where a point expression reads that name.
const bar = doc({ type: "col", children: [{ type: "bar", value: { $: "pct" } }] });
ok(!has(bar, "binding", "warning", { state: { pct: 40 } }), "state 'pct' with no point expression reading it: no warning");
const line = doc({ type: "box", width: 100, height: 100, children: [{ type: "line", width: "fill", height: "fill",
  points: [{ x: 0, y: 0 }, { x: { expr: "pct" }, y: 50 }] }] });
ok(has(line, "binding", "warning", { state: { pct: 40 } }), "state 'pct' that a point expression reads as its own value: it warns");

// 5. A picked string is not a number, but its width still follows its value and moves what comes after it,
// same as a bound number's (display-fleet#3217); `stable-text` names the longer branch.
const pick = (text, extra = {}) => doc({ type: "row", width: "fill", children: [{ type: "label", text, ...extra },
  { type: "button", id: "t", text: "Go", on: { tap: { set: { u: { expr: "1 - u" } } } }, while: [{ state: "pressed", opacity: 50 }] }] });
ok(has(pick({ $: "u", eq: 1, then: "Unlocked", else: "Slide to unlock" }), "stable-text", "warning", { state: { u: 0 } }),
  "a picked string before a sibling, with no width or reserve: it warns, naming the longer branch");
ok(!has(pick({ $: "u", eq: 1, then: "Unlocked", else: "Slide to unlock" }, { reserve: "Slide to unlock" }), "stable-text", "warning", { state: { u: 0 } }),
  "the same pick with a `reserve`: no warning");
ok(!has(doc({ type: "row", width: "fill", children: [
  { type: "label", text: { $: "u", eq: 1, then: "Unlocked", else: "Slide to unlock" } }] }), "stable-text", "warning", { state: { u: 0 } }),
  "a picked string with no sibling after it: no warning");
ok(has(pick({ $: "u" }), "stable-text", "warning", { state: { u: 0 } }), "a bound number that a tap sets still warns");

// 6. A bound string (no min/max, no drag, no numeric `set`) carries the same risk as a picked one (display-fleet#3217).
const strbind = (extra = {}) => doc({ type: "row", width: "fill", children: [{ type: "label", text: { $: "verdict_txt" }, ...extra },
  { type: "label", text: "Mbit/s" }] });
ok(has(strbind(), "stable-text", "warning", { state: { verdict_txt: "Slow" } }), "a bound string before a sibling, with no width or reserve: it warns");
ok(!has(strbind({ width: "11mm" }), "stable-text", "warning", { state: { verdict_txt: "Slow" } }), "the same string with a fixed width: no warning");
ok(!has(strbind({ reserve: "Slow" }), "stable-text", "warning", { state: { verdict_txt: "Slow" } }), "the same string with a `reserve`: no warning");

// 7. `laidOut` flattens a `repeat` into `count` copies of its one child, at positions past the raw array
// it came from; `here()` cannot point at one copy, so a string or a pick inside one goes unchecked here,
// same as a repeat-expanded number already did (display-fleet#3217).
const repeatRow = doc({ type: "row", width: "fill", children: [{ type: "label", text: "fixed" },
  { type: "repeat", count: 2, binding: { line: { $: "near_txt" } }, children: [{ type: "label", text: { $: "line" } }] },
  { type: "label", text: "after" }] });
ok(!has(repeatRow, "stable-text", "warning"), "a string binding inside a repeat's one child: not reachable by path, so no warning");

console.log(`lumilangcheck accuracy: ${fail.length} failure(s)`);
process.exit(fail.length ? 1 : 0);
