/* Pages one KEY shows one at a time are charged the dearest, as lumilang_budget.inc's cost_node() charges them;
 * what is not provably exclusive keeps the sum (CAP-1). display-fleet's test_lumilang_algo.c holds the C to the
 * same documents and figures on its 64-bit host, which a manifest's `pointer_bytes: 8` asks for; a board's
 * manifest is charged the 32-bit table. `node packages/lumilangcheck/test_page_budget.mjs`. */
import { lowerValues } from "./valuesyntax.js";
import { check, pageOf, NODE_BYTES, BUDGET_BYTES, NODE_BYTES_64, BUDGET_BYTES_64 } from "./lumilangcheck.js";

const bad = [];
const page = (n, spacers, extra = {}) => ({ type: "col", ...extra, hidden: `{page != ${n}}`,
  children: Array.from({ length: spacers }, () => ({ type: "spacer" })) });
const doc = (kids) => ({ lumilang: 1, id: "p", root: { type: "col", children: kids } });
const charge = (d, extra = { pointer_bytes: 8 }) => {
  const f = check(d, { manifest: { max_nodes: 1, pool_bytes: 1, ...extra } }).find((x) => x.rule === "budget" && x.data?.bytes !== undefined);
  return f ? f.data.bytes : null;
};
const base = 512 + 416, col = 416, sp = 384;
const want = (got, exp, what) => { if (got !== exp) bad.push(`${what}: got ${got}, want ${exp}`); };
// The 64-bit column is the host table test_lumilang_algo.c measures against; the default is a 32-bit board's.
want(BUDGET_BYTES_64.screen + NODE_BYTES_64.col + NODE_BYTES_64.spacer, base + sp, "the 64-bit table is the host's");
// A `%` size LVGL cannot hold is held in the record: its box pays the resize hook once, a node nothing. `at` costs a node
// its align, x and y, whatever the kind. A whole percent costs nothing.
{
  const sized = (...kids) => charge({ ...doc(kids), classes: { share: { width: "12.5%" } } }, {});
  const plain = { type: "box", width: "50%", height: "50%" }, flat = sized(plain), two = sized(plain, plain);
  const { at, at_box: hook } = BUDGET_BYTES;
  const label = { type: "label", text: "x" };
  want(sized({ ...plain, width: "50.5%" }) - flat, hook, "a fractional width");
  want(sized({ ...plain, width: "50.5%", height: "50.5%" }) - flat, hook, "both axes, one charge");
  want(sized({ ...plain, width: "100.00%" }) - flat, 0, "a whole percent spelled with decimals");
  want(sized({ type: "box", height: "50%", class: "share" }) - flat, hook, "a class's fraction");
  want(sized({ ...plain, when: { compact: { width: "1.5%" } } }) - flat, hook, "a size class's fraction");
  want(sized({ ...plain, width: "50.5%" }, { ...plain, width: "1.5%" }) - two, hook, "a box's hook, once");
  want(sized({ ...plain, width: "{w % 3}" }) - flat, hook, "an expression holding a `%`");
  want(sized({ ...plain, width: "{w * 2}" }) - flat, 0, "an expression without a `%`");
  want(sized({ ...plain, at: [0, 0] }) - flat, at + hook, "a placed box");
  want(sized({ ...plain, width: "50.5%", at: [0, 0] }) - flat, at + hook, "a placed fraction: one hook");
  want(sized({ ...label, at: [0, 0] }) - sized(label), at + hook, "a placed label is charged as a box is");
}
// An instance's own size and `at` land on its root, which the budget charges as it does a written node.
{
  const cell = { cell: { root: { type: "box", children: [{ type: "box", id: "inner", width: "fill" }] } } };
  const placed = (extra) => charge({ ...doc([{ type: "cell", id: "c", width: 20, ...extra }]), components: cell }, {});
  const { at, at_box: hook } = BUDGET_BYTES;
  want(placed({ width: "50.5%" }) - placed({}), hook, "an instance's fractional width");
  want(placed({ at: [1, 2] }) - placed({}), at + hook, "an instance's own `at`");
}
const three = doc([page(0, 1), page(1, 3), page(2, 2)]);
want(charge(three, {}), BUDGET_BYTES.screen + 2 * NODE_BYTES.col + 3 * NODE_BYTES.spacer, "a board's manifest: the 32-bit table");
want(charge(three, { pointer_bytes: 4 }), charge(three, {}), "pointer_bytes 4 is a board's");
if (!(charge(three, {}) < charge(three))) bad.push("a 32-bit board is not charged less than the 64-bit host");
want(charge(doc([page(0, 1), page(1, 3), page(2, 2)])), base + col + 3 * sp, "three pages on one key: the dearest");
want(charge(doc([page(0, 1), page(1, 3), page(0, 2)])), base + 3 * col + 6 * sp, "two pages on one N: the sum");
want(charge(doc([page(0, 1, { when: { compact: { gap: 0 } } }), page(1, 3), page(2, 2)])),
  base + (col + sp) + (col + 3 * sp), "a page with a `when`: charged beside the dearest of the rest");
want(charge(doc(Array.from({ length: 12 }, (_, i) => page(i, 20)))), base + col + 20 * sp, "twelve pages of 21 widgets: one");
for (const [e, ok] of [["page != 3", true], [" sel.k != -2 ", true], ["page == 3", false], ["3 != page", false],
  ["page != 1234567", false], ["page != x", false]])
  if (!!pageOf(lowerValues({ lumilang: 1, id: "t", root: { type: "col", hidden: `{${e}}` } }).doc.root) !== ok) bad.push(`'${e}' is ${ok ? "" : "not "}a page`);
for (const b of bad) console.log(`FAIL ${b}`);
console.log(`page budget: ${bad.length ? "FAIL" : "ok"}`);
process.exit(bad.length ? 1 : 0);
