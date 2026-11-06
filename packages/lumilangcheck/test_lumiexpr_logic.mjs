/* `||` and `&&` compile as the device does; `|`, `&`, `??` and `!` are refused by name with what to write, and an
 * expression fault inside a component is placed on the characters as written, not as expanded.
 * `node packages/lumilangcheck/test_lumiexpr_logic.mjs`. @req UI-133 */
import { check } from "./lumilangcheck.js";
import { exprNodeCount, lexExpr, scanExpr } from "./lumiexpr.js";

const bad = [];
const label = (expr) => ({ type: "label", text: "x", hidden: `{${expr}}` });
// lumilang_expr.inc's operators emit one instruction each; panel/test/test_lumilang_expr.c holds the same counts.
for (const [src, nodes] of [["a || b", 3], ["a && b", 3], ["(a || b)", 3], ["abs(a || b)", 4], ["a ? b && c : 0", 6], ["a == 1 || v == 0", 7],
  ["a || b || c", 5], ["a || b && c", 5], ["a && b || c", 5], ["a ? 1 : b || c", 6], ["a || b ? 1 : 2", 6]]) {
  const scanned = scanExpr(src);
  if (scanned.error || scanned.count !== nodes) bad.push(`${src}: ${JSON.stringify(scanned.error)} count ${scanned.count}, want ${nodes}`);
}
if (exprNodeCount("a || b == c") !== 5 || scanExpr("a || b").refs.length !== 2) bad.push("the operands of || are read as names");
const operators = lexExpr("a||b&&c").filter((token) => token.type === "operator").length;
if (operators !== 2) bad.push(`the lexer sees ${operators} operators in a||b&&c, want 2`);

for (const [src, text, fix] of [["a | b", "|", /&& for and, \|\| for or/], ["a & b", "&", /&& for and/], ["a ?? b", "??", /a \|\| b/], ["!a", "!", /== 0/],
  ["(a | b)", "|", /&& for and/], ["abs(a & b)", "&", /&& for and/], ["a ? b | c : 0", "|", /&& for and/], ["a || | b", "|", /&& for and/]]) {
  const e = scanExpr(src).error, at = src.lastIndexOf(text);
  if (e?.code !== "logic" || e.at !== at || e.end !== at + text.length) bad.push(`${src}: ${JSON.stringify(e)}`);
  else if (!fix.test(e.fix)) bad.push(`${src}: the fix does not say what replaces it: ${e.fix}`);
}
if (scanExpr("a != b").error) bad.push("!= is an operator");
if (scanExpr("a ? b : c ? d : e").error) bad.push("a ternary chain still compiles");
if (scanExpr("a b").error?.code !== "trailing") bad.push("other trailing text lost its own fault");
if (scanExpr("a ||").error?.code !== "end") bad.push("an operator with no right side is 'too early'");

const inComponent = (expr) => ({ lumilang: 1, id: "t", components: { card: { params: { k: 0 }, root: { type: "box", children: [label(expr)] } } },
  root: { type: "box", children: [{ type: "card", id: "c1", k: 1 }] } });
for (const [src, at, code] of [["sel == k | lvl == 0", 10, "value-logic"], ["sel == k ) + 1", 10, "value-trailing"]]) {
  const fs = check(inComponent(src)).filter((f) => f.data?.code);
  const f = fs.find((x) => x.path === "components/card/root/0");
  if (!f || f.data.code !== code || f.token?.at !== at) bad.push(`in a component, '${src}': ${JSON.stringify(fs)}`);
}
if (check(inComponent("sel == k || lvl == 0")).some((f) => f.data?.code)) bad.push("|| inside a component is refused");
const named = check(inComponent("nope(k)")).find((f) => f.data?.code === "value-function");
if (!named?.token || "{nope(k)}".slice(named.token.at, named.token.end) !== "nope") bad.push(`a bad call in a component: ${JSON.stringify(named)}`);

const frozen = check(inComponent("k + i")).find((f) => f.path === "components/card/root/0" && /never changes/.test(f.message));
if (!frozen) bad.push(`a fault with no code in a component: ${JSON.stringify(frozen)}`);

for (const b of bad) console.log(`FAIL ${b}`);
console.log(`lumiexpr logic: ${bad.length ? "FAIL" : "ok"}`);
process.exit(bad.length ? 1 : 0);
