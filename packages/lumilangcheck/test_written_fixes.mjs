/* The forms writers keep producing (writtenfixes.js): each is a safe fix that keeps what the panel draws, or a refusal
 * that names its property and what to write. `node test_written_fixes.mjs` */
import assert from "node:assert/strict";
import { check, line } from "./lumilangcheck.js";
import { fixDocument } from "./lumilangfix.js";
import { shapeFaults } from "./messagerules.mjs";

const state = { v: 1, mode: 0 };
const doc = (...children) => ({ lumilang: 1, id: "t", root: { type: "col", width: "fill", height: "fill", children } });
const group = (...children) => ({ type: "shapes", width: 100, height: 100, children });
const fixed = (document) => fixDocument(document, { state });
const errors = (findings) => findings.filter((finding) => finding.severity === "error");
const shown = (findings) => JSON.stringify(findings.map(line));
const kids = (result) => result.doc.root.children[0].children;
let cases = 0;
const holds = (name, test) => { test(); cases++; };

holds("an empty binding is removed", () => {
  const result = fixed(doc({ ...group({ type: "box", at: [1, 1], width: 2, height: 2 }), binding: {} }));
  assert.ok(!("binding" in result.doc.root.children[0]) && !errors(result.rest).length, shown(result.rest));
  assert.match(result.changes[0].message, /^`binding` is empty/);
});

holds("a label with no text gets an empty one, and keeps its place and id", () => {
  const result = fixed(doc(group({ type: "label", at: [5, 5] }, { type: "label", at: [5, 5], text: "x" }, { type: "box", at: [1, 1], width: 2, height: 2 })));
  assert.deepEqual(kids(result).map((child) => child.text ?? child.type), ["", "x", "box"], shown(result.rest));
  const named = fixed(doc(group({ type: "label", id: "status", at: [5, 5], font: "body" })));
  assert.deepEqual(kids(named), [{ type: "label", id: "status", at: [5, 5], font: "body", text: "" }], shown(named.rest));
});

holds("anchor on a label outside a group is removed", () => {
  const result = fixed(doc({ type: "box", width: 100, height: 50, children: [{ type: "label", text: "Hi", anchor: [50, 50] }] }));
  assert.deepEqual(kids(result), [{ type: "label", text: "Hi" }], shown(result.rest));
});

holds("hidden on a repeat moves onto its children, or-ed with their own", () => {
  const repeat = { type: "repeat", count: 3, hidden: "{v==0}", children: [{ type: "box", at: ["{i*3}", 5], width: 2, height: 2, hidden: "{i>1}" }, { type: "box", at: [1, 1], width: 2, height: 2 }] };
  const result = fixed(doc(group(repeat)));
  assert.deepEqual(kids(result)[0].children.map((child) => child.hidden), ["{(v==0)||(i>1)}", "{v==0}"], shown(result.rest));
  assert.ok(!("hidden" in kids(result)[0]) && !errors(result.rest).length);
});

holds("hidden on a repeat that reads the index is refused, not moved: there it would read each copy's", () => {
  const repeat = { type: "repeat", count: 3, hidden: "{i>v}", children: [{ type: "box", at: ["{i*3}", 5], width: 2, height: 2 }] };
  const result = fixed(doc(group(repeat)));
  assert.ok(errors(result.rest).some((finding) => /`hidden` is not a property of a repeat/.test(finding.message)), shown(result.rest));
});

holds("a fractional pixel size is rounded, and the message names the property", () => {
  const result = fixed(doc(group({ type: "box", at: [3, 50], width: 13.6, height: "91%" })));
  assert.equal(kids(result)[0].width, 14);
  assert.match(result.changes[0].message, /^`width` is 13\.6, and pixels are whole numbers/);
});

holds("% after the braces goes inside the calculation", () => {
  const result = fixed(doc(group({ type: "path", at: [5, 5], width: "6%", height: "{(v==1?28:21)+3}%", d: "M0 0L100 0L50 100Z" })));
  assert.equal(kids(result)[0].height, "{((v==1?28:21)+3)*1%}", shown(result.rest));
});

holds("a calculation that picks percent texts gives the number, the unit inside", () => {
  const result = fixed(doc(group({ type: "path", at: [5, 5], width: "6%", height: "{v==1?'13%':'9%'}", d: "M0 0L100 0L50 100Z" })));
  assert.equal(kids(result)[0].height, "{(v==1?13:9)*1%}", shown(result.rest));
});

holds("a calculation that cannot go there names its property", () => {
  const found = errors(check(doc(group({ type: "path", at: [5, 5], width: "6%", height: "{v==1?'a':'9%'}", d: "M0 0L100 0L50 100Z" })), { state }));
  assert.ok(found.some((finding) => /^`height` cannot be calculated here/.test(finding.message)), shown(found));
});

holds("a form none matches names its property, and a list says to write one value", () => {
  const found = errors(check(doc({ ...group({ type: "box", at: [5, 5], width: 2, height: 2 }), binding: { p: ["{v}", "{mode}"] } }), { state }));
  const finding = found.find((each) => /^`binding\.p` matches none of the forms it takes/.test(each.message));
  assert.ok(finding && /^Write one value, not a list/.test(finding.fix), shown(found));
});

holds("a stand-in kind's keys wait for its type: `text` inside a button becomes a label with its own font", () => {
  const button = { type: "button", id: "b", "background-color": "#223344", on: { tap: { set: { v: 2 } } }, children: [{ type: "text", text: "Go", font: "title" }] };
  const result = fixed(doc(button));
  assert.deepEqual(result.doc.root.children[0].children, [{ type: "label", text: "Go", font: "title" }], shown(result.rest));
});

holds("an empty `on` asks for no id", () => {
  assert.ok(!errors(check(doc({ type: "box", width: 10, height: 10, on: {} }), { state })).length);
});

holds("a value of 255 bytes stands; 256 bytes and 13 texts are refused, naming the property and the split", () => {
  const sized = (length) => doc({ type: "label", text: `{v==1?'${"a".repeat(length - 13)}':'b'}` });
  assert.equal(`{v==1?'${"a".repeat(255 - 13)}':'b'}`.length, 255);
  assert.ok(!errors(check(sized(255), { state })).some((finding) => finding.rule === "value-length"));
  const long = errors(check(sized(256), { state })).find((finding) => finding.rule === "value-length");
  assert.ok(long && /^`text` is 256 bytes long, past the panel's 255/.test(long.message) && /^Split it/.test(long.fix), JSON.stringify(long));
  const texts = `{${Array.from({ length: 13 }, (_, index) => `mode==${index}?'t${index}'`).join(":")}:'x'}`;
  const many = errors(check(doc({ type: "label", text: texts }), { state })).find((finding) => finding.rule === "value-texts");
  assert.ok(many && /^`text` names \d+ texts/.test(many.message), JSON.stringify(many));
});

holds("what is not one of these forms keeps its refusal and gets no safe fix", () => {
  const unfixed = (document) => errors(fixed(document).rest).length > 0;
  const repeat = (extra) => doc(group({ type: "repeat", count: 3, ...extra, children: [{ type: "box", at: ["{i*3}", 5], width: 2, height: 2 }] }));
  assert.ok(unfixed(repeat({ binding: { on: { $: "lamps" } }, hidden: "{on}" })), "a binding's name reads each copy's element");
  assert.ok(unfixed(repeat({ as: "n(", hidden: "{v==0}" })), "a malformed name neither throws nor moves");
  for (const height of ["{v==1?'13%':v}", "{mode=='50%'?20:30}"]) assert.equal(kids(fixed(doc(group({ type: "path", at: [5, 5], width: "6%", height, d: "M0 0L100 0L50 100Z" }))))[0].height, height, "a pick with a number or a compared text keeps its units");
  assert.ok(unfixed(doc(group({ type: "box", at: [5, 5], width: 0.4, height: 2 }))), "a fraction under half a pixel is not rounded to nothing");
  const shaped = fixed(doc(group({ type: "text", text: "5", at: [10, 0], anchor: [50, 0] })));
  assert.deepEqual(kids(shaped)[0].anchor, [50, 0], "a stand-in keeps its keys until its type is fixed");
});

holds("every message here keeps the message rules", () => {
  const documents = [doc({ ...group({ type: "box", at: [5, 5], width: 2, height: 2 }), binding: { p: ["{v}"] } }), doc(group({ type: "box", at: [3, 50], width: 13.6, height: 9 })),
    doc(group({ type: "label", at: [5, 5] })), doc({ type: "box", width: 100, height: 50, children: [{ type: "label", text: "Hi", anchor: [50, 50] }] })];
  for (const finding of documents.flatMap((document) => check(document, { state }))) assert.deepEqual(shapeFaults(finding), [], line(finding));
});

console.log(`test_written_fixes: ${cases} ok`);
