/* A position is percent of a box, never pixels: what the checker says and fixes when a model writes pixels, a percent sign, polar words or x and y.
 * `--fix` never turns pixels into percent, never rewrites or deletes a unit the author wrote, keeps a polar distance out of `border-radius`; a refusal names the box and the
 * number to write only when the board and the document give the box exactly. `node packages/lumilangcheck/test_position.mjs [--mutants]` */
import assert from "node:assert/strict";
import { check } from "./lumilangcheck.js";
import { fixDocument } from "./lumilangfix.js";
import { applyOperations } from "./fixops.js";
import { shapeFaults } from "./messagerules.mjs";
import { runSlips } from "./plantedslips.mjs";

let n = 0;
const same = (got, want, what) => { assert.deepEqual(got, want, what); n++; };
const ok = (cond, what) => { assert.ok(cond, what); n++; };

const BOARD = { panel: { w: 240, h: 200, dpi: 150 } };
const box = (children, own = {}) => ({ lumilang: 1, id: "t", root: { type: "box", width: "fill", height: "fill", ...own, children } });
const label = (extra) => ({ type: "label", id: "a", text: "x", ...extra });
const line = (extra) => ({ type: "line", id: "l", width: 40, height: 20, points: [[0, 0], [5, 5]], ...extra });
const found = (doc, opts = {}) => check(doc, { state: { temp: 1 }, ...opts }).filter((f) => f.severity === "error");
const one = (doc, opts) => { const f = found(doc, opts); same(f.length, 1, `one refusal: ${JSON.stringify(f.map((x) => x.message))}`); for (const fault of shapeFaults(f[0])) assert.fail(`${f[0].message}. ${f[0].fix}: ${fault}`); return f[0]; };
const says = (f) => `${f.message}. ${f.fix}`;

// --- pixels in `at` and `points` are refused, with no fix made up -------------------------------------------------
{
  const f = found(box([label({ at: ["40px", "20px"] })]));
  same(f.length, 1, "the pixel string is refused (the schema names the first of a pair)");
  ok(f.every((x) => !x.fix_ops), "and carries no replacement: 40 px is not 40 percent");
  ok(/"40px" is pixels: `at` is percent of the parent box/.test(f[0].message) && /Write 0 to 100, 50 the middle/.test(f[0].fix), says(f[0]));
  const mended = fixDocument(box([label({ at: ["40px", "20px"] })]));
  same(mended.doc.root.children[0].at, ["40px", "20px"], "--fix leaves pixels as written");
  same(mended.changes, [], "and says nothing was changed");
  same(fixDocument(box([label({ at: { x: "40px", y: "20px" } })])).changes, [], "an object position too");
  same(fixDocument(box([label({ at: { radius: "20px", angle: 90 } })])).changes, [], "and a polar radius");
  same(fixDocument(box([line({ points: [[0, 0], ["40px", 5]] })])).changes, [], "and a point of a line");
}
{
  const f = one(box([label({ at: ["60px", 20] })]), { manifest: BOARD });
  ok(f.message.includes("`at` is percent of this box (240 x 200 px)") && f.fix === "If 60 px is from the box's left edge to the element's centre, write 25", `the box and the number: ${says(f)}`);
  const y = one(box([label({ at: [10, "50px"] })]), { manifest: BOARD });
  ok(y.fix === "If 50 px is from the box's top edge to the element's centre, write 25", `the height for y: ${says(y)}`);
  const inner = one(box([{ type: "box", id: "b", width: "50%", height: 100, children: [label({ at: [156, 40] })] }]), { manifest: BOARD });
  ok(inner.message.includes("(120 x 100 px)") && inner.fix.startsWith("Write 0 to 100, 50 the middle: 156 px is past"), `a box inside the root: ${says(inner)}`);
}

// --- a number above 100 says percent, and the pixels it may be ----------------------------------------------------
{
  const plain = one(box([label({ at: [156, 40] })]));
  ok(plain.message.startsWith("156 is above 100: `at` is percent of the parent box") && plain.fix === "Write 0 to 100, 50 the middle; pixels need the box's size to convert", `without a board: ${says(plain)}`);
  const named = one(box([label({ at: [156, 40] })]), { manifest: BOARD });
  ok(named.message.startsWith("156 is above 100: `at` is percent of this box (240 x 200 px)") && named.fix === "If 156 px is from the box's left edge to the element's centre, write 65", `with a board: ${says(named)}`);
  ok(one(box([label({ at: { x: 10, y: 150 } })]), { manifest: BOARD }).fix === "If 150 px is from the box's top edge to the element's centre, write 75", "y against the height");
  /* the box is the engine's to lay out: any other size, a class, padding, a gap in the way, and no number is guessed */
  for (const [what, own] of [["hug", { width: "hug" }], ["no size", { width: undefined, height: undefined }], ["a class", { class: "c" }], ["padding", { padding: 4 }], ["a margin", { margin: 2 }]]) {
    const f = one(box([{ type: "box", id: "b", width: "fill", height: "fill", ...own, children: [label({ at: [156, 40] })] }], {}), { manifest: BOARD });
    ok(f.message.includes("the parent box") && !f.fix.startsWith("If "), `${what} in the way: no number: ${says(f)}`);
  }
  ok(one(box([{ type: "col", id: "c", width: "fill", height: "fill", children: [{ type: "box", id: "b", width: 100, height: 100, children: [label({ at: [156, 40] })] }] }]), { manifest: BOARD }).fix.startsWith("Write 0 to 100"), "a col above the box: layout decides");
  const radius = one(box([label({ at: { radius: 76, angle: 3 } })]));
  ok(radius.message.startsWith("76 is above 50: `at` is percent of the parent box, and 50 is the edge") && radius.fix.startsWith("Write 0 to 50, 50 the edge"), says(radius));
  const point = one(box([line({ points: [[0, 0], [120, 5]] })]), { manifest: BOARD });
  ok(point.message.startsWith("120 is above 100: `points` is percent of the shape's box") && !point.fix.startsWith("If "), `a point has the shape's box: ${says(point)}`);
}

// --- a percent sign is meaning the author wrote: refused with what is true, never rewritten or deleted ----------------
{
  const f = one(box([label({ at: ["25%", 40] })]));
  ok(f.message.startsWith('"25%" has a percent sign: `at` is already percent of the parent box') && f.fix === "Write 25 without the percent sign", says(f));
  ok(!f.fix_ops && f.fix_safe === undefined, "no operation, safe or not");
  for (const doc of [
    box([label({ at: ["25%", "40.5%"] })]), box([label({ at: { x: "25%", y: "40%" } })]), box([line({ points: [[0, 0], ["50%", "5%"]] })]),
    box([label({ at: { radius: "40%", angle: 90 } })]), box([label({ at: ["25%", "40px"] })]),
  ]) {
    const before = JSON.stringify(doc), mended = fixDocument(doc);
    same(JSON.stringify(mended.doc), before, `--fix leaves ${JSON.stringify(doc.root.children[0].at ?? doc.root.children[0].points)} as written`);
    same(mended.changes, [], "and changes nothing");
    ok(found(doc).length > 0, "which stays refused");
  }
  for (const bad of ["150%", "-5%", "33.333%"]) {
    const g = one(box([label({ at: [bad, 40] })]));
    ok(!g.fix_ops && g.fix.startsWith("Write 0 to 100, percent of the parent box without the sign"), `${bad}: ${says(g)}`);
  }
  ok(one(box([label({ at: { radius: "60%", angle: 90 } })])).fix.startsWith("Write 0 to 50"), "60% is past a radius's 50");
  ok(one(box([line({ points: [[0, 0], ["50%", 5]] })])).message.includes("`points` is already percent of the shape's box"), "a point says its own box");
}

// --- a distance beside an angle is not a corner ---------------------------------------------------------------------
{
  const both = found(box([label({ radius: 40, angle: 90 })]));
  same(both.length, 2, "radius and angle are both refused");
  ok(both.every((f) => !f.fix_ops), "with no operation");
  ok(both[0].fix === "Place it with `at`: {radius, angle}, radius 0 to 50, 50 the edge", says(both[0]));
  same(fixDocument(box([label({ radius: 40, angle: 90 })])).doc.root.children[0].style, undefined, "--fix does not move it into style");
  const alone = one(box([label({ radius: "2mm" })]));
  ok(alone.fix === "Move it to `style.border-radius`" && alone.fix_safe === true, "a radius alone is still a corner");
  const placed = one(box([label({ at: [50, 50], radius: 4 })]));
  ok(placed.fix === "Move it to `style.border-radius`" && placed.fix_safe === false, "a radius beside `at` is offered, never applied");
  same(fixDocument(box([label({ at: [50, 50], radius: 4 })])).doc.root.children[0].style, undefined, "--fix leaves it");
  const shape = one(box([line({ radius: 40 })]));
  ok(shape.fix === "Move it to `style.border-radius`" && shape.fix_safe === false, "a radius beside `points` is offered, never applied");
}

// --- the other words models write for a position --------------------------------------------------------------------
{
  const xy = found(box([label({ x: 40, y: 20, width: 40, height: 10 })]), { manifest: BOARD });
  same(xy.map((f) => f.fix), ["If 40 px is the element's left edge in this box, write 25", "If 20 px is the element's top edge in this box, write 12.5"], "x and y with the board: the top-left corner plus half the size");
  ok(xy.every((f) => !f.fix_ops && shapeFaults(f).length === 0), "refused, never converted");
  same(found(box([label({ left: "40px", top: 20 })])).map((f) => f.fix), Array(2).fill("Use `at` in a `box`: [x, y] as percent of the box, not pixels"), "left and top without a board");
  same(found(box([label({ x: 40, y: 20 })]), { manifest: BOARD }).map((f) => f.fix), Array(2).fill("Use `at` in a `box`: [x, y] as percent of the box, not pixels"), "a size the document does not say: no number");
  same(found(box([label({ x: 400, width: 40 })]), { manifest: BOARD }).map((f) => f.fix), ["Use `at` in a `box`: [x, y] as percent of the box, not pixels"], "past the box: no number");
  same(found(box([label({ cx: 120, cy: 100 })]), { manifest: BOARD }).map((f) => f.fix), ["If 120 px is from the box's left edge to the centre, write 50", "If 100 px is from the box's top edge to the centre, write 50"], "cx and cy are centres");
  same(found(box([label({ r: 5 })])).map((f) => f.fix), ["Write `width` and `height` as 2r, and place it with `at`"], "r is half a size");
  same(found(box([label({ theta: 3 })])).map((f) => f.fix), ["Write `angle` in `at`: degrees clockwise from three o'clock"], "theta");
  same(found(box([label({ distance: 3 })])).map((f) => f.fix), ["Write `radius` in `at`: 0 to 50, 50 the edge"], "distance");
  same(found(box([label({ angle: 30 })])).map((f) => f.fix), ["To place by angle, write `at`: {radius, angle}, radius 0 to 50"], "angle on a label");
  same(found(box([line({ angle: 30 })])).map((f) => f.fix), ["Write `rotate`: degrees clockwise about the shape's centre"], "angle on a line is rotate");
  same(found(box([line({ rotation: 30 })])).map((f) => f.fix), ["Write `rotate`: degrees clockwise about the shape's centre"], "rotation on a line is rotate");
  same(found(box([label({ rotation: 30 })])).map((f) => f.fix), ["Only a line, a polygon or a path takes `rotate`"], "rotation on a label");
  ok([line({ angle: 30 }), line({ rotation: 30 }), label({ rotation: 30 })].every((node) => found(box([node])).every((f) => !f.fix_ops)), "none of them is renamed: that is for the safe renames, not this change");
  for (const [written, fix] of [
    [{ r: 40, angle: 90 }, "Write `radius` for `r` (0 to 50)"],
    [{ radius: 40, theta: 90 }, "Write `angle` for `theta`"],
    [{ r: 40, theta: 90 }, "Write `radius` for `r` (0 to 50) and `angle` for `theta`"],
    [{ left: 40, top: 20 }, "Write `x` for `left` and `y` for `top` (percent, not pixels)"],
    [{ cx: 40, cy: 20 }, "Write `x` for `cx` and `y` for `cy` (percent, not pixels)"],
  ]) {
    const f = one(box([label({ at: written })]));
    ok(f.fix === fix && !f.fix_ops && f.message.includes("not read by `at`"), `${JSON.stringify(written)}: ${says(f)}`);
  }
}

// --- a value string in a position -----------------------------------------------------------------------------------
{
  const px = one(box([label({ at: ["{40px}", 20] })]));
  ok(px.rule === "unit" && px.message.startsWith("`40px` is pixels in the `at` value: `at` is percent of the box, and the panel reads 40px as 40 percent"), says(px));
  same(px.token, { at: 1, end: 5 }, "at the number, in the string");
  for (const doc of [box([label({ at: { x: "{40px}", y: 3 } })]), box([label({ at: { radius: "{3 + 20px}", angle: 3 } })]), box([line({ points: [[0, 0], ["{40px}", 5]] })]), box([label({ at: ["{level * 2px}", 3] })])]) {
    same(found(doc, { state: { level: 3 } }).map((f) => f.rule), ["unit"], JSON.stringify(doc.root.children[0].at ?? doc.root.children[0].points));
  }
  same(found(box([label({ at: ["{5mm}", 20] })])).map((f) => f.rule), ["unit"], "mm is still refused, in its own words");
  same(found(box([{ type: "box", id: "b", width: "{level * 4px}", height: 10, at: [1, 2] }]), { state: { level: 3 } }), [], "px stays what a size is written in");
  const note = (src) => check(box([label({ at: [src, 20] })]), {}).filter((f) => f.rule === "expr").map((f) => `${f.message}. ${f.fix}`);
  same(note("{30 + 15}"), ["`{45}` is a constant: a value in braces costs memory a number does not. Write 45"], "a sum is the number it comes to");
  same(note("{2 * 3}"), ["`{6}` is a constant: a value in braces costs memory a number does not. Write 6"], "a product too");
  same(note("{45}"), ["`{45}` is a constant: a value in braces costs memory a number does not. Write 45"], "a plain number as before");
  same(note("{12.5 + 0.25}"), ["`{12.75}` is a constant: a value in braces costs memory a number does not. Write 12.75"], "with decimals");
  same(note("{1 / 3}"), [], "a third has no two-decimal form: no note");
  same(note("{200 * 2}"), [], "past the box: no note");
  same(note("{level}"), [], "a key varies: no note");
  same(note("{g.uptime % 100}"), [], "the clock varies: no note");
}

console.log(`test_position: ok, ${n} checks`);

// --- planted slips ------------------------------------------------------------------------------------------------------

const SLIPS = [
  ["lumilangwords.js", "if (place && place.axis !== \"angle\" && (unit === \"px\" || unit === \"%\")) return positionUnit", "if (false) return positionUnit", "pixels in a position are a bare number again"],
  ["lumilangwords.js", "fix: fits ? `Write ${amount} without the percent sign`", "fix: fits ? `Write ${amount + 1} without the percent sign`", "a percent sign is answered with the wrong number"],
  ["lumilangwords.js", "return { what: `${said} has a percent sign: ${where} is already percent of ${BOX_WORD[place.slot]}`, fix:", "return { replace: amount, safe: true, what: `${said} has a percent sign: ${where} is already percent of ${BOX_WORD[place.slot]}`, fix:", "a percent sign is rewritten unasked"],
  ["lumilangwords.js", "const write = roundTo((pixels / size) * 100, 2);", "const write = roundTo(pixels / size, 2);", "the percent is computed wrong"],
  ["lumilangwords.js", "if (polar?.with.some((word) => has(parent, word)))", "if (false)", "a polar distance is moved into border-radius"],
  ["lumilangwords.js", "entry.safe === true && !polar?.unsafe_with.some((word) => has(parent, word))", "entry.safe === true", "a radius beside `at` is moved unasked"],
  ["lumilangwords.js", "Object.keys(ancestor).some((key) => !PLAIN_BOX_KEYS.has(key))", "false", "a padded box's size is guessed"],
  ["lumilangwords.js", "if (size === undefined) return length === 1 ? box[axis] : null;", "if (size === undefined) return box[axis];", "a box with no size is taken to fill"],
  ["lumilangwords.js", "if (place && !place.axis) {\n    const words = positionWords(value, place);", "if (false) {\n    const words = positionWords(value, place);", "`r` and `theta` in `at` are called a missing `x`"],
  ["lumilangwords.js", "const say = entry.by_type?.[parent.type] ?? entry.use;", "const say = entry.use;", "angle on a line does not say rotate"],
  ["valuesyntax.js", "const px = inPosition(key, holder) ? firstPx(c.ast) : null;", "const px = null;", "px in a position value is accepted"],
  ["valuesyntax.js", "const constant = inPosition(key, holder) && c.collapsed ? constantOf(c) : null;", "const constant = null;", "a constant is noted as 0"],
  ["valuesyntax.js", "if (c.names.length || c.tick || c.units.length || readsOf(c.ast).rules.size) return null;", "if (false) return null;", "a value that varies is noted as a constant"],
];
if (process.argv.includes("--mutants")) await runSlips("test_position.mjs", SLIPS);
