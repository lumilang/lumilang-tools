/* A document is charged the pool bytes the engine charges it (CAP-1): lumilang_budget.inc's node_bytes() per kind, and touch_bytes() for a finger on a plain container
 * (a box, row, col or spacer with `on` or `drag`: an action record) and for `hit-items` (its item list), a control's own charge holding its events.
 * fixtures/node_charge.json is the engine run on 37 documents, its 64-bit host column; lumilangcheck with `pointer_bytes: 8` must give each, and a board's column
 * is held by the same wiring with its own table. `node packages/lumilangcheck/test_node_charge.mjs [--mutants]` */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BUDGET_BYTES, BUDGET_BYTES_64, NODE_BYTES, NODE_BYTES_64, check } from "./lumilangcheck.js";

const { cases } = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "node_charge.json"), "utf8"));
const charge = (doc, manifest = {}) => check(doc, { manifest: { max_nodes: 1000, pool_bytes: 1, ...manifest } })
  .find((f) => f.rule === "budget" && f.data?.bytes !== undefined)?.data.bytes;
const col = (...kids) => ({ lumilang: 1, id: "n", root: { type: "col", children: kids } });

assert.ok(cases.length >= 30, "the fixture spans the kinds and the touches");
for (const { name, doc, bytes } of cases) assert.equal(charge(doc, { pointer_bytes: 8 }), bytes, `${name} is charged ${bytes} bytes`);

// A board's column: the table's values, and what each touch adds on both columns.
assert.deepEqual([NODE_BYTES.shapes, NODE_BYTES.toggle, BUDGET_BYTES.action, BUDGET_BYTES.hit_items], [512, 656, 160, 104], "the 32-bit column of lumilang_budget.inc");
assert.deepEqual([NODE_BYTES_64.shapes, NODE_BYTES_64.toggle, BUDGET_BYTES_64.action, BUDGET_BYTES_64.hit_items], [576, 816, 176, 112], "the 64-bit column of lumilang_budget.inc");
const plain = { type: "box", id: "k", width: "20mm", height: "10mm" };
const touch = { tap: { on: { tap: "t.tap" } }, hold: { on: { hold: "t.hold" } }, drag: { drag: { x: { set: "v", min: 0, max: 10 } } } };
for (const [column, manifest, table] of [["board", { pointer_bytes: 4 }, BUDGET_BYTES], ["host", { pointer_bytes: 8 }, BUDGET_BYTES_64]]) {
  const flat = charge(col(plain), manifest);
  for (const [name, extra] of Object.entries(touch))
    assert.equal(charge(col({ ...plain, ...extra }), manifest) - flat, table.action, `${column}: a box with ${name} takes an action record`);
  assert.equal(charge(col({ ...plain, ...touch.tap, ...touch.drag }), manifest) - flat, table.action, `${column}: one record for both`);
  assert.equal(charge(col({ ...plain, "hit-items": ["a"] }), manifest) - flat, table.hit_items, `${column}: hit-items takes its list`);
  assert.equal(charge(col({ ...plain, ...touch.tap, "hit-items": ["a"] }), manifest) - flat, table.action + table.hit_items, `${column}: both add`);
  const label = { type: "label", text: "x" };
  assert.equal(charge(col({ ...label, ...touch.tap }), manifest), charge(col(label), manifest), `${column}: a label's own charge is its kind's`);
  assert.equal(charge(col({ type: "button", text: "x", ...touch.tap }), manifest), charge(col({ type: "button", text: "x" }), manifest), `${column}: so is a button's`);
}

// The m5dial's host pool is 36,888 B and a document is refused past it with the 2,048 B reserve: a shapes-heavy document that fit while shapes were charged 416 and a box with `on`
// nothing (matisse_house: 34,629 B then, 36,901 now) is refused at design time, not by the renderer running out. 56 shapes and two boxes with `on` fit, 57 do not.
{
  const house = (shapes) => col(...Array.from({ length: 2 }, () => ({ ...plain, ...touch.tap })),
    ...Array.from({ length: shapes }, () => ({ type: "shapes", width: 20, height: 20, children: [{ type: "line", points: [[0, 0], [10, 10]] }] })));
  const refused = (shapes) => check(house(shapes), { manifest: { max_nodes: 1000, pool_bytes: 36888, pointer_bytes: 8 } })
    .some((f) => f.rule === "budget" && f.severity === "error" && f.message.startsWith("the widgets need"));
  assert.equal(charge(house(57), { pointer_bytes: 8 }), BUDGET_BYTES_64.screen + NODE_BYTES_64.col + 2 * (NODE_BYTES_64.box + BUDGET_BYTES_64.action) + 57 * NODE_BYTES_64.shapes, "the sum the engine adds");
  assert.equal(refused(56), false, "56 shapes fit the m5dial host pool");
  assert.equal(refused(57), true, "57 shapes are refused at design time");
}
console.log(`test_node_charge: ok, ${cases.length} documents`);

// --- planted slips ------------------------------------------------------------------------------------------------------

const SLIPS = [
  ["lumilangcheck.js", "box: 368, shapes: 512, label: 384", "box: 368, shapes: 432, label: 384", "a 32-bit shapes node keeps its old charge"],
  ["lumilangcheck.js", "arc: 576, toggle: 656, slider: 656", "arc: 576, toggle: 640, slider: 656", "a 32-bit toggle keeps its old charge"],
  ["lumilangcheck.js", "box: 416, shapes: 576, label: 512", "box: 416, shapes: 416, label: 512", "a host shapes node keeps its old charge"],
  ["lumilangcheck.js", "arc: 736, toggle: 816", "arc: 736, toggle: 800", "a host toggle keeps its old charge"],
  ["lumilangcheck.js", "shadow: 56, action: 160, hit_items: 104", "shadow: 56, action: 176, hit_items: 104", "the board's action record is the host's"],
  ["lumilangcheck.js", "shadow: 96, action: 176, hit_items: 112", "shadow: 96, action: 176, hit_items: 104", "the host's item list is the board's"],
  ["lumilangcheck.js", "[\"box\", \"row\", \"col\", \"spacer\"].includes(node.type) && (node.on", "[\"box\", \"row\", \"col\"].includes(node.type) && (node.on", "a spacer with a finger is free"],
  ["lumilangcheck.js", "[\"box\", \"row\", \"col\", \"spacer\"].includes(node.type) && (node.on", "true && (node.on", "every kind takes an action record"],
  ["lumilangcheck.js", " || node.drag !== undefined)) bytes += table.budget.action;", ")) bytes += table.budget.action;", "a drag takes no action record"],
  ["lumilangcheck.js", "if (\"hit-items\" in node) bytes += table.budget.hit_items;", "if (false) bytes += table.budget.hit_items;", "hit-items takes no item list"],
];
if (process.argv.includes("--mutants")) {
  const { runSlips } = await import("./plantedslips.mjs");
  await runSlips("test_node_charge.mjs", SLIPS);
}
