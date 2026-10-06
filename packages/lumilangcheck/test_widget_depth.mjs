/* A document's widgets nest at most LUMILANG_MAX_DEPTH deep, an instance counting a level, as lumilang_budget.inc's
 * cost_walk() counts them: deeper is a `depth` error, F108 on the panel (DEV-21). display-fleet's
 * test_lumilang_scope.py holds this count to the C on every document there.
 * `node packages/lumilangcheck/test_widget_depth.mjs`. */
import { LUMILANG_MAX_DEPTH, check, widgetDepth } from "./lumilangcheck.js";

const bad = [];
const box = (kid) => ({ type: "box", children: kid ? [kid] : [] });
const boxes = (n, inner) => { for (let k = 0; k < n; k++) inner = box(inner); return inner; };
// A box, then `k` nested instances each rooted in a box, then `extra` boxes: 1 + 2k + extra levels.
function chain(k, extra) {
  const components = {};
  for (let i = 0; i < k; i++) components[`c${i}`] = { root: box(i + 1 < k ? { type: `c${i + 1}`, id: "i" } : boxes(extra, null)) };
  return { lumilang: 1, id: "t", components, root: box({ type: "c0", id: "i" }) };
}
const deep = (doc) => check(doc).some((f) => f.rule === "depth" && /levels deep, past the panel's/.test(f.message));
const at = chain((LUMILANG_MAX_DEPTH - 1) >> 1, (LUMILANG_MAX_DEPTH - 1) % 2);
const past = chain((LUMILANG_MAX_DEPTH - 1) >> 1, ((LUMILANG_MAX_DEPTH - 1) % 2) + 1);
if (widgetDepth(at) !== LUMILANG_MAX_DEPTH) bad.push(`the bound document counts ${widgetDepth(at)}, want ${LUMILANG_MAX_DEPTH}`);
if (deep(at)) bad.push(`${LUMILANG_MAX_DEPTH} levels must not be refused`);
if (widgetDepth(past) !== LUMILANG_MAX_DEPTH + 1 || !deep(past)) bad.push(`${LUMILANG_MAX_DEPTH + 1} levels must be refused`);
const plain = { lumilang: 1, id: "p", root: boxes(5, { type: "label", text: "x" }) };
if (widgetDepth(plain) !== 6) bad.push(`5 boxes and a label are 6 levels, got ${widgetDepth(plain)}`);
const shapes = { lumilang: 1, id: "s", root: { type: "shapes", children: [boxes(20, null)] } };
if (widgetDepth(shapes) !== 1) bad.push("a shapes group's children are drawn by it, not built: 1 level");
for (const b of bad) console.log(`FAIL ${b}`);
console.log(`widget depth: ${bad.length ? "FAIL" : "ok"}, cap ${LUMILANG_MAX_DEPTH}`);
process.exit(bad.length ? 1 : 0);
