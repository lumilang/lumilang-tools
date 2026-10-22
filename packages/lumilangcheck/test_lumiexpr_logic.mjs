/* `||` and `&&` are refused by name with what does their work, and an expression fault inside a
 * component is placed on the characters as written, not as expanded. `node packages/lumilangcheck/test_lumiexpr_logic.mjs`. */
import { check } from "./lumilangcheck.js";
import { scanExpr } from "./lumiexpr.js";

const bad = [];
const label = (expr) => ({ type: "label", text: "x", hidden: { expr } });
for (const src of ["a == 1 || b == 0", "a && b", "(a || b)", "abs(a || b)", "a ? b && c : 0"]) {
  const e = scanExpr(src).error, op = /\|\||&&/.exec(src);
  if (e?.code !== "logic" || e.at !== op.index || e.end !== op.index + 2) bad.push(`${src}: ${JSON.stringify(e)}`);
  else if (!/add two for or/.test(e.fix)) bad.push(`${src}: the fix does not say what replaces it`);
}
if (scanExpr("(a == 1) + (b == 1) > 0").error) bad.push("the sum the fix suggests is refused");
if (scanExpr("a b").error?.code !== "trailing") bad.push("other trailing text lost its own fault");

const inComponent = (expr) => ({ lumilang: 1, id: "t", components: { card: { params: { k: 0 }, root: { type: "box", children: [label(expr)] } } },
  root: { type: "box", children: [{ type: "card", id: "c1", k: 1 }] } });
for (const [src, at, code] of [["sel == k || lvl == 0", 9, "logic"], ["sel == k ) + 1", 9, "trailing"]]) {
  const fs = check(inComponent(src)).filter((f) => f.data?.code);
  const f = fs.find((x) => x.path === "components/card/root/0");
  if (!f || f.data.code !== code || f.token?.at !== at) bad.push(`in a component, '${src}': ${JSON.stringify(fs)}`);
}
const named = check(inComponent("nope(k)")).find((f) => f.data?.code === "function");
if (!named?.token || "nope(k)".slice(named.token.at, named.token.end) !== "nope") bad.push(`a bad call in a component: ${JSON.stringify(named)}`);

const frozen = check(inComponent("k + i")).find((f) => f.path === "components/card/root/0" && /never changes/.test(f.message));
if (!frozen || frozen.token) bad.push(`a fault with no code in a component: ${JSON.stringify(frozen)}`);

for (const b of bad) console.log(`FAIL ${b}`);
console.log(`lumiexpr logic: ${bad.length ? "FAIL" : "ok"}`);
process.exit(bad.length ? 1 : 0);
