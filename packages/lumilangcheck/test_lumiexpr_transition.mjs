/* transition() compiles as lumiexpr_parse_transition() does: one node past its value, and every refusal the panel
 * makes, each named. panel/test/test_lumilang_transition.c's `spelled` holds the same sources against the C.
 * `node packages/lumilangcheck/test_lumiexpr_transition.mjs`. */
import { checkText } from "./lumilangcheck.js";
import { exprNodeCount, lexExpr, scanExpr } from "./lumiexpr.js";

const bad = [];
const code = (src, points = false) => scanExpr(src, points).error?.code;
const GOOD = [
  ["transition(sp, 200ms, 'ease-in-out')", 2], ["transition(sp, 200ms)", 2], ["transition(a * 2, 200ms) + 1", 6],
  ["transition(a, 1ms, \"step-end\")", 2], ["transition(a, 200ms, 'ease-in')", 2], ["max(transition(a, 2000ms, 'bounce'), 0)", 4],
];
for (const [src, n] of GOOD) {
  const got = code(src) ?? exprNodeCount(src);
  if (got !== n) bad.push(`${src}: ${got}, want ${n} node(s)`);
}
const REFUSED = [
  ["transition(a)", "transition-duration"], ["transition(a, 200)", "transition-duration"], ["transition(a, 200, 'linear')", "transition-duration"], ["transition(a, 200s)", "transition-duration"],
  ["transition(a, 1.5ms)", "transition-duration"], ["transition(a, b)", "transition-duration"], ["transition(a, 200msx)", "transition-duration"],
  ["transition(a, 2001ms)", "transition-duration"], ["transition(a, 200ms, 'nope')", "transition-curve"], ["transition(a, 200ms, linear)", "transition-curve"],
  ["transition(a, 200ms, 'linear", "transition-curve"], ["transition(a, 200ms, 'linear', 1)", "paren"], ["transition(transition(a, 1ms), 2ms)", "transition-nested"],
  ["transition(a, 1ms) * transition(b, 1ms, 'overshoot')", "transition-many"],
];
for (const [src, want] of REFUSED) if (code(src) !== want) bad.push(`${src}: ${code(src)}, want ${want}`);
if (code("transition(a, 200ms, 'ease-in') + 5mm", true)) bad.push("a point expression refuses a transition()");
const names = lexExpr("transition(sp, 200ms, 'ease-in-out')").filter((t) => t.type === "name").length;
if (names !== 1) bad.push(`a curve lexes into ${names} names, not the one state key`);
/* Only a call is the function: a bare `transition` is a state key, read as any other. */
const labelWith = (expr, state) => checkText(JSON.stringify({ lumilang: 1, id: "t", root: { type: "box", children: [{ type: "label", text: [{ expr }] }] } }),
  { stateText: JSON.stringify(state) }).filter((f) => f.severity === "error");
if (!labelWith("transition * 2", { other: 0 }).some((f) => f.rule === "binding")) bad.push("an undeclared bare transition is not refused");
if (labelWith("transition * 2", { transition: 0 }).length) bad.push("a declared bare transition is refused");
/* A glide with no ease slot to keep warns; one on a label keeps its slot and does not. */
const jumps = (node) => checkText(JSON.stringify({ lumilang: 1, id: "t", root: { type: "box", children: [node] } }), { stateText: '{"home": 1}' })
  .some((f) => f.rule === "transition-jumps");
if (!jumps({ type: "shapes", width: 100, height: 100, children: [{ type: "line", points: [{ x: { expr: "transition(home, 200ms)" }, y: 0 }, { x: 5, y: 5 }] }] })) bad.push("a transition in a line's point does not warn");
if (jumps({ type: "label", text: [{ expr: "transition(home, 200ms)" }] })) bad.push("a transition on a label warns");
for (const b of bad) console.log(`FAIL ${b}`);
console.log(`lumiexpr transition: ${bad.length ? "FAIL" : "ok"}, ${GOOD.length + REFUSED.length} rows`);
process.exit(bad.length ? 1 : 0);
