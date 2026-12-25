/* Safe fixes for slips a screen writer makes, each with one meaning: `--fix` makes them, so every writer (the site, MCP, Home Assistant) gets the
 * same document. `node packages/lumilangcheck/test_writer_fixes.mjs` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";
import { fixDocument } from "./lumilangfix.js";

const screen = (...children) => ({ lumilang: 1, id: "t", classes: { dot: { "fill-color": "#ffffff" } }, root: { type: "box", id: "r", width: "fill", height: "fill", children } });
const group = (...children) => screen({ type: "shapes", id: "g", width: "100%", height: "100%", children });
const fixed = (document, state = {}) => fixDocument(document, { state });
const errors = (result) => result.rest.filter((finding) => finding.severity === "error").map((finding) => finding.message);

// A written-out point of a group's repeat that reads `i` or `total` reads the repeat's `as`; a repeat without one is given one no name takes.
const triangle = { type: "polygon", class: "dot", points: [["{5 + i * 25}", 20], ["{20 + i * 25}", 20], ["{12 + total}", 80]] };
{
  const named = fixed(group({ type: "repeat", count: 4, as: "k", children: [triangle] }));
  assert.deepEqual(named.doc.root.children[0].children[0].children[0].points, [["{5 + k * 25}", 20], ["{20 + k * 25}", 20], ["{12 + k_total}", 80]]);
  assert.deepEqual(named.rest.filter((finding) => finding.rule === "point-index"), []);
  const unnamed = fixed(group({ type: "repeat", count: 4, children: [triangle] }), { copy: 1 });
  const repeat = unnamed.doc.root.children[0].children[0];
  assert.equal(repeat.as, "copy_2", "a state key keeps its name");
  assert.deepEqual(repeat.children[0].points[0], ["{5 + copy_2 * 25}", 20]);
  assert.ok(check(group({ type: "repeat", count: 4, children: [triangle] })).find((finding) => finding.rule === "point-index").fix_safe);
  // An inner repeat's index has no name a point can read: only the warning stays.
  const inner = fixed(group({ type: "repeat", count: 2, as: "k", children: [{ type: "repeat", count: 2, children: [triangle] }] }));
  assert.equal(inner.rest.filter((finding) => finding.rule === "point-index").length, 3);
}

// A drag's `emit` is the value it reports: it moves to `on.drag-end`, beside what `on` holds; a different drag-end keeps the refusal.
{
  const drag = (more) => screen({ type: "box", id: "knob", width: 50, height: 50, drag: { x: { set: "v", min: 0, max: 100 }, emit: "v.set" }, ...more });
  const moved = fixed(drag({}), { v: 1 });
  assert.deepEqual(moved.doc.root.children[0].on, { "drag-end": { emit: "v.set" } });
  assert.equal(moved.doc.root.children[0].drag.emit, undefined);
  assert.deepEqual(errors(moved), []);
  assert.deepEqual(fixed(drag({ on: { "drag-end": "v.set" } }), { v: 1 }).doc.root.children[0].on, { "drag-end": "v.set" }, "the same report is said once");
  assert.deepEqual(errors(fixed(drag({ on: { "drag-end": "other" } }), { v: 1 })), ["`emit` is not a property here: the document is refused"]);
}

// A group's named value that takes a built-in's name is renamed with what reads it.
{
  const result = fixed(screen({ type: "shapes", width: "100%", height: "100%", binding: { pct: "{level}" }, children: [{ type: "box", at: [50, 50], width: "{pct * 1%}", height: 10 }] }), { level: 3 });
  assert.deepEqual(result.doc.root.children[0].binding, { pct_value: "{level}" });
  assert.equal(result.doc.root.children[0].children[0].width, "{pct_value * 1%}");
  assert.deepEqual(errors(result), []);
  const text = fixed(screen({ type: "shapes", width: "100%", height: "100%", binding: { h: "{level}" }, children: [{ type: "label", at: [50, 50], text: "Humid {round(h)} % of {h + 1}" }] }), { level: 3 });
  assert.equal(text.doc.root.children[0].children[0].text, "Humid {round(height_value)} % of {height_value + 1}", "each expression of a text is renamed, its words are not");
  const free = fixed(screen({ type: "shapes", width: "100%", height: "100%", binding: { pct: "{level}" }, children: [{ type: "box", at: [50, 50], width: "{pct_value + pct}", height: 10 }] }), { level: 3, pct_value: 7 });
  assert.equal(free.doc.root.children[0].children[0].width, "{pct_value + pct_value_}", "the new name takes no state key");
  const own = fixed(screen({ type: "shapes", width: "100%", height: "100%", binding: { i: "{level}" }, children: [{ type: "repeat", count: 3, children: [{ type: "box", at: ["{i * 10}", 50], width: 5, height: 5 }] }] }), { level: 3 });
  assert.deepEqual(own.doc.root.children[0].children[0].children[0].at, ["{i * 10}", 50], "a repeat's own i is never renamed into the binding");
}

// A group with no size at all fills its parent; one with only a width keeps the refusal.
{
  const sizeless = fixed(screen({ type: "shapes", children: [{ type: "box", at: [50, 50], width: 10, height: 10 }] }));
  assert.deepEqual([sizeless.doc.root.children[0].width, sizeless.doc.root.children[0].height], ["fill", "fill"]);
  assert.deepEqual(errors(fixed(screen({ type: "shapes", width: 40, children: [{ type: "box", at: [50, 50], width: 10, height: 10 }] }))), ["this shapes group has no height: shapes take no space, so the group is 0 px and draws nothing"]);
}

// A value written without its braces, where a plain word is refused anyway, is the expression it spells over names the document declares.
{
  const result = fixed(screen({ type: "shapes", width: "100%", height: "100%", binding: { v: "0.5 + herd * 1.8" }, children: [{ type: "box", at: ["herd * 10", 50], width: "v * 1%", height: 10 }] },
    { type: "box", width: "herd * 10", height: 10, hidden: "herd > 1" }, { type: "box", width: "nobody * 2", height: 10 }, { type: "box", width: "v * 10", height: "w / 2" }), { herd: 1 });
  const [shapes, box, unknown, outside] = result.doc.root.children;
  assert.deepEqual([shapes.binding.v, shapes.children[0].at[0], shapes.children[0].width, box.width, box.hidden], ["{0.5 + herd * 1.8}", "{herd * 10}", "{v * 1%}", "{herd * 10}", "{herd > 1}"]);
  assert.equal(unknown.width, "nobody * 2", "a name nothing declares is not guessed");
  const dollar = fixed(screen({ type: "shapes", width: "100%", height: "100%", binding: { v: { $: "0.5 + herd * 2" } }, children: [{ type: "label", at: [50, 50], text: "{v}" }] }), { herd: 1 });
  assert.equal(dollar.doc.root.children[0].binding.v, "{0.5 + herd * 2}", "a `$` that holds an expression becomes the expression");
  assert.deepEqual([outside.width, outside.height], ["v * 10", "w / 2"], "a group's names are its own, not a box's beside it");
}

// `align` and `justify` both `center` on a box put its one child at its middle; any other pair, or several children, keeps the refusal.
{
  const box = (align, justify) => screen({ type: "box", id: "b", width: 100, height: 100, align, justify, children: [{ type: "label", text: "Hi" }] });
  const centred = fixed(box("center", "center"));
  assert.deepEqual(centred.doc.root.children[0], { type: "box", id: "b", width: 100, height: 100, children: [{ type: "label", text: "Hi", at: [50, 50] }] });
  assert.equal(errors(fixed(box("center", "end"))).length, 2);
  assert.equal(errors(fixed(screen({ type: "box", width: 100, height: 100, align: "center", justify: "center", children: [{ type: "label", text: "A" }, { type: "label", text: "B" }] }))).length, 2, "two children may have meant a centred column");
}

console.log("test_writer_fixes: ok");
