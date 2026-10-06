/* Every expression function compiles as lumilang_expr.inc's LUMIEXPR_FUNCS table does: its arity, one node for the call,
 * and the domain edge cases lumilang_expr.inc defines a result for compile like any other call (UI-42; the values are
 * panel/test/test_lumilang_expr.c's). `node packages/lumilangcheck/test_lumiexpr_funcs.mjs`. */
import { EXPR_FUNC_DOCS, EXPR_FUNCS, exprNodeCount, scanExpr } from "./lumiexpr.js";

const bad = [];
const code = (src) => scanExpr(src).error?.code;
// [source, nodes]: one row per function, its edge cases included.
const GOLDEN = [
  ["atan2(1, 1)", 3], ["atan2(0, 0)", 3], ["atan2(-0, -1)", 5], ["hypot(3, 4)", 3], ["sqrt(16)", 2], ["sqrt(-4)", 3],
  ["sign(-2.5)", 3], ["sign(0)", 2], ["wrap(-30, 360)", 4], ["wrap(5, 0)", 3], ["wrap(5, -3)", 4],
  ["map(5, 0, 10, 100, 200)", 6], ["map(5, 3, 3, 7, 9)", 6], ["log10(1000)", 2], ["log10(0)", 2], ["log10(-1)", 3],
  ["pow(-2, 2)", 4], ["pow(-8, 1/3)", 6], ["pow(0, -1)", 4], ["pow(10, 400)", 3],
  ["clamp(map(level, 0, 100, 0, 1), 0, 1)", 9], ["atan2(ty, tx) - beam", 5],
  ["tan(45)", 2], ["tan(90)", 2], ["asin(1)", 2], ["asin(2)", 2], ["acos(-1)", 3], ["acos(-2)", 3],
];
// Covered by test_lumilang_expr.c's functions() before this table existed.
const OLDER = ["cos", "sin", "min", "max", "clamp", "floor", "ceil", "round", "abs", "rand"];
for (const [src, n] of GOLDEN) {
  const got = code(src) ?? exprNodeCount(src);
  if (got !== n) bad.push(`${src}: ${got}, want ${n} node(s)`);
}
for (const [name, arity] of Object.entries(EXPR_FUNCS)) {
  if (!OLDER.includes(name) && !GOLDEN.some(([src]) => src.startsWith(`${name}(`))) bad.push(`${name} has no golden row`);
  const args = (k) => Array(k).fill("1").join(", ");
  if (code(`${name}(${args(arity)})`)) bad.push(`${name} with ${arity} argument(s) refused`);
  for (const k of [arity - 1, arity + 1]) if (k >= 0 && code(`${name}(${args(k)})`) !== "arity") bad.push(`${name} with ${k} argument(s) not refused for arity`);
  if (EXPR_FUNC_DOCS[name]?.params.length !== arity) bad.push(`EXPR_FUNC_DOCS.${name} does not name ${arity} parameter(s)`);
}
// atan is atan2's: one name for the angle of a point.
for (const name of ["atan"]) if (code(`${name}(1)`) !== "function") bad.push(`${name} is not a function`);
for (const b of bad) console.log(`FAIL ${b}`);
console.log(`lumiexpr functions: ${bad.length ? "FAIL" : "ok"}, ${Object.keys(EXPR_FUNCS).length} functions, ${GOLDEN.length} golden rows`);
process.exit(bad.length ? 1 : 0);
