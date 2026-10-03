/* An expression nests at most EXPR_MAX_DEPTH deep, as lumilang_expr.inc compiles it: deeper is a `budget` problem,
 * never a crash on the device (DEV-21). `node packages/lumilangcheck/test_lumiexpr_depth.mjs`. */
import { EXPR_MAX_DEPTH, exprNodeCount, ExprError, scanExpr } from "./lumiexpr.js";

const bad = [];
const nest = (n, open, mid, close) => open.repeat(n) + mid + close.repeat(n);
const code = (src) => scanExpr(src).error?.code;
for (const [open, mid, close] of [["(", "1", ")"], ["abs(", "1", ")"], ["1?", "1", ":1"], ["(1+", "1", ")"]]) {
  const most = Math.floor((200 - mid.length) / (open.length + close.length));
  for (const n of [most, EXPR_MAX_DEPTH]) if (code(nest(n, open, mid, close)) !== "depth") bad.push(`${n} x ${open}..${close} not refused for depth`);
  if (code(nest(EXPR_MAX_DEPTH - 1, open, mid, close))) bad.push(`${EXPR_MAX_DEPTH - 1} x ${open}..${close} refused`);
}
if (exprNodeCount(`${"0?1:".repeat(20)}7`) !== 61) bad.push("a ternary's last branch is a loop, not a level");
try { exprNodeCount(nest(EXPR_MAX_DEPTH, "(", "1", ")")); bad.push("exprNodeCount accepted a too-deep expression"); } catch (e) { if (!(e instanceof ExprError)) throw e; }
for (const b of bad) console.log(`FAIL ${b}`);
console.log(`lumiexpr depth: ${bad.length ? "FAIL" : "ok"}, cap ${EXPR_MAX_DEPTH}`);
process.exit(bad.length ? 1 : 0);
