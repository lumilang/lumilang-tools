/* Pages one KEY shows one at a time are charged the dearest, as lumilang_budget.inc's cost_node() charges them;
 * what is not provably exclusive keeps the sum (CAP-1). display-fleet's test_lumilang_algo.c holds the C to the
 * same documents and figures. `node packages/lumilangcheck/test_page_budget.mjs`. */
import { check, pageOf } from "./lumilangcheck.js";

const bad = [];
const page = (n, spacers, extra = {}) => ({ type: "col", ...extra, hidden: { expr: `page != ${n}` },
  children: Array.from({ length: spacers }, () => ({ type: "spacer" })) });
const doc = (kids) => ({ lumilang: 1, id: "p", root: { type: "col", children: kids } });
const charge = (d) => {
  const f = check(d, { manifest: { max_nodes: 1, pool_bytes: 1 } }).find((x) => /cost about/.test(x.message));
  return f ? Number(/cost about (\d+) bytes/.exec(f.message)[1]) : null;
};
const base = 512 + 416, col = 416, sp = 384;
const want = (got, exp, what) => { if (got !== exp) bad.push(`${what}: got ${got}, want ${exp}`); };
want(charge(doc([page(0, 1), page(1, 3), page(2, 2)])), base + col + 3 * sp, "three pages on one key: the dearest");
want(charge(doc([page(0, 1), page(1, 3), page(0, 2)])), base + 3 * col + 6 * sp, "two pages on one N: the sum");
want(charge(doc([page(0, 1, { when: { compact: { gap: 0 } } }), page(1, 3), page(2, 2)])),
  base + (col + sp) + (col + 3 * sp), "a page with a `when`: charged beside the dearest of the rest");
want(charge(doc(Array.from({ length: 12 }, (_, i) => page(i, 20)))), base + col + 20 * sp, "twelve pages of 21 widgets: one");
for (const [e, ok] of [["page != 3", true], [" sel.k != -2 ", true], ["page == 3", false], ["3 != page", false],
  ["page != 1234567", false], ["page != x", false]])
  if (!!pageOf({ type: "col", hidden: { expr: e } }) !== ok) bad.push(`'${e}' is ${ok ? "" : "not "}a page`);
for (const b of bad) console.log(`FAIL ${b}`);
console.log(`page budget: ${bad.length ? "FAIL" : "ok"}`);
process.exit(bad.length ? 1 : 0);
