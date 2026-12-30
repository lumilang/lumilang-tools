/* Where a value string reads decides what it may say (FMT-29): `vw` and `vh` are units in the points of a line or polygon and nowhere else, as the engine's compile_unit() has them,
 * and a flag (`checked`, `hidden`, `disabled`) is true, false or a value string, never a number, a parameter's number reaching one included (the engine reads it as not true).
 * `node packages/lumilangcheck/test_places.mjs [--mutants]` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";
import { compileValue, evalValue } from "./fvalue.js";
import { lowerValues } from "./valuesyntax.js";
import { shapeFaults } from "./messagerules.mjs";
import { runSlips } from "./plantedslips.mjs";

let n = 0;
const same = (got, want, what) => { assert.deepEqual(got, want, what); n++; };
const ok = (cond, what) => { assert.ok(cond, what); n++; };
const box = (node, extra = {}) => ({ lumilang: 1, id: "t", ...extra, root: { type: "box", width: "fill", height: "fill", children: [node] } });
const errors = (doc, state = { level: 1, n: 2, x: 1 }) => check(doc, { state }).filter((f) => f.severity === "error");
const line = (points, extra = {}) => ({ type: "line", id: "l", width: 40, height: 20, points, ...extra });

// --- vw and vh: units in the points of a line or polygon ----------------------------------------------------------------------
{
  const accepted = {
    "a point of a line": line([[10, 10], [90, "{20vh}"]]),
    "a point of a polygon": { type: "polygon", id: "p", width: 40, height: 20, points: [[0, 0], ["{20vw}", 0], [50, "{level * 10vh}"]] },
    "an {x, y} point": line([[0, 0], { x: "{20vw + level}", y: 50 }]),
    "a generated run": line([[0, 0], { repeat: { count: 3, x: "{i * 10vw}", y: "{50 + 5vh}", period: 1000 } }]),
    "a polar point": line([[0, 0], { radius: "{20vw}", angle: 90 }]),
    "a line in a shapes group": { type: "shapes", id: "g", width: 40, height: 40, children: [{ type: "line", width: 40, height: 20, points: [[0, 0], ["{5vw}", 50]] }] },
  };
  for (const [what, node] of Object.entries(accepted)) same(errors(box(node)), [], `${what} reads vw and vh`);
  same(errors(box({ type: "wave", id: "w1", n: 5 }, { components: { wave: { params: { n: 1 }, root: { type: "line", width: 40, height: 20, points: [[0, 0], ["{n * 10vw}", 50]] } } } })), [], "so does one in a component's body");
  const refused = {
    "at": { type: "label", id: "a", text: "x", at: ["{20vw}", 20] },
    "a size": { type: "box", id: "b", width: "{20vw}", height: 10 },
    "a text": { type: "label", id: "a", text: "{20vw}" },
    "a flag": { type: "box", id: "b", width: 5, height: 5, hidden: "{level > 5vh}" },
    "a point in a 3D scene": { type: "shapes", id: "s", width: 40, height: 40, children: [{ type: "polyline", points: [[0, 0, "{5vw}"]] }] },
  };
  for (const [what, node] of Object.entries(refused)) {
    const found = errors(box(node));
    ok(found.length === 1 && found[0].rule === "value-unit" && /^`v[wh]` is a unit only in the points of a line or polygon: /.test(found[0].message), `${what}: ${found.map((f) => f.message)}`);
    ok(shapeFaults(found[0]).length === 0 && found[0].fix === "Use mm, %, px or deg here, or write it in `points`", found[0].fix);
  }
  same(errors(box({ type: "label", id: "a", text: "{5cm}" }))[0].message.startsWith("`cm` is not a unit"), true, "any other unit is still no unit");
  same(errors(box(line([[0, 0], ["{5cm}", 5]])))[0].message.startsWith("`cm` is not a unit"), true, "in a point too");
  // the program is the engine's: a unit reads its name, N times, as one key of the program (lumilang_value.inc's compile_unit(), recorded from it)
  const shape = (src, line) => { const c = compileValue(src, line); return [c.kind, c.size, c.keys, c.names]; };
  same(shape("{20vw}", true), ["ok", 9, ["vw"], []], "20vw in a point: 9 bytes, one key that is no state key");
  same(shape("{level + 10vw}", true), ["ok", 14, ["level", "vw"], ["level"]], "beside a state key");
  same(shape("{5mm}", true), ["ok", 9, ["mm"], []], "mm reads its name there");
  same(shape("{50%}", true), ["ok", 9, ["pct"], []], "and a percent");
  same(shape("{5mm + 2% + 1vh + 3vw}", true), ["ok", 35, ["mm", "pct", "vh", "vw"], []], "all four");
  same(shape("{max(level * 1%, 2mm)}", true), ["ok", 22, ["level", "pct", "mm"], ["level"]], "in a call");
  same(shape("{5mm}", false), ["ok", 5, [], []], "outside a point mm is one op, as before");
  same(shape("{20vw}", false)[0], "refused", "and vw is none");
  same(shape("{a + b + c + d + 1% + 2mm + 3vw + 4vh}", true)[0], "ok", "eight keys, the units' among them, are the limit");
  same(shape("{a + b + c + d + e + 1% + 2mm + 3vw + 4vh}", true)[0], "refused", "and a ninth is refused");
  same(evalValue(compileValue("{level + 10vw}", true), { lookup: () => 5, units: { vw: 2 } }).num, 25, "a point's value is its number plus 10 vw, with the line's vw");
  same(evalValue(compileValue("{20vw}", true)).num, 20, "a unit reads 1 where the caller names none");
  // what the checks that follow read: the unit stays on the expression of the point, and the unit's name is no state key
  same(lowerValues(box(line([[0, 0], ["{level + 10vw}", 5]])), { level: 1 }).doc.root.children[0].points[1][0].expr, "level + 10vw", "lowered with its unit, for the points rules");
  same(check(box(line([[0, 0], ["{20vw}", 5]])), { state: {} }).filter((f) => f.rule === "binding"), [], "vw is no state key: nothing named it is asked of the state");
}

// --- a flag is true, false or a value string -----------------------------------------------------------------------------------
{
  const FLAG = "a flag is true or false or a value string";
  for (const key of ["checked", "hidden", "disabled"]) {
    const node = (value) => ({ type: "button", id: "a", text: "x", [key]: value });
    const one = errors(box(node(1)));
    same(one.length, 1, `${key}: 1 is refused`);
    ok(one[0].message === `1 is a number, and ${FLAG}: the document is refused` && one[0].fix === "Write true or false, or a value string such as {x == 1}", `${one[0].message}. ${one[0].fix}`);
    ok(shapeFaults(one[0]).length === 0 && !one[0].fix_ops, "worded to the rules, and nothing rewritten");
    ok(errors(box(node("on")))[0].message.startsWith(`"on" is not a flag: ${FLAG}`), `${key}: a plain text is not one either`);
    same(errors(box(node("1")))[0].fix_ops, undefined, `${key}: "1" is not turned into the number 1`);
    for (const fine of [true, false, "{x == 1}", "{x}", "{level > 3 ? 1 : 0}"]) same(errors(box(node(fine))), [], `${key}: ${JSON.stringify(fine)} is a flag`);
  }
  // a parameter's value goes into a flag as it is
  const chip = (slot, body = "{on}", params = { on: false }) => ({ chip: { params, root: { type: "button", text: "x", [slot]: body } } });
  const instance = (slot, given, body, params) => box({ type: "chip", id: "c1", ...given }, { components: chip(slot, body, params) });
  for (const slot of ["checked", "hidden", "disabled"]) {
    const bad = errors(instance(slot, { on: 1 }));
    same(bad.length, 1, `${slot}: a parameter passed 1`);
    ok(bad[0].rule === "component" && bad[0].message === `\`on\` of 'chip' c1 is 1, which \`${slot}\` in the component does not take: ${FLAG}` && bad[0].fix === "Pass true, false or a value string such as {x == 1}", `${bad[0].message}. ${bad[0].fix}`);
    ok(shapeFaults(bad[0]).length === 0, "worded to the rules");
    ok(errors(instance(slot, { on: "yes" }))[0].message.includes("is \"yes\""), `${slot}: and a text`);
    for (const fine of [true, false, "{x == 1}", "{x}"]) same(errors(instance(slot, { on: fine })), [], `${slot}: a parameter passed ${JSON.stringify(fine)}`);
    same(errors(instance(slot, {})), [], `${slot}: the default false`);
    const dflt = errors(instance(slot, {}, "{on}", { on: 0 }));
    ok(dflt.length === 1 && dflt[0].message === `the default of \`on\` in 'chip' is 0, which \`${slot}\` in the component does not take: ${FLAG}`, `${slot}: a default of 0: ${dflt.map((f) => f.message)}`);
    same(errors(instance(slot, { on: 1 }, "{on == 1}", { on: 0 })), [], `${slot}: a number the expression compares is a number`);
    same(errors(instance(slot, { on: 5 }, "{on > 3}", { on: 0 })), [], `${slot}: and one it tests`);
  }
  same(lowerValues(instance("checked", {}), { x: 1 }).doc.components.chip.root.checked, { param: "on" }, "a lone parameter in a flag is lowered as the parameter, whose value the checks then see");
  same(lowerValues(instance("class", {}, "{on}"), { x: 1 }).doc.components.chip.root.class, undefined, "and only in a flag");
}

console.log(`test_places: ok, ${n} checks`);

// --- planted slips ------------------------------------------------------------------------------------------------------

const SLIPS = [
  ["fvalue.js", "for (const word of this.line ? [\"mm\", \"%\", \"px\", \"deg\", \"vw\", \"vh\"] : [\"mm\", \"%\", \"px\", \"deg\"]) if (this.suffix(word)) { unit = word; break; }", "for (const word of [\"mm\", \"%\", \"px\", \"deg\", \"vw\", \"vh\"]) if (this.suffix(word)) { unit = word; break; }", "vw is a unit everywhere"],
  ["fvalue.js", "for (const word of this.line ? [\"mm\", \"%\", \"px\", \"deg\", \"vw\", \"vh\"] : [\"mm\", \"%\", \"px\", \"deg\"]) if (this.suffix(word)) { unit = word; break; }", "for (const word of [\"mm\", \"%\", \"px\", \"deg\"]) if (this.suffix(word)) { unit = word; break; }", "vw is a unit nowhere"],
  ["fvalue.js", "keys: c.names, unitKeys: [...c.unitOnly]", "keys: c.names.filter((name) => !c.unitOnly.has(name)), unitKeys: [...c.unitOnly]", "a unit's key costs the program nothing"],
  ["fvalue.js", "names: c.names.filter((name) => !c.unitOnly.has(name))", "names: c.names", "a unit's name is asked of the state"],
  ["valuesyntax.js", "const c = compileValue(s, scope.points && (owner === \"line\" || owner === \"polygon\"));", "const c = compileValue(s, scope.points);", "vw is a unit in every points"],
  ["valuesyntax.js", "n.unit === \"mm\" || n.unit === \"%\" || n.unit === \"vw\" || n.unit === \"vh\"", "n.unit === \"mm\" || n.unit === \"%\"", "a point's vw is dropped from what the points rules read"],
  ["valuesyntax.js", "if (param && FLAG_KEYS.has(key)) return { param: lone.name };", "if (false) return { param: lone.name };", "a parameter in a flag is read as a number expression"],
  ["lumilangwords.js", "export const FLAG_KEYS = new Set([\"checked\", \"hidden\", \"disabled\", \"pause\"]);", "export const FLAG_KEYS = new Set([\"checked\", \"hidden\", \"pause\"]);", "disabled takes a number"],
  ["lumilangwords.js", "if (typeof value === \"number\" && FLAG_KEYS.has(key)) return", "if (false) return", "a number in a flag has the schema's own words"],
  ["lumilangcheck.js", "flag ? \"Pass true, false or a value string such as {x == 1}\"", "false ? \"Pass true, false or a value string such as {x == 1}\"", "a parameter's number is told to pass a value the slot takes"],
];
if (process.argv.includes("--mutants")) await runSlips("test_places.mjs", SLIPS);
