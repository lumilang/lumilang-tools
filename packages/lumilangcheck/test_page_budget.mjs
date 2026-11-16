/* A document's widgets are counted as lumilang_budget.inc's cost_children() counts them: pages one KEY shows one at a time count
 * their page with the most widgets, what is not provably exclusive keeps the sum; and any document is charged the records' flat
 * pool figure, LUMILANG_RECORDS_POOL_BYTES and LUMILANG_POOL_RESERVE, and LUMILANG_EASE_POOL_BYTES for each value its eases can sweep
 * at once, which display-fleet's lumilang/test_lumilangcheck.mjs holds to the engine (CAP-1). `node packages/lumilangcheck/test_page_budget.mjs [--mutants]` */
import { lowerValues } from "./valuesyntax.js";
import { check, EASE_POOL_BYTES, EASE_SLOTS, pageOf, POOL_RESERVE, RECORDS_POOL_BYTES } from "./lumilangcheck.js";

const bad = [];
const page = (n, spacers, extra = {}) => ({ type: "col", ...extra, hidden: `{page != ${n}}`,
  children: Array.from({ length: spacers }, () => ({ type: "spacer" })) });
const doc = (kids) => ({ lumilang: 1, id: "p", root: { type: "col", children: kids } });
const widgets = (d) => {
  const f = check(d, { manifest: { max_nodes: 1 } }).find((x) => x.rule === "budget" && x.severity === "error");
  return f ? Number(/has (\d+) widgets/.exec(f.message)[1]) : null;
};
const want = (got, exp, what) => { if (got !== exp) bad.push(`${what}: got ${got}, want ${exp}`); };
want(widgets(doc([page(0, 1), page(1, 3), page(2, 2)])), 5, "three pages on one key: the one with the most");
want(widgets(doc([page(0, 1), page(1, 3), page(0, 2)])), 10, "two pages on one N: the sum");
want(widgets(doc([page(0, 1, { when: { compact: { gap: 0 } } }), page(1, 3), page(2, 2)])), 7, "a page with a `when`: counted beside the largest of the rest");
want(widgets(doc(Array.from({ length: 12 }, (_, i) => page(i, 20)))), 22, "twelve pages of 21 widgets: one");
want(widgets(doc([{ type: "button", text: "x" }, { type: "button" }])), 4, "a button with text is two widgets");
for (const [e, ok] of [["page != 3", true], [" sel.k != -2 ", true], ["page == 3", false], ["3 != page", false],
  ["page != 1234567", false], ["page != x", false]])
  if (!!pageOf(lowerValues({ lumilang: 1, id: "t", root: { type: "col", hidden: `{${e}}` } }).doc.root) !== ok) bad.push(`'${e}' is ${ok ? "" : "not "}a page`);

// The pool charge is one figure per pointer width, whatever the document holds.
const refused = (d, pool, pointer) => check(d, { manifest: { max_nodes: 1000, pool_bytes: pool, ...(pointer ? { pointer_bytes: pointer } : {}) } })
  .some((f) => f.rule === "budget" && f.severity === "error");
const big = doc(Array.from({ length: 200 }, () => ({ type: "slider", min: 0, max: 10, value: 5 })));
want(POOL_RESERVE, 2048, "the reserve is LUMILANG_POOL_RESERVE");
for (const [pointer, need] of [[4, 1120], [8, 1904], [undefined, 1120]]) {
  want(refused(big, need + POOL_RESERVE, pointer), false, `pointer_bytes ${pointer}: ${need} B and the reserve fit`);
  want(refused(doc([]), need + POOL_RESERVE - 1, pointer), true, `pointer_bytes ${pointer}: one byte short is refused`);
}
want(RECORDS_POOL_BYTES[8], 1904, "the host's figure");

// A running ease holds one animation in the pool: each value an ease sweeps, once a repeat's copy, at most EASE_SLOTS.
const eased = (count, extra = {}) => doc([{ type: "repeat", count, binding: { value: { $: "xs", ease: "follow" } },
  children: [{ type: "box", ...extra }] }]);
for (const pointer of [4, 8]) {
  const need = RECORDS_POOL_BYTES[pointer] + POOL_RESERVE, sweep = EASE_POOL_BYTES[pointer];
  want(refused(eased(16), need + 16 * sweep, pointer), false, `pointer_bytes ${pointer}: sixteen sweeps fit their charge`);
  want(refused(eased(16), need + 16 * sweep - 1, pointer), true, `pointer_bytes ${pointer}: sixteen sweeps one byte short are refused`);
  want(refused(eased(40), need + EASE_SLOTS * sweep, pointer), false, `pointer_bytes ${pointer}: past ${EASE_SLOTS} values snap, uncharged`);
  want(refused(eased(3, { width: { $: "w", ease: "follow" } }), need + 6 * sweep - 1, pointer), true,
    `pointer_bytes ${pointer}: a copy's eased width sweeps beside the repeat's binding`);
}
want(EASE_POOL_BYTES[8], 160, "the host's sweep: sunburst's 16 hold 2,560 B [host, measured]");
for (const b of bad) console.log(`FAIL ${b}`);
console.log(`page budget: ${bad.length ? "FAIL" : "ok"}`);
if (bad.length) process.exit(1);

// --- planted slips ------------------------------------------------------------------------------------------------------

const SLIPS = [
  ["lumilangcheck.js", "{ 4: 1120, 8: 1904 }", "{ 4: 1120, 8: 1120 }", "the host is charged a board's figure"],
  ["lumilangcheck.js", "if (pool && bytes + POOL_RESERVE > pool)", "if (pool && bytes > pool)", "the reserve is not charged"],
  ["lumilangcheck.js", "nodes += new Set(ns).size === ns.length ? Math.max(...each)", "nodes += true ? Math.max(...each)", "two pages on one N count as one"],
  ["lumilangcheck.js", "\"text\" in node ? 2 : 1", "\"text\" in node ? 1 : 1", "a button's text is no widget"],
  ["lumilangcheck.js", "if (c !== null) return c * (nodeEases(node) + below());", "if (c !== null) return nodeEases(node) + below();", "a repeat's copies sweep once between them"],
  ["lumilangcheck.js", "Math.min(eases, EASE_SLOTS) * EASE_POOL_BYTES[width]", "Math.min(eases, EASE_SLOTS) * 0", "no sweep is charged"],
  ["lumilangcheck.js", "Math.min(eases, EASE_SLOTS) *", "eases *", "past EASE_SLOTS a value is charged though it snaps"],
];
if (process.argv.includes("--mutants")) {
  const { runSlips } = await import("./plantedslips.mjs");
  await runSlips("test_page_budget.mjs", SLIPS);
}
