/* A document's widgets against the records' limit: pages one KEY shows one at a time count their page with the most
 * widgets, what is not provably exclusive keeps the sum; and every load needs one pool figure whatever the document,
 * LUMILANG_RECORDS_POOL_BYTES, EASE_SLOTS sweeps of LUMILANG_EASE_POOL_BYTES and LUMILANG_POOL_RESERVE, which display-fleet's
 * lumilang/test_lumilangcheck.mjs holds to the engine (CAP-1). A page number in quotes is named. `node packages/lumilangcheck/test_page_budget.mjs [--mutants]` */
import { lowerValues } from "./valuesyntax.js";
import { check, EASE_POOL_BYTES, EASE_SLOTS, loadPoolBytes, pageOf, POOL_RESERVE, RECORDS_POOL_BYTES } from "./lumilangcheck.js";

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

// Every load needs one pool figure per pointer width, whatever the document holds: its eases are not counted.
const refused = (d, pool, pointer) => check(d, { manifest: { max_nodes: 1000, pool_bytes: pool, ...(pointer ? { pointer_bytes: pointer } : {}) } })
  .some((f) => f.rule === "budget" && f.severity === "error");
const eased = (count) => doc([{ type: "repeat", count, binding: { value: { $: "xs", ease: "follow" } }, children: [{ type: "box" }] }]);
want(POOL_RESERVE, 2048, "the reserve is LUMILANG_POOL_RESERVE");
for (const [pointer, need] of [[4, 4704], [8, 6112], [undefined, 4704]]) {
  want(loadPoolBytes(pointer), need, `pointer_bytes ${pointer}: the records, ${EASE_SLOTS} sweeps and the reserve`);
  for (const d of [doc([]), eased(16), eased(40)]) {
    want(refused(d, need, pointer), false, `pointer_bytes ${pointer}: the figure fits`);
    want(refused(d, need - 1, pointer), true, `pointer_bytes ${pointer}: one byte short is refused`);
  }
}
want(RECORDS_POOL_BYTES[8], 1504, "the host's figure");
want(EASE_POOL_BYTES[8], 160, "the host's sweep: sunburst's 16 hold 2,560 B [host, measured]");
// A page number in quotes is a text, equal to no number: the page never shows, so the check names it and rewrites it.
const quoted = (value, hidden = "{page != 1}") => {
  const d = doc([{ type: "button", id: "k", text: "x", on: { tap: { set: { page: value } } } }, { type: "col", hidden, children: [] }]);
  return check(d).filter((f) => f.rule === "quoted-number");
};
want(quoted("1").length, 1, "a key sets the text \"1\" for a page number");
want(JSON.stringify(quoted("1")[0]?.fix_ops), JSON.stringify([{ op: "replace", path: "/root/children/0/on/tap/set/page", value: 1 }]), "its fix writes the number");
want(quoted(1).length, 0, "a number is what the page compares");
want(quoted("007").length, 0, "a code with leading zeros is a text on purpose");
want(quoted("1")[0]?.fix_safe ?? false, false, "its fix is offered, never made unasked");
want(quoted("one").length, 0, "a word is a text on purpose");
want(quoted("1", "{page != '1'}").length, 0, "a text compared with a text matches");
want(quoted("-1", "{page == -1}").length, 1, "a negative number");
want(quoted("1", "{page < 2}").length, 0, "only a compare for equality");
want(check({ ...doc([page(0, 1), page(1, 1)]), on: { swipe: { left: { set: { page: "1" } } } } }).filter((f) => f.rule === "quoted-number").length, 1, "a swipe sets a text");
for (const b of bad) console.log(`FAIL ${b}`);
console.log(`page budget: ${bad.length ? "FAIL" : "ok"}`);
if (bad.length) process.exit(1);

// --- planted slips ------------------------------------------------------------------------------------------------------

const SLIPS = [
  ["lumilangcheck.js", "{ 4: 928, 8: 1504 }", "{ 4: 928, 8: 928 }", "the host is charged a board's figure"],
  ["lumilangcheck.js", "EASE_POOL_BYTES[width] + POOL_RESERVE", "EASE_POOL_BYTES[width]", "the reserve is not charged"],
  ["lumilangcheck.js", "EASE_SLOTS * EASE_POOL_BYTES[width]", "0 * EASE_POOL_BYTES[width]", "no sweep is kept"],
  ["lumilangcheck.js", "if (pool && bytes > pool)", "if (pool && bytes > pool + 1)", "one byte short passes"],
  ["lumilangcheck.js", "nodes += new Set(ns).size === ns.length ? Math.max(...each)", "nodes += true ? Math.max(...each)", "two pages on one N count as one"],
  ["lumilangcheck.js", "\"text\" in node ? 2 : 1", "\"text\" in node ? 1 : 1", "a button's text is no widget"],
  ["lumilangcheck.js", "!compared.has(key) || typeof v !== \"string\"", "typeof v !== \"string\"", "a text compared with a text is named"],
  ["lumilangcheck.js", "*[=!]= *-?", "*[=!<>]=? *-?", "a compare for more or less is named"],
];
if (process.argv.includes("--mutants")) {
  const { runSlips } = await import("./plantedslips.mjs");
  await runSlips("test_page_budget.mjs", SLIPS);
}
