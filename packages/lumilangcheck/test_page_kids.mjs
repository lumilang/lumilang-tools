/* A parent that holds a page has at most LUMILANG_PAGE_KIDS_MAX (128) children, pages or not, as lumilang_budget.inc's
 * pages_crowded() counts them: more is a `page-kids` error at the parent, F189 on the panel, which refuses the document
 * whole (CAP-1). 128 is allowed; the count is of the parent's direct children; a page is `hidden: {expr: "KEY != N"}`
 * with no `when`. `node packages/lumilangcheck/test_page_kids.mjs`. */
import { LUMILANG_PAGE_KIDS_MAX, check } from "./lumilangcheck.js";
import { shapeFaults } from "./messagerules.mjs";

const bad = [];
const want = (got, exp, what) => { if (JSON.stringify(got) !== JSON.stringify(exp)) bad.push(`${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(exp)}`); };
const spacer = () => ({ type: "spacer" });
const page = (n, key = "page") => ({ type: "spacer", hidden: { expr: `${key} != ${n}` } });
const doc = (kids, extra = {}) => ({ lumilang: 1, id: "p", root: { type: "col", children: kids, ...extra } });
const plain = (n) => Array.from({ length: n }, spacer);
const pages = (n, key) => Array.from({ length: n }, (_, i) => page(i, key));
const found = (d, opts) => check(d, opts).filter((f) => f.rule === "page-kids");
const paths = (d, opts) => found(d, opts).map((f) => f.path);

want(LUMILANG_PAGE_KIDS_MAX, 128, "the limit is the panel's");

// At the limit: allowed, and over it, refused, whichever of the children is the page.
want(paths(doc(pages(128))), [], "128 pages");
want(paths(doc(pages(129))), ["root"], "129 pages");
want(paths(doc([...plain(127), page(0)])), [], "a page among 127 plain widgets");
want(paths(doc([...plain(128), page(0)])), ["root"], "one page among 128 plain widgets");
want(paths(doc([page(0), ...plain(128)])), ["root"], "a page first, then 128 plain widgets");
want(paths(doc(pages(128, "a"), {})), [], "128 pages on one key");
want(paths(doc([...pages(64, "a"), ...pages(65, "b")])), ["root"], "129 pages on two keys");
// The children are counted, not only the pages: no page, no limit.
want(paths(doc(plain(1000))), [], "1,000 children and no page");
want(paths(doc(plain(129))), [], "129 children and no page");
want(paths(doc(pages(800))), ["root"], "800 pages");
want(paths(doc(pages(800, "x"))), ["root"], "800 pages on one key");
want(paths(doc(pages(1600))), ["root"], "1,600 pages");
// What is not a page does not make a parent hold one.
const notPage = [
  ["a `when`", { type: "spacer", hidden: { expr: "page != 1" }, when: { compact: { gap: 0 } } }],
  ["a repeat", { type: "repeat", count: 2, hidden: { expr: "page != 1" }, children: [spacer()] }],
  ["an equality", { type: "spacer", hidden: { expr: "page == 1" } }],
  ["a number too long", { type: "spacer", hidden: { expr: "page != 1234567" } }],
  ["a plain `hidden`", { type: "spacer", hidden: true }],
];
for (const [what, k] of notPage) want(paths(doc([...plain(128), k])), [], `${what} is no page`);

// The finding: an error at the parent, with the limit, the count and the remedy.
{
  const [f, ...more] = found(doc(pages(129)));
  want(more.length, 0, "one finding for one parent");
  want(f.severity, "error", "severity");
  want(f.data, { children: 129, max: 128 }, "data");
  want(f.ref, "CAP-1", "ref");
  if (!/parent that holds a page/.test(f.message) || !/129 children/.test(f.message) || !/128/.test(f.message)) bad.push(`message names no parent, count or limit: ${f.message}`);
  if (!/refuses the document/.test(f.message)) bad.push(`message says no consequence: ${f.message}`);
  if (!/Split the children across parents/.test(f.fix) || !/reduce them to 128/.test(f.fix)) bad.push(`fix says no remedy: ${f.fix}`);
  for (const fault of shapeFaults(f)) bad.push(`wording: ${fault}`);
  const long = found(doc(pages(1600)))[0];
  for (const fault of shapeFaults(long)) bad.push(`wording at 1,600: ${fault}`);
  want(long.message.includes("1600 children"), true, "the count as written");
}

// Where: the parent, wherever it stands; each parent alone, a layer's too.
{
  const crowd = { type: "col", children: pages(129) };
  want(paths(doc([spacer(), crowd])), ["root/1"], "a nested parent");
  want(paths(doc([spacer(), { type: "row", children: [{ type: "box", children: [crowd] }] }])), ["root/1/0/0"], "a deep parent");
  want(paths({ ...doc([spacer()]), layers: [{ id: "sheet", root: crowd }] }), ["layers/0/root"], "a layer's root");
  want(paths(doc([crowd, crowd])), ["root/0", "root/1"], "two parents, two findings");
  want(paths(doc([{ type: "col", children: pages(128) }, { type: "col", children: pages(128) }])), [], "two parents at the limit");
}

// A parent the panel does not walk for pages: a `shapes` group's children are drawn by it; a `repeat`'s children are
// not a parent's (each is walked on its own); an `each` is charged its first child alone.
{
  const group = { type: "shapes", children: pages(300) };
  want(paths(doc([group])), [], "a shapes group's children");
  want(paths(doc([{ type: "repeat", count: 2, children: pages(300) }])), [], "a repeat's children");
  want(paths(doc([{ type: "repeat", count: 2, children: [{ type: "col", children: pages(129) }] }])), ["root/0/0"], "a parent inside a repeat");
  want(paths(doc([{ type: "col", each: { limit: 3 }, children: pages(300) }])), [], "an each's children");
}

// A component's parent is found where an instance writes it out, at the definition's own place.
{
  const cell = { root: { type: "col", children: pages(129) } };
  const used = { lumilang: 1, id: "c", components: { cell }, root: { type: "col", children: [{ type: "cell", id: "one" }, { type: "cell", id: "two" }] } };
  const found2 = found(used);
  want(found2.length, 1, "a component used twice is told once");
  want(found2[0]?.path, "components/cell/root", "and at its definition");
  const small = { ...used, components: { cell: { root: { type: "col", children: pages(128) } } } };
  want(paths(small), [], "a component at the limit");
}

// A manifest does not matter: the limit is the panel's, not a board's.
want(paths(doc(pages(129)), { manifest: { max_nodes: 100000, pool_bytes: 100000000 } }), ["root"], "with a manifest that has room");

for (const b of bad) console.log(`FAIL ${b}`);
console.log(`page kids: ${bad.length ? "FAIL" : "ok"}, limit ${LUMILANG_PAGE_KIDS_MAX}`);
process.exit(bad.length ? 1 : 0);
