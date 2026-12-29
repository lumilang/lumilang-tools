/* The vector-icon rule against vector_cases.json (the file every surface's port is tested against). `node packages/lumilang-icons/test_vector.mjs` @req UI-210 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import icons from "./index.js";
import { isNativeSize, sidePx, vectorIcons } from "./vector.js";

const { builtins, cases } = JSON.parse(readFileSync(new URL("./vector_cases.json", import.meta.url), "utf8"));
const set = new Set(builtins);
for (const c of cases) {
  const r = vectorIcons(c.doc, { icons, builtins: set, dpi: c.dpi });
  if (c.keep) { assert.deepEqual(r.doc, c.doc, c.title); assert.equal(r.fixes.length, 0, c.title); }
  else if (c.doc_out) { assert.deepEqual(r.doc, c.doc_out, c.title); assert.equal(r.fixes.length, 1, c.title); assert.equal(r.unknown.length, 0); }
  else { assert.deepEqual(r.doc, c.doc, c.title); assert.equal(r.unknown[0].nearest[0], c.unknown_nearest_first, c.title); assert.equal(r.unknown[0].pointer, "/root/0"); }
}
// the shapes the cases freeze, said without the golden
const one = (name) => cases.find((c) => c.title.startsWith(name)).doc_out;
const tinted = one("tint pick").root[0];
assert.deepEqual(tinted.children[0].class, ["{on == 1 ? 'icon_ok' : 'icon_muted'}"]);
assert.deepEqual(one("tint pick").classes, { icon_ok: { "fill-color": "ok" }, icon_muted: { "fill-color": "muted" } });
const pick = one("src pick of two names").root[0];
assert.deepEqual(pick.children.map((p) => p.hidden), ["{icon != 1}", "{icon != 2}"]);
assert.deepEqual(pick.binding, { icon: "{lock == 1 ? 1 : 2}" });
assert.equal(one("no tint stated").root[0].children[0]["fill-color"], "muted");
assert.deepEqual(one("style tint").root[0].children[0]["fill-color"], "ok");
assert.deepEqual(one("style tint").root[0].style, { opacity: 80 });
const wide = one("two sides").root[0];
assert.deepEqual([wide.width, wide.height], ["10mm", "6mm"]);
assert.deepEqual(wide.children[0].view, [-8, 0, 40, 24]);
assert.equal(one("tint function call").root[0].children[0]["fill-color"], "{mix(#fff0df, #23375b, night)}");
// no mutation, and a document with no icon comes back equal
const d = { a: [{ type: "image", src: "mdi:rocket", alt: "r" }] }, copy = JSON.stringify(d);
vectorIcons(d, { icons, builtins: set });
assert.equal(JSON.stringify(d), copy, "the input is not changed");
assert.deepEqual(vectorIcons({ type: "label", text: "mdi:rocket" }, { icons }).doc, { type: "label", text: "mdi:rocket" });
assert.ok(Math.abs(sidePx("6mm", 25.4) - 6) < 1e-9); assert.equal(sidePx("6mm"), null); assert.equal(sidePx("100%", 170), null); assert.equal(sidePx("{w}", 170), null);
assert.equal(isNativeSize({}, 170), true);
assert.equal(isNativeSize({ width: "6mm" }, 170), true, "40 x 24 px: the icon is 24 px");
assert.equal(isNativeSize({ width: "6mm", height: "6mm" }, 170), false);
assert.equal(isNativeSize({ width: "3mm" }, 170), false, "20 x 24 px: the icon is 20 px");
// every one of the 7,447 names becomes one path of at most 255 commands (the panel's limit)
let most = 0;
for (const n of icons.names()) { const g = icons.iconShape(n).children[0]; most = Math.max(most, (g.d.match(/[MLCZ]/g) ?? []).length); }
assert.ok(most <= 255, `longest path ${most} commands`);
console.log(`vector rule: ${cases.length} cases, ${icons.names().length} names, longest path ${most} commands`);
