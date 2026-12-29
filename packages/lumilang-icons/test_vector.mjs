/* The vector-icon rule against vector_cases.json (the file every surface's port is tested against), and the rule's limits. `node packages/lumilang-icons/test_vector.mjs` @req UI-210 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import icons from "./index.js";
import { isNativeSize, pick, sidePx, vectorIcons } from "./vector.js";

const { builtins, cases } = JSON.parse(readFileSync(new URL("./vector_cases.json", import.meta.url), "utf8"));
const set = new Set(builtins), run = (doc, dpi = 170, o = {}) => vectorIcons(doc, { icons, builtins: set, dpi, ...o });
for (const c of cases) {
  const r = run(c.doc, c.dpi);
  assert.deepEqual(r.doc, c.doc_out, c.title);
  assert.equal(r.fixes.length, c.fixes, c.title);
  assert.deepEqual(r.kept.map(({ pointer, reason }) => ({ pointer, reason })), c.kept, c.title);
  assert.equal(r.unknown[0]?.nearest[0] ?? null, c.unknown_nearest_first, c.title);
}
const by = (start) => cases.find((c) => c.title.startsWith(start));
const node = (start, at = 0) => by(start).doc_out.root[at];
// the shapes the cases freeze, said without the golden
assert.deepEqual(node("tint pick of two").children[0].class, ["{on == 1 ? 'icon_t' : 'icon_t1'}"]);
assert.deepEqual(by("tint pick of two").doc_out.classes, { icon_t: { "fill-color": "ok" }, icon_t1: { "fill-color": "muted" } });
assert.deepEqual(by("a class of the document named icon_t").doc_out.classes.icon_t, { "fill-color": "red" }, "the author's class is not overwritten");
assert.equal(node("tint expression with a key").children[0]["fill-color"], "{tone}");
assert.equal(node("tint pick with a key in a branch").children[0]["fill-color"], "{on ? 'ok' : tone}");
const two = node("src pick of two names");
assert.deepEqual(two.children.map((p) => p.hidden), ["{!(lock == 1)}", "{(lock == 1)}"]);
assert.equal(two.binding, undefined, "no icon binding: a key without a value reads as 0 in each path's own condition");
const three = node("src pick nested");
assert.deepEqual(three.children.map((p) => p.hidden), ["{!(a == 1)}", "{(a == 1) || !(b == 1)}", "{(a == 1) || (b == 1)}"]);
assert.equal(node("opacity on the node").children[0].opacity, 40);
assert.deepEqual([node("two sides").width, node("two sides").height], ["10mm", "6mm"]);
assert.deepEqual(node("two sides").children[0].view, [-8, 0, 40, 24]);
const fillSide = node("not a built-in, fill on one side");
assert.deepEqual([fillSide.width, fillSide.height], ["fill", "9mm"]);
assert.deepEqual(fillSide.binding, { side: "{min(w, h)}" });
assert.deepEqual([fillSide.children[0].width, fillSide.children[0].height, fillSide.children[0].view], ["{side}", "{side}", [0, 0, 24, 24]]);
assert.deepEqual(node("a src pick with a fill side").binding, { side: "{min(w, h)}" });
assert.equal(node("built-in, percentage").type, "shapes");
assert.equal(node("a class's size").width, "14mm");
assert.equal(node("an upper-case name").children[0].type, "path");
assert.equal(by("an upper-case built-in").doc_out.root[0].src, "mdi:fan");
assert.equal(node("a class picked by the state: a path").children[0].class[0], "{on == 1 ? 'icon_c' : 'icon_c1'}");
assert.deepEqual(by("a class picked by the state: a path").doc_out.classes.icon_c, { "fill-color": "ok" });
assert.equal(by("a class picked by the state: a path").doc_out.classes.good.tint, "ok", "the author's class is untouched");
assert.equal(node("a text condition is a pick: the `?`").children.length, 2);
assert.deepEqual(node("a text condition is a pick: the `?`").children.map((p) => p.hidden), ["{!(s == 'home')}", "{(s == 'home')}"]);
assert.equal(node("opacity stays on the group").opacity, 40); assert.equal(node("opacity stays on the group").children[0].opacity, 40);
assert.deepEqual(node("a plain class then a picked").children[0].class.length, 2);
assert.equal(node("opacity in a picked class").children[0].class.length, 1);
assert.ok(Object.values(by("opacity in a picked class").doc_out.classes).some((c) => c.opacity === 40 && c["fill-color"] === "muted"));
const dimmed = node("the icon states its tint and a picked");
assert.equal(dimmed.children[0]["fill-color"], "warn");
assert.match(dimmed.children[0].class[0], /^\{on == 0 \? 'icon_o' : ''\}$/);
assert.deepEqual(by("the icon states its tint and a picked").doc_out.classes.icon_o, { opacity: 40 });
for (const [title, first] of [["src pick, a condition that is true while", "on == 0"], ["src pick `on != 1`", "on != 1"], ["src pick `!on`", "!on"], ["src pick `t < 5`", "t < 5"], ["src pick on text", "s != 'home'"]]) {
  const hid = node(title).children.map((p) => p.hidden);
  assert.deepEqual(hid, [`{!(${first})}`, `{(${first})}`], title);
}
// notes
assert.equal(run({ root: [{ type: "image", src: "mdi:rocket", alt: "r", width: "6mm", height: "6mm" }] }, 170, { note: true }).doc.root[0]._icon, "mdi:rocket");
// helpers
assert.deepEqual(pick("{a ? 'x' : 'y'}"), { conds: ["a"], leaves: ["x", "y"] });
assert.equal(pick("{a ? x : 'y'}"), null);
assert.deepEqual(pick("{s == 'home' ? 'x' : 'y'}"), { conds: ["s == 'home'"], leaves: ["x", "y"] });
assert.ok(Math.abs(sidePx("6mm", 25.4) - 6) < 1e-9); assert.equal(sidePx("6mm"), null); assert.equal(sidePx("100%", 170), null);
assert.equal(isNativeSize({}, 170), true);
assert.equal(isNativeSize({ width: "6mm" }, 170), true, "40 x 24 px: the icon is 24 px");
assert.equal(isNativeSize({ width: "6mm", height: "6mm" }, 170), false);
assert.equal(isNativeSize({ width: "3mm" }, 170), false, "20 x 24 px: the icon is 20 px");
const time2 = (f) => { const t = performance.now(); f(); return performance.now() - t; };
// no mutation, and a document with no icon comes back equal
const d = { a: [{ type: "image", src: "mdi:rocket", alt: "r" }] }, copy = JSON.stringify(d);
run(d);
assert.equal(JSON.stringify(d), copy, "the input is not changed");
assert.deepEqual(run({ type: "label", text: "mdi:rocket" }).doc, { type: "label", text: "mdi:rocket" });
// limits: a hostile string costs next to nothing, a long unknown name is cut, many unknown names are counted out
const time = (f) => { const t = performance.now(); f(); return performance.now() - t; };
const img = (extra) => ({ type: "image", alt: "x", width: "6mm", height: "6mm", ...extra });
assert.ok(time(() => run({ root: [img({ src: "mdi:rocket", tint: "{" + " ".repeat(4000) })] })) < 100, "tint");
assert.ok(time(() => run({ root: [img({ src: "{" + " ".repeat(4000) + "mdi:rocket" })] })) < 100, "src");
assert.ok(time(() => run({ root: [img({ src: "mdi:" + "x".repeat(250) })] })) < 400, "a long name");
assert.ok(time(() => run({ root: Array.from({ length: 200 }, (_, i) => img({ src: `mdi:nosuchicon${i}` })) })) < 1500, "200 unknown names");
assert.equal(run({ root: Array.from({ length: 200 }, (_, i) => img({ src: `mdi:nosuchicon${i}` })) }).unknown.length, 8);
// every one of the 7,447 names is one path of at most 255 commands (the panel's limit)
let most = 0;
for (const n of icons.names()) { const g = icons.iconShape(n).children[0]; most = Math.max(most, (g.d.match(/[MLCZ]/g) ?? []).length); }
assert.ok(most <= 255, `longest path ${most} commands`);
console.log(`vector rule: ${cases.length} cases, ${icons.names().length} names, longest path ${most} commands`);
