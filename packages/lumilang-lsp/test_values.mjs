/* The language server inside the braces of a value string (FMT-29), in JSON and in LumiLang XML: the keys a string reads are named and checked, and the words in its braces
 * complete, hover, give signature help and carry semantic tokens, whether or not the string compiles yet. `node packages/lumilang-lsp/test_values.mjs [--mutants]` */
import assert from "node:assert/strict";
import { TextDocument } from "vscode-languageserver-textdocument";
import { jsonToXml } from "@lumilang/xml";
import { compileValue, VALUE_FUNCTIONS } from "@lumilang/check/fvalue";
import { complete, diagnose, hover, serve } from "./lsp.js";
import { exprSignature, jsonExprAt } from "./expr.js";
import { jsonTokens, xmlTokens } from "./semantic.js";
import { UNIT_DOCS, VALUE_FUNC_DOCS, valueSites } from "./value.js";
import { xmlComplete, xmlDiagnose, xmlExprAt } from "./xml.js";

let n = 0;
const ok = (cond, what) => { assert.ok(cond, what); n++; };
const same = (got, want, what) => { assert.deepEqual(got, want, what); n++; };
const URI = "file:///t.lumi.json";
const open = (doc) => { const text = JSON.stringify(doc, null, 1); return { text, doc: TextDocument.create(URI, "json", 1, text) }; };
const openXml = (text) => ({ text, doc: TextDocument.create("file:///t.lumi.xml", "xml", 1, text) });
/** The position `shift` characters into the first `needle` after `after`. */
const cursor = (o, needle, shift = 0, after = "") => {
  const i = o.text.indexOf(needle, after ? o.text.indexOf(after) : 0);
  assert.ok(i >= 0, `${needle} is in the document`);
  return o.doc.positionAt(i + shift);
};
const items = (r) => (Array.isArray(r) ? r : r?.items || []);
const labels = (r) => items(r).map((i) => i.label);
const spot = (o, r) => o.text.slice(o.doc.offsetAt(r.start), o.doc.offsetAt(r.end));
const state = { level: 4, temp: "21°", levels: [1, 2, 3] };
const THEME = { dir: "hearth", mode: "dark" };

// --- the keys a string reads -----------------------------------------------------------------------------------------------
const named = open({ lumilang: 1, id: "t", globals: { "g.time.hour": 12 }, root: { type: "col", children: [
  { type: "box", height: "{levl * levl}" },
  { type: "label", text: "{tmep}" },
  { type: "label", text: "Now {tmep} of {temp}", hidden: "{has(lvl)}" },
  { type: "row", children: [{ type: "repeat", count: 3, binding: { v: { $: "levels" } }, children: [{ type: "box", height: "{v * i + level}" }] }] },
  { type: "label", text: "{g.time.hour}", hidden: "{g.time.hour < 6}" },
  { type: "box", id: "p", while: [{ state: "{pressed}", "background-color": "accent" }, { state: "{pressed && lvl > 1}", "background-color": "warn" }] },
] } });
const bad = diagnose(named.doc, { state }).filter((d) => d.code === "binding");
same(bad.map((d) => spot(named, d.range)), ["levl", "levl", "tmep", "tmep", "lvl", "lvl"], "a key the state lacks is marked where the string reads it, each time");
ok(/^nothing named 'levl' is in the state or a repeat: it reads nothing\. Did you mean 'level'\?$/.test(bad[0].message), bad[0].message);
same(bad.every((d) => d.severity === 2), true, "as a warning");
same(bad[0].data.fixes.map((f) => [f.title, f.edits[0].newText]), [["Change to 'level'", "level"]], "with the nearest key as a fix");
same(JSON.parse(TextDocument.applyEdits(named.doc, [bad[2].data.fixes[0].edits[0]])).root.children[1].text, "{temp}", "which writes the string with the new key");
ok(!bad.some((d) => /^nothing named '(v|i|level|temp|g\.time\.hour|pressed)'/.test(d.message)), "a repeat's binding and index, a state key, a declared global and an interaction state are not marked");
same(diagnose(named.doc, {}).filter((d) => d.code === "binding"), [], "with no state known, nothing is judged");
const aged = open({ lumilang: 1, id: "t", root: { type: "col", children: [{ type: "image", src: "{temp}", alt: "Door", width: 20, height: 20, age: "cam_age", hidden: "{cam_age > 30}" },
  { type: "label", text: "{cam_age} s, {cam_agee} s" }] } });
same(diagnose(aged.doc, { state }).filter((d) => d.code === "binding").map((d) => spot(aged, d.range)), ["cam_agee"], "the key an image writes its picture's age to needs no state (PLG-95)");
const twice = open({ lumilang: 1, id: "t", root: { type: "label", text: "{temp}", hidden: "{has(temp) && lvl > 1}", class: "{lvl > 2 ? 'a' : 'b'}" } });
same(diagnose(twice.doc, { state }).filter((d) => d.code === "binding").map((d) => spot(twice, d.range)), ["lvl", "lvl"], "in a hidden and in a class pick");
const sized = open({ lumilang: 1, id: "t", root: { type: "shapes", width: 100, height: 100, binding: { r: "{floor(min(w, h) / 2)}", s: "{w / h}" },
  children: [{ type: "box", at: { x: "{w / 2}", y: 50 }, width: "{r + h}", height: "{s}" }] } });
same(diagnose(sized.doc, { state }).filter((d) => d.code === "binding").map((d) => spot(sized, d.range)), ["h"],
  "a shapes group's binding and a child's at read the group's size as w and h; a child's width does not");

// --- completion ------------------------------------------------------------------------------------------------------------
const typed = open({ lumilang: 1, id: "t", classes: { lit: { "background-color": "ok" }, dim: { "background-color": "warn" } }, root: { type: "col", children: [
  { type: "box", height: "{lev}", class: "{level > 1 ? 'li' : 'dim'}" },
  { type: "repeat", count: 3, binding: { w: { $: "levels" } }, children: [{ type: "box", height: "{w + }" }, { type: "box", width: 3, while: [{ state: "{w > 1}", "background-color": "accent" }] }] },
  { type: "label", text: "Temp {te} °C", id: "l" },
  { type: "box", height: "{2m}", width: "{25}", id: "u" },
  { type: "label", text: "empty {}" },
  { type: "line", width: 100, height: 100, points: [{ repeat: { count: 4, period: 1000, x: "{i*25}", y: "{50}" } }, ["{clamp(level, 2}", 0]] },
] } });
const inLev = complete(typed.doc, cursor(typed, "{lev}", 4), { state });
const level = items(inLev).find((i) => i.label === "level");
same(spot(typed, level.textEdit.range), "lev", "inside braces the state keys replace the typed word");
ok(labels(inLev).includes("clamp") && items(inLev).find((i) => i.label === "clamp").detail === "clamp(x, lo, hi)", "and the functions come with their signature");
ok(["fixed", "pad", "has"].every((f) => labels(inLev).includes(f)) && !labels(inLev).includes("transition"), "those of a value, not of the old expression language");
ok(!labels(inLev).some((l) => ["i", "total", "g.uptime", "progress", "vw", "w"].includes(l)), "no rule name or binding it cannot read");
const inRepeat = labels(complete(typed.doc, cursor(typed, "{w + }", 5), { state }));
ok(["w", "i", "total", "levels"].every((l) => inRepeat.includes(l)) && !inRepeat.includes("g.uptime"), `a repeat's binding, i and total (${inRepeat.join(" ")})`);
ok(labels(complete(typed.doc, cursor(typed, "{i*25}", 3), { state })).includes("progress"), "a points repeat block's progress");
ok(labels(complete(typed.doc, cursor(typed, "{w > 1}", 2), { state })).includes("w"), "a while entry's condition, in a repeat");
const inPoint = labels(complete(typed.doc, cursor(typed, "{clamp(level, 2}", 14), { state }));
ok(inPoint.includes("g.uptime") && !inPoint.includes("progress"), "a plain point's g.uptime, not progress");
ok(labels(complete(typed.doc, cursor(typed, "{te}", 3), { state })).includes("temp"), "in a text's braces");
same(labels(complete(typed.doc, cursor(typed, "Temp {te}", 2), { state })), [], "but not in its text");
ok(labels(complete(typed.doc, cursor(typed, "{}", 1, "empty"), { state })).includes("level"), "just after a lone {");
same(labels(complete(typed.doc, cursor(typed, "'li'", 3), { state })), ["lit", "dim"], "in the quotes of a class value, the style names");
same(labels(complete(typed.doc, cursor(typed, "{2m}", 3), { state })), ["mm"], "after a number, the units it can still become");
same(labels(complete(typed.doc, cursor(typed, "{25}", 3), { state })), ["mm", "%", "px", "deg"], "all of them after its last digit");
same(labels(complete(typed.doc, cursor(typed, "{25}", 2), { state })), [], "none inside its digits");
same(labels(complete(typed.doc, cursor(typed, '"{w + }"', 0), { state })), [], "none outside the braces");
const textQuote = open({ lumilang: 1, id: "t", root: { type: "label", text: "{x ? 'ab' : ''}" } });
same(labels(complete(textQuote.doc, cursor(textQuote, "'ab'", 3), { state })), [], "the quotes of a text name no style");
{
  const text = '{"lumilang":1,"id":"a","root":{"type":"col","children":[{ "hi"\n "type":"label","text":"x"}]}}', doc = TextDocument.create("file:///key.lumi.json", "lumilang", 1, text);
  const hidden = complete(doc, doc.positionAt(text.indexOf('"hi"') + 3), {}).find(({ label }) => label === "hidden");
  ok(hidden, "a key typed before the others, with no comma yet");
  ok(hidden?.filterText === '"hidden"', "filtered with the quote that stands in the text");
}

// --- signature help --------------------------------------------------------------------------------------------------------
const sig = exprSignature(jsonExprAt(typed.doc, cursor(typed, "{clamp(level, 2}", 14)));
ok(sig?.signatures[0].label === "clamp(x, lo, hi)" && sig.activeParameter === 1, "the call's parameters, the second active");
ok(exprSignature(jsonExprAt(typed.doc, cursor(typed, "{clamp(level, 2}", 8))).activeParameter === 0, "the first while its argument is typed");
same(exprSignature(jsonExprAt(typed.doc, cursor(typed, "{w + }", 5))), null, "none outside a call");
same(exprSignature(jsonExprAt(typed.doc, cursor(typed, "{clamp(level, 2}", 1)))?.signatures, undefined, "none before the call's `(`");
const fixedAt = open({ lumilang: 1, id: "t", root: { type: "label", text: "Temp {fixed(temp, }" } });
const fixedSig = exprSignature(jsonExprAt(fixedAt.doc, cursor(fixedAt, "{fixed(temp, ", 13)));
same(fixedSig?.signatures[0].label, "fixed(x, digits)", "for `fixed`, which only values have");

// --- hover -----------------------------------------------------------------------------------------------------------------
const seen = open({ lumilang: 1, id: "t", classes: { card: { "background-color": "surface-2" } }, root: { type: "col", children: [
  { type: "box", height: "{clamp(level * 2mm, 0, 40) + 3%}", class: "{level > 1 ? 'card' : ''}", id: "b" },
  { type: "label", text: "{temp}" },
  { type: "shapes", width: "8mm", height: "30mm", binding: { lvl: { expr: "level + 4*sin(g.uptime/3)", ease: "follow" } }, children: [
    { type: "repeat", count: 3, children: [{ type: "box", width: 2, height: 2, hidden: "{lvl > i}" }] }] },
  { type: "line", width: 100, height: 100, points: [{ repeat: { count: 4, period: 1000, x: "{i * 25 + progress * 5}", y: "{50}" } }, ["{progress * 9}", 0]] },
] } });
const on = (needle, shift, c = { state, board: { dpi: 254 }, theme: THEME }) => hover(seen.doc, cursor(seen, needle, shift), c)?.contents.value || "";
ok(on("{clamp(level", 9).includes("**level** = `4`"), "a key: its value in the state");
ok(on("{clamp(level", 3).includes("`clamp(x, lo, hi)`: `x` held between `lo` and `hi`"), "a function: its signature and words");
ok(on("2mm", 1).includes("**2 mm** = 20 px on this board (254 dpi)"), "a millimetre length: its pixels on the board");
ok(on("+ 3%", 3).includes("**3%**: percent of the box"), "a unit with no pixels of its own: what it says");
ok(on("'card'", 2).includes("**class `card`**") && on("'card'", 2).includes("`background-color`: surface-2"), "a quoted class: the style");
ok(on("{temp}", 2).includes("**temp** = `\"21°\"`"), "a text key");
ok(on("{lvl > i}", 2).includes("computed once per update by its `shapes` group from `level + 4*sin(g.uptime/3)`, eased"), "a group value: where it comes from");
ok(on("{i * 25", 1).includes("the index"), "a rule name: what binds it");
ok(on("progress * 5", 3).includes("(g.uptime % period) / period"), "`progress`: the repeat block's period");
ok(on("{clamp(level", 9, {}).includes("no state is known"), "a key with no state known");
same(on("{clamp(level", 0), "", "nothing on the brace");
same(on("+ 3%", 0), "", "nor on a space");

// --- semantic tokens -------------------------------------------------------------------------------------------------------
const words = (text, tokens) => tokens.map((t) => `${text.slice(t.at, t.end)}:${[t.type, ...t.mods].join(".")}`).join(" ");
const semJson = { lumilang: 1, id: "s", classes: { card: { "background-color": "surface-2" } }, root: { type: "col", children: [
  { type: "box", id: "b1", class: "{level > 1 ? 'card' : ''}", height: "{clamp(level * 2mm, 0, 40) + !tick}" },
  { type: "box", id: "b2", class: "{level > 1 ? 'card' : nope(1)}", height: "{nope(level)}" },
  { type: "label", text: "T {fixed(temp, 1)} - {i}", id: "l" }] } };
const sem = open(semJson);
const got = words(sem.text, jsonTokens(sem.text, { state }));
const tail = got.slice(got.indexOf('"class":property'));
ok(tail.startsWith('"class":property ":binding {:binding level:variable >:operator 1:number ?:operator \':string card:class \':string ::operator \'\':string }:binding ":binding '),
  `a class value: the key, the picks, the style name as a class (${tail.slice(0, 260)})`);
ok(tail.includes('"height":property.layout ":binding {:binding nope:function.unknown (:punctuation level:variable ):punctuation }:binding ":binding') && tail.includes("'card':string"),
  `a function that is none; a class value that does not compile has no style names (${tail})`);
ok(tail.includes('"height":property.layout ":binding {:binding clamp:function.defaultLibrary (:punctuation level:variable *:operator 2mm:number ,:punctuation 0:number ,:punctuation 40:number ):punctuation +:operator !:operator tick:variable.unknown }:binding ":binding'),
  `a number with its unit, a function, an unknown key (${tail})`);
ok(tail.includes('"text":property ":string T :string {:binding fixed:function.defaultLibrary (:punctuation temp:variable ,:punctuation 1:number ):punctuation }:binding  - :string {:binding i:variable.unknown }:binding ":binding'),
  `a text: the words outside braces are strings and the quotes follow them (${tail})`);
const semXml = openXml(jsonToXml(semJson));
const xgot = words(semXml.text, xmlTokens(semXml.doc, { state }));
ok(xgot.includes('height:property.layout ":binding {:binding clamp:function.defaultLibrary (:punctuation level:variable *:operator 2mm:number ,:punctuation 0:number ,:punctuation 40:number ):punctuation +:operator !:operator tick:variable.unknown }:binding ":binding')
  && xgot.includes("T :string {:binding fixed:function.defaultLibrary (:punctuation temp:variable ,:punctuation 1:number ):punctuation }:binding  - :string {:binding i:variable.unknown }:binding"), `the same words in XML (${xgot})`);
const sizedWords = words(sized.text, jsonTokens(sized.text, { state }));
ok(sizedWords.includes("(:punctuation w:variable.defaultLibrary ,:punctuation h:variable.defaultLibrary ):punctuation") && sizedWords.includes("w:variable.defaultLibrary /:operator h:variable.defaultLibrary")
  && sizedWords.includes("r:parameter +:operator h:variable.unknown"), `a group's size reads as a rule name in its binding and a child's at, not in a width (${sizedWords})`);

// --- the same in LumiLang XML -------------------------------------------------------------------------------------------------
const xmlText = jsonToXml(JSON.parse(typed.text));
const xml = openXml(xmlText.replace("{lev}", "{lev").replace("{w + }", "{w + "));
const xs = (needle, shift, doc = xml) => ({ doc, position: doc.doc.positionAt(doc.text.indexOf(needle) + shift) });
const xl = xs("{lev", 4);
const xItems = items(xmlComplete(xl.doc.doc, xl.position, { state }));
same(spot(xl.doc, xItems.find((i) => i.label === "level").textEdit.range), "lev", "XML, in a brace not yet closed: the state keys replace the typed word");
ok(!labels(xItems).includes("g.uptime"), "and no rule name");
ok(labels(xmlComplete(xml.doc, xs("{w + ", 5).position, { state })).includes("w"), "a repeat's binding in an unclosed value");
const inList = openXml(xmlText.replace("{w > 1}", "{w > "));   // an unclosed brace inside an attribute that holds a list: the document does not convert as it stands
ok(labels(xmlComplete(inList.doc, xs("{w > ", 5, inList).position, { state })).includes("w"), "an unclosed brace in a list or an object attribute");
const closed = openXml(xmlText);
ok(labels(xmlComplete(closed.doc, xs("{i*25", 3, closed).position, { state })).includes("progress"), "a points repeat block's progress");
same(labels(xmlComplete(closed.doc, xs("'li'", 3, closed).position, { state })), ["lit", "dim"], "the style names in a class value's quotes");
ok(labels(xmlComplete(closed.doc, xs("{te}", 3, closed).position, { state })).includes("temp"), "a text's braces");
const xsig = exprSignature(xmlExprAt(closed.doc, xs("{clamp(level, 2", 14, closed).position));
ok(xsig?.signatures[0].label === "clamp(x, lo, hi)" && xsig.activeParameter === 1, "signature help");
same(xmlExprAt(closed.doc, xs("{w + }", 0, closed).position), null, "none outside the braces");
same(xmlExprAt(closed.doc, xs('id="u"', 5, closed).position), null, "or in a plain attribute");
const xnamed = openXml(jsonToXml(JSON.parse(named.text)));
same(xmlDiagnose(xnamed.doc, { state }, diagnose).filter((d) => d.code === "binding").map((d) => spot(xnamed, d.range)).sort(), ["levl", "levl", "lvl", "lvl", "tmep", "tmep"], "the keys a string reads are marked in XML, at their place in the attribute");

// --- the server's wiring ---------------------------------------------------------------------------------------------------
{
  const handlers = {};
  const connection = new Proxy({}, { get: (_, k) => (k === "languages" ? { semanticTokens: { on: (f) => { handlers.tokens = f; } } } : (f) => { handlers[k] = f; }) });
  serve(connection);
  const caps = handlers.onInitialize().capabilities;
  ok(caps.completionProvider.triggerCharacters.includes("{"), "the server asks to be consulted when a { is typed");
  const textDocument = (doc) => ({ uri: doc.uri, languageId: doc.languageId, version: 1, text: doc.getText() });
  handlers.onDidOpenTextDocument({ textDocument: textDocument(typed.doc) });
  const asked = (trigger, position, doc = typed.doc) => handlers.onCompletion({ textDocument: { uri: doc.uri }, position, context: { triggerKind: 2, triggerCharacter: trigger } });
  const afterBrace = asked("{", cursor(typed, "{}", 1, "empty"));
  ok(labels(afterBrace).length > 0, "a { typed inside a value string completes");
  same(asked("{", cursor(typed, '"lumilang"', 0)), null, "and a { that opens an object does not");
  const help = handlers.onSignatureHelp({ textDocument: { uri: typed.doc.uri }, position: cursor(typed, "{clamp(level, 2}", 14) });
  ok(help?.signatures[0].label === "clamp(x, lo, hi)", "signature help is served for JSON");
  handlers.onDidOpenTextDocument({ textDocument: textDocument(closed.doc) });
  const xhelp = handlers.onSignatureHelp({ textDocument: { uri: closed.doc.uri }, position: xs("{clamp(level, 2", 14, closed).position });
  ok(xhelp?.signatures[0].label === "clamp(x, lo, hi)", "and for XML");
}

// --- the word tables, held to the compiler ----------------------------------------------------------------------------------
same(Object.keys(VALUE_FUNC_DOCS).sort(), Object.keys(VALUE_FUNCTIONS).sort(), "every function a value may call is told, and no other");
for (const unit of Object.keys(UNIT_DOCS)) ok(compileValue(`{1${unit}}`).kind !== "refused" || compileValue(`{1${unit}}`).error.code !== "value-unit", `${unit} is a unit the compiler reads`);
same(compileValue("{1km}").error.code, "value-unit", "and a word that is no unit is refused");
same(Object.keys(UNIT_DOCS), ["mm", "%", "px", "deg"], "the units a number may carry");
same(valueSites({ root: { type: "box", height: "{x + 1}" } }).get('["root","height"]')?.kind, "bound", "a value string has the position its wire form has");

console.log(`test_values: ok, ${n} checks`);

// --- planted slips ---------------------------------------------------------------------------------------------------------

const SLIPS = [
  ["refs.js", "if (/^[./]/.test(name) || known(c, name, bindings, sized)) continue;", "if (/^[./]/.test(name)) continue;", "a known key is marked"],
  ["refs.js", "for (const at of readsAt(str.value, name)) out.push(", "for (const at of readsAt(str.value, name).slice(0, 1)) out.push(", "only the first read of a key is marked"],
  ["refs.js", "...(c.state ? valueRefs(c) : []),", "...[],", "no key a value string reads is checked"],
  ["refs.js", "const entry = key === \"state\" ? segs.slice(0, -1) : segs;", "const entry = segs;", "a while entry's condition is read as its own string"],
  ["refs.js", " || c.ages.has(name)", "", "a picture's age is a key nothing writes"],
  ["refs.js", "(sized && GROUP_SIZE.has(name)) || ", "", "a shapes group's binding may not read the group's size"],
  ["value.js", "(scope?.inShapes === true && property[0] === \"at\")", "false", "a shape's at may not read its group's size"],
  ["semantic.js", "if (GROUP_SIZE.has(name) && site?.node && readsGroupSize(", "if (false && readsGroupSize(", "a group's size is an unknown word in its binding"],
  ["expr.js", "docs: open ? VALUE_FUNC_DOCS : EXPR_FUNC_DOCS,", "docs: EXPR_FUNC_DOCS,", "a value calls the functions of the old expression language"],
  ["expr.js", "return /[\\w.%]/.test(next) ? [] : Object.keys(UNIT_DOCS)", "return true ? [] : Object.keys(UNIT_DOCS)", "no unit is offered after a number"],
  ["expr.js", "return !isStyleRef(at.path) ? [] :", "return true ? [] :", "no style name is offered in a class's quotes"],
  ["expr.js", "const open = !kept && isValue(value) ? braceAt(value, k) : null;", "const open = null;", "the braces of a value string are no expression"],
  ["value.js", "(b.close === null || k <= b.close)", "(b.close === null || k < b.close)", "the cursor just before a closing brace is outside it"],
  ["value.js", "if (k === \"state\" && isValue(v) && segs[segs.length - 2] === \"while\")", "if (false)", "a while entry's condition has a position of its own"],
  ["hover.js", "[(h) => h.key !== \"expr\" && isValue(h.value), valueStringDoc],", "[() => false, valueStringDoc],", "a word in braces has no hover"],
  ["hover.js", "return dpi ? `**${amount} mm**", "return false ? `**${amount} mm**", "a millimetre length has no pixels"],
  ["semantic.js", "if (v.type === \"string\" && isValue(v.value)) valueTokens(", "if (false) valueTokens(", "a value string is one plain string"],
  ["semantic.js", "tok(at(lit.at), at(lit.end), [\"class\"])", "tok(at(lit.at), at(lit.end), [\"string\"])", "a class value's style name is a plain string"],
  ["xml.js", "for (const patch of [\"\", \"}\", \"'}\"]) {", "for (const patch of [\"\"]) {", "a brace not yet closed in XML is no expression"],
  ["lsp.js", "triggerCharacters: ['\"', \"<\", \".\", \"{\"]", "triggerCharacters: ['\"', \"<\", \".\"]", "a { does not ask for completion"],
  ["lsp.js", "const at = isXml(doc) ? xmlExprAt(doc, p.position) : jsonExprAt(doc, p.position);", "const at = isXml(doc) ? null : jsonExprAt(doc, p.position);", "XML has no signature help"],
];
if (process.argv.includes("--mutants")) {
  const { runSlips } = await import("../lumilangcheck/plantedslips.mjs");
  await runSlips("test_values.mjs", SLIPS, new URL(".", import.meta.url).pathname.replace(/\/$/, ""));
}
