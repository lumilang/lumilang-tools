/* What a first draft expects and does not get, each said by a finding: a button that paints only its text, an arc with no value, a polar ring
 * in a box that is not square or past its edge, a position past its range, `overflow`, a percent radius, two drawings on one line.
 * `node test_first_draft.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";

const board = (w, h) => ({ manifest: { panel: { w, h, dpi: 165, shape: "rect" } } });
const page = (...children) => ({ lumilang: 1, id: "t", root: { type: "box", width: "fill", height: "fill", "background-color": "bg", children } });
const rule = (doc, name, opts = {}) => check(doc, opts).filter((finding) => finding.rule === name);
const button = (extra = {}) => ({ type: "button", id: "go", text: "Go", at: [50, 50], width: "10mm", height: "8mm", on: { tap: "go.press" }, ...extra });

// --- a button that paints only its text ----------------------------------------------------------------
assert.equal(rule(page(button()), "text-only").length, 1, "a bare button shows only its word");
assert.equal(rule(page(button({ "background-color": "surface-2" })), "text-only").length, 0, "a filled button");
assert.equal(rule(page(button({ "border-width": 2, "border-color": "fg" })), "text-only").length, 0, "a bordered button");
assert.equal(rule(page(button({ "border-color": "fg" })), "text-only").length, 1, "a border colour with no width draws nothing");
assert.equal(rule({ ...page(button({ class: "btn" })), classes: { btn: { "background-color": "accent" } } }, "text-only").length, 0, "a class that fills it");
assert.equal(rule(page(button({ text: undefined, children: [{ type: "image", src: "home" }] })), "text-only").length, 0, "an icon button draws its icon");
const hotspot = { type: "box", id: "hot", at: [50, 50], width: 60, height: 40, on: { tap: "hot.press" } };
assert.equal(rule(page({ ...hotspot, children: [{ type: "label", text: "Open" }] }), "text-only").length, 1, "a tappable box with only a label");
assert.equal(rule(page(hotspot), "text-only").length, 0, "an empty hotspot over a picture is meant to be invisible");
assert.equal(rule(page({ ...hotspot, "hit-items": ["a"], children: [{ type: "label", text: "Open" }] }), "text-only").length, 0, "the solids `hit-items` names are the shape to tap");
assert.match(rule(page({ ...hotspot, "hit-items": ["a"], children: [{ type: "label", text: "Open" }] }), "while").map((p) => p.fix).join(), /a label in it a pressed look/, "no background over the scene");
assert.equal(rule({ ...page(button({ class: "btn" })), classes: { btn: { when: { compact: { "background-color": "accent" } } } } }, "text-only").length, 0, "a size class that paints it");
assert.equal(rule(page({ type: "box", at: [50, 50], width: 60, height: 40, children: [{ type: "label", text: "Hi" }] }), "text-only").length, 0, "a box nobody taps");

// --- an arc with no value ----------------------------------------------------------------------------
const arc = (extra = {}) => ({ type: "arc", id: "ring", width: 100, height: 100, at: [50, 50], from: 0, to: 0, "arc-color": "fg", ...extra });
assert.equal(rule(page(arc()), "arc-value").length, 1, "no value draws the default partial sweep");
assert.match(rule(page(arc()), "arc-value")[0].fix, /`track-color` as `arc-color`, `arc-knob` false/, "the fix says how to draw a full ring");
assert.equal(rule(page(arc({ value: { $: "v", min: 0, max: 100 } })), "arc-value", { state: { v: 1 } }).length, 0, "a bound value");
assert.equal(rule(page(arc({ bind: { $: "v", min: 0, max: 100 } })), "arc-value", { state: { v: 1 } }).length, 0, "a two-way binding carries the value");
assert.equal(rule(page(arc({ "track-color": "fg", "arc-knob": false })), "arc-value").length, 0, "a ring whose sweep is its track's colour");

// --- a polar ring ------------------------------------------------------------------------------------
const dot = (radius) => ({ type: "box", width: 10, height: 10, "background-color": "fg", at: { radius, angle: "{i * 30}" } });
const ring = (radius) => page({ type: "repeat", count: 12, children: [dot(radius)] });
const held = (radius, side = 200) => page({ type: "box", width: side, height: side, at: [50, 50], children: [{ type: "repeat", count: 12, children: [dot(radius)] }] });
assert.equal(rule(ring(31.25), "polar-ellipse", board(480, 320)).length, 1, "a ring in a 480 x 320 screen is an ellipse");
assert.match(rule(ring(31.25), "polar-ellipse", board(480, 320))[0].fix, /320 x 320 px/, "the fix names the square that fits");
assert.equal(rule(ring(31.25), "polar-ellipse", board(480, 480)).length, 0, "a square screen draws a circle");
assert.equal(rule(ring(31.25), "polar-ellipse").length, 0, "no board, no known box: nothing said");
assert.equal(rule(held(31.25), "polar-ellipse", board(480, 320)).length, 0, "a square holder box draws a circle");
assert.equal(rule(page({ type: "box", width: 160, height: 80, at: [50, 50], children: [dot(40)] }), "polar-ellipse").length, 1, "a 160 x 80 px box, with or without a board");
assert.equal(rule(held(50), "polar-edge").length, 1, "radius 50 puts the dot's centre on the edge, and the box clips half of it");
assert.match(rule(held(50), "polar-edge")[0].fix, /radius 47 or less/, "the fix names the largest radius that keeps a 10 px dot whole in 200 px");
assert.equal(rule(held(47), "polar-edge").length, 0, "radius 47 keeps it inside");
assert.equal(rule(ring(50), "polar-edge").length, 1, "radius 50 in a box of unknown size is still on the edge");
assert.equal(rule(ring(45), "polar-edge").length, 0, "radius 45 in a box of unknown size is not judged");
assert.equal(rule(page({ type: "box", width: 40, height: 40, at: [50, 50], children: [{ ...dot(50), width: 40, height: 40 }] }), "polar-edge")[0].fix, "Place it in a larger holder box",
  "a child as large as its box fits at no radius");
const share = page({ type: "row", width: 300, height: 100, at: [50, 50], children: [{ type: "box", width: 200, height: 100 }, { type: "box", width: "fill", height: "fill", children: [dot(30)] }] });
assert.equal(rule(share, "polar-ellipse").length, 0, "`fill` in a row is a share, not the row's width");

// --- a position past its range: the fix names the route that works --------------------------------------
const past = (node) => check(page(node)).filter((finding) => finding.severity === "error" && finding.rule === "schema");
const stripe = past({ type: "line", width: "fill", height: "fill", at: [50, 50], points: [[-10, -10], [110, 110]], "stroke-color": "accent" });
assert.ok(stripe.length >= 1 && stripe.every((finding) => /make the shape's box larger; its parent clips it/.test(finding.fix)), "points past 0..100");
assert.match(past({ type: "box", width: 40, height: 40, at: [-10, 50] })[0].fix, /holder box larger than the parent/, "`at` below 0");
assert.match(past({ type: "box", width: 40, height: 40, at: [110, 50] })[0].fix, /holder box larger than the parent/, "`at` just above 100");
assert.doesNotMatch(past({ type: "box", width: 40, height: 40, at: [400, 50] })[0].fix, /holder box/, "`at` far past 100 reads as pixels");
assert.match(past({ type: "box", width: 40, height: 40, at: { radius: 60, angle: 0 } })[0].fix, /radius 0 to 50 in a larger holder box/, "a radius past 50");
assert.match(past({ type: "box", width: 40, height: 40, at: { radius: -5, angle: 0 } })[0].fix, /add 180 to the angle/, "a negative radius is the opposite side");
assert.doesNotMatch(past({ type: "box", width: 40, height: 40, at: [-300, 50] })[0].fix, /holder box/, "`at` far below 0 is not a reach past the edge");

// --- CSS words: `overflow`, a percent radius ---------------------------------------------------------
const said = (node) => check(page(node)).find((finding) => finding.rule === "schema");
assert.match(said({ type: "box", width: 100, height: 100, overflow: "hidden" }).fix, /a box clips its children; for stripes use `fill-pattern`/, "`overflow` points at what a box does");
assert.match(said({ type: "box", width: 100, height: 100, "border-radius": "50%" }).fix, /For a circle write half the side in px/, "a percent radius names the circle");

// --- two drawings on one line ----------------------------------------------------------------------
const dial = rule(page({ type: "line", id: "dial", width: 200, height: 200, at: [50, 50], "stroke-color": "fg",
  ticks: { count: 12, from: 270, to: 270, inner: 35, outer: 46 }, needle: { value: { $: "k", min: 0, max: 60 }, length: 40, from: 270, to: 270 } }), "line", { state: { k: 5 } });
assert.equal(dial.length, 1, "needle and ticks on one line");
assert.equal(dial[0].severity, "error", "the dropped ticks are an error, not a warning");
assert.match(dial[0].fix, /second line with the same size and `at`/, "the fix is two lines");

console.log("first draft: ok");
