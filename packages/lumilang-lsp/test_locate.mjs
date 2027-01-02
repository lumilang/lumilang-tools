/* Where the language server puts a refusal of a value string and a class written as one (FMT-29): the refusal in lumilangcheck's own words on the token it stopped at, with a
 * did-you-mean for a function; the class names a class value string picks are styles, each marked where it stands inside the string. `node packages/lumilang-lsp/test_locate.mjs` */
import assert from "node:assert/strict";
import jsonSchemaLibrary from "json-schema-library";
import { TextDocument } from "vscode-languageserver-textdocument";
import { diagnose, fixesOf } from "./lsp.js";
import { diagnostic } from "./locate.js";
import { withWork } from "@lumilang/check/work";

let n = 0;
const ok = (cond, what) => { assert.ok(cond, what); n++; };
const same = (got, want, what) => { assert.deepEqual(got, want, what); n++; };
const open = (doc) => { const text = JSON.stringify(doc, null, 2); return { text, doc: TextDocument.create("file:///t.lumi.json", "json", 1, text) }; };
const at = (d) => `${d.range.start.line}:${d.range.start.character}-${d.range.end.line}:${d.range.end.character}`;
/** The range of `needle` (after `after`) in `text`, as an editor spells it. */
const spot = (opened, needle, after = "") => {
  const from = after ? opened.text.indexOf(after) : 0, i = opened.text.indexOf(needle, from);
  assert.ok(i >= 0, `${needle} is in the document`);
  const a = opened.doc.positionAt(i), b = opened.doc.positionAt(i + needle.length);
  return `${a.line}:${a.character}-${b.line}:${b.character}`;
};

// --- a value string the panel would show as written -----------------------------------------------------------------------
const broken = open({ lumilang: 1, id: "t", root: { type: "col", children: [
  { type: "box", height: "{level * }" }, { type: "box", height: "{level & 1}" }, { type: "box", height: "{cso(level)}" }, { type: "box", height: "{5cm}" } ] } });
const found = diagnose(broken.doc, {});
const by = (code) => found.find((d) => d.code === code);
ok(found.length === 4 && found.every((d) => d.range && !/undefined/.test(d.message)), `four refusals, each placed, none saying 'undefined': ${found.map((d) => d.message).join(" | ")}`);
ok(/^the expression ends too early: .* Finish it after the last operator\.$/.test(by("value-end").message), by("value-end").message);
same(at(by("value-end")), spot(broken, "}", "level * "), "a value that ends early is marked on the brace that ends it");
ok(/^`&` is not an operator: .*&& for and/.test(by("value-logic").message), by("value-logic").message);
same(at(by("value-logic")), spot(broken, "&"), "an operator from another language is marked on it, and says what writes it");
ok(/^`cso` is not a function: .* Did you mean 'cos'\?$/.test(by("value-function").message), by("value-function").message);
same(at(by("value-function")), spot(broken, "cso"), "an unknown function is marked on its name");
same(by("value-function").data.fixes.map((f) => f.title), ["Change to 'cos'"], "with the fix of the nearest function");
const edit = by("value-function").data.fixes[0].edits[0];
same(JSON.parse(TextDocument.applyEdits(broken.doc, [edit])).root.children[2].height, "{cos(level)}", "which writes the corrected string");
ok(/^`cm` is not a unit: /.test(by("value-unit").message), by("value-unit").message);
// the ones with no scanner detail: a refusal of a unit in a position, a lone brace
const units = diagnose(open({ lumilang: 1, id: "t", root: { type: "box", children: [{ type: "label", id: "a", text: "x", at: ["{40px}", 20] }] } }).doc, {});
ok(units.length === 1 && units[0].code === "unit" && /^`40px` is pixels in the `at` value: /.test(units[0].message) && units[0].range, `a pixel position: ${units.map((d) => d.message)}`);

// --- a class written as a value string ------------------------------------------------------------------------------------
const styled = (classes, extra = {}) => open({ lumilang: 1, id: "t", classes, root: { type: "col", children: [{ type: "box", width: 10, height: 10, ...extra }] } });
const names = (opened, state) => diagnose(opened.doc, state ? { state } : {}).filter((d) => d.code === "style-unknown" || d.code === "style-unused");
{
  const used = styled({ lit: { color: "ok" }, dim: { "background-opacity": 25 }, spare: { color: "muted" } }, { class: ["lit", "{v > 1 ? '' : 'dim'}"] });
  same(names(used).map((d) => d.message), ["style 'spare' is never used: it is sent for nothing. Remove it."], "a class a value string picks is used, and the string is no style name");
  same(names(styled({ a: {}, b: {} }, { class: "{v > 1 ? 'a' : 'b'}" })), [], "both branches of a whole-string pick");
  same(names(styled({ a: {} }, { class: "{v > 1 ? 'a' : ''}" })), [], "an empty branch names nothing");
  same(names(styled({ a: {} }, { class: "{v}" })).map((d) => d.code), ["style-unused"], "a key names no class a check can name");
  const typo = styled({ dim: {}, lit: {} }, { class: "{v > 1 ? 'lit' : 'dimm'}" });
  const [unknown] = names(typo);
  same(names(typo).map((d) => d.code), ["style-unknown", "style-unused"], "an unknown class in the string is marked, and `dim` is not the one it names");
  ok(/^there is no style 'dimm': it styles nothing\. Did you mean 'dim'\?$/.test(unknown.message), unknown.message);
  same(at(unknown), spot(typo, "dimm"), "on the quoted text inside the string, not the whole string");
  same(unknown.data.fixes.map((f) => f.title), ["Change to 'dim'", "Create style 'dimm'"], "with the fixes a name has");
  same(JSON.parse(TextDocument.applyEdits(typo.doc, [unknown.data.fixes[0].edits[0]])).root.children[0].class, "{v > 1 ? 'lit' : 'dim'}", "the first changes the text only");
  const body = open({ lumilang: 1, id: "t", classes: { spare: {} }, components: { m: { root: { type: "box", width: 10, height: 10, class: ["lit", "{v > 1 ? '' : 'dim'}"] }, classes: { lit: {}, dim: {} } } }, root: { type: "col", children: [{ type: "m", id: "x" }] } });
  same(names(body).map((d) => d.message), ["style 'spare' is never used: it is sent for nothing. Remove it."], "in a component body, its own styles count");
}


// --- a fix the checker states becomes a quick fix -----------------------------------------------------------------------
const apply = (text, edits) => { const d = TextDocument.create("file:///x", "json", 1, text); return TextDocument.applyEdits(d, edits); };
const careless = open({ lumilang: 1, id: "t", root: { type: "col", children: [{ type: "div", width: 10, height: 10 }, { type: "label", text: "a", color: "white" }] } });
const quick = diagnose(careless.doc, {});
const typeFix = fixesOf(careless.doc, quick.find((d) => /"div" is not a node type/.test(d.message)))[0];
ok(typeFix, "the checker's operations are a quick fix");
same(JSON.parse(apply(careless.text, typeFix.edits)).root.children[0].type, "box", "which writes what the fix says");
ok(apply(careless.text, typeFix.edits).split("\n").length === careless.text.split("\n").length, "and leaves the rest of the text as it was");
const colourFixes = fixesOf(careless.doc, quick.find((d) => /'white' is not a colour/.test(d.message)));
same(colourFixes.map((f) => f.title), ['Change to "fg"'], "each word a fix names is a quick fix, the one for text on the page");
same(JSON.parse(apply(careless.text, colourFixes[0].edits)).root.children[1].color, "fg", "on the word the diagnostic covers");
{
  const twice = open({ lumilang: 1, id: "t", root: { type: "col", children: [{ type: "label", id: "val", text: "a" }, { type: "label", id: "val", text: "b" }] } });
  const idFix = fixesOf(twice.doc, diagnose(twice.doc, {}).find((d) => /already used|also used/.test(d.message)))[0];
  same(idFix?.edits.map((e) => twice.doc.getText(e.range)), ['"val"'], "a changed word is replaced whole, quotes and all");
  same(JSON.parse(apply(twice.text, idFix.edits)).root.children[1].id, "val_2", "with the new id");
  const unnamed = open({ lumilang: 1, id: "t", root: { type: "col", children: [{ type: "box", width: 10, height: 10, on: { tap: "go" } }] } });
  const added = fixesOf(unnamed.doc, diagnose(unnamed.doc, {}).find((d) => /no `id`/.test(d.message)))[0];
  ok(added && JSON.parse(apply(unnamed.text, added.edits)).root.children[0].id, "an operation that adds a key is a quick fix too");
}
{
  const { parseTree } = await import("jsonc-parser");
  const typed = open({ lumilang: 1, id: "t", root: { type: "col", children: [{ type: "h1", text: "a" }, { type: "a", text: "b" }] } });
  for (const d of diagnose(typed.doc, {}).filter((d) => /is not a node type/.test(d.message))) ok(fixesOf(typed.doc, d).every((f) => !/font|style|on"/.test(f.title)), `a node type is offered no key as its type: ${fixesOf(typed.doc, d).map((f) => f.title)}`);
  same(colourFixes.map((f) => f.safe), [false], "a colour word is offered, never applied by --fix: it changes what the author meant");
  const { parseTree: parsed } = await import("jsonc-parser");
  const role = diagnostic(typed.doc, parsed(typed.text), JSON.parse(typed.text), { severity: "error", rule: "x", path: "root/0", property: ["type"], message: '"h1" is not a node type', fix: 'Use a "label" with `font` "title"' });
  same(role.data, undefined, "words a fix quotes beside the replacement are not offered as one");
  const stray = diagnostic(careless.doc, parseTree(careless.text), JSON.parse(careless.text), { severity: "error", rule: "x", path: "root", message: "`radius` is wrong", fix: "Did you mean `border-radius`?" });
  same(stray.data, undefined, "a word fix is offered only on the word the message names");
}
{
  /* the same operation, on LumiLang XML: one token edited in place */
  const { xmlDiagnose } = await import("./xml.js");
  const xml = '<lumilang version="1" id="t">\n  <col>\n    <label id="val">a</label>\n    <label id="val">b</label>\n  </col>\n</lumilang>\n';
  const doc = TextDocument.create("file:///t.lumi.xml", "xml", 1, xml);
  const twiceXml = xmlDiagnose(doc, {}, diagnose).find((d) => /already used|also used/.test(d.message));
  const [renamed] = fixesOf(doc, twiceXml);
  same(renamed?.edits.map((e) => doc.getText(e.range)), ["val"], "an XML attribute value is replaced whole");
  ok(TextDocument.applyEdits(doc, renamed.edits).includes('<label id="val_2">b</label>'), "with the new id");
}
// --- a class a quoted template builds (`'k{n}'`): the engine names it at render, so every style the template can print is used
{
  const ramp = styled({ k: {}, k0: {}, k1: {}, k12: {}, kx: {}, spare: {} }, { class: "{s < 6 ? 'k' : 'k{min(floor((s-6)*2),12)}'}" });
  same(names(ramp).map((d) => d.message), ["style 'spare' is never used: it is sent for nothing. Remove it."], "a template counts every style its prefix can name; a style beside it is still unused");
  same(names(styled({ s1: {}, s20: {}, t1: {} }, { class: "{'s{clamp(round(n*40),1,20)}'}" })).map((d) => d.message), ["style 't1' is never used: it is sent for nothing. Remove it."], "a whole-string template, and a style another prefix names");
  same(names(styled({ top3: {}, top3_on: {}, top_on: {} }, { class: ["{'top{m}_on'}"] })).map((d) => d.message), ["style 'top3' is never used: it is sent for nothing. Remove it."], "the text after the brace must end the name too");
  same(names(styled({ h0: {}, h12: {}, k1: {} }, { class: "h{round(clamp(n,0,12))}" })).map((d) => d.message), ["style 'k1' is never used: it is sent for nothing. Remove it."], "a bare template, the whole class string");
  same(names(styled({ off: {}, b3: {}, on: {} }, { class: "{online?'b':'off'}{online?round(sun):''}" })).map((d) => d.message), ["style 'on' is never used: it is sent for nothing. Remove it."], "a brace that picks quoted texts names only those, then any text after them");
  const body = open({ lumilang: 1, id: "t", components: { m: { root: { type: "box", width: 10, height: 10, class: "{'h{v}'}" }, classes: { h0: {}, h9: {} } } }, root: { type: "col", children: [{ type: "m", id: "x" }] } });
  same(names(body), [], "in a component body, its own styles a template names count");
}

// --- planted slips ------------------------------------------------------------------------------------------------------

// --- XML: a fence, an end tag and a slider's bind -----------------------------------------------------------------------------
{
  const { xmlDiagnose, xmlComplete } = await import("./xml.js");
  const xml = (text) => TextDocument.create("file:///t.lumi.xml", "xml", 1, text);
  const applyXml = (d, edits) => TextDocument.applyEdits(d, edits);
  const body = '<lumilang version="1" id="t">\n  <column width="fill">\n    <label text="a"/>\n  </column>\n</lumilang>\n';
  const fencedDoc = xml("```xml\n" + body + "```\n");
  const found = xmlDiagnose(fencedDoc, {}, diagnose);
  ok(/Markdown fence/.test(found[0].message) && found.some((d) => /"column" is not a node type/.test(d.message)), "a fence is named and the document inside it is still checked");
  same(applyXml(fencedDoc, fixesOf(fencedDoc, found[0])[0].edits), body, "its safe fix deletes the fence lines");
  ok(fixesOf(fencedDoc, found[0])[0].safe, "and --fix applies it");
  const plain = xml(body);
  const renamed = applyXml(plain, fixesOf(plain, xmlDiagnose(plain, {}, diagnose).find((d) => /not a node type/.test(d.message)))[0].edits);
  ok(renamed.includes("<col ") && renamed.includes("</col>"), "a type fix renames the end tag with the start tag");
  const slider = xml('<lumilang version="1" id="t"><col><slider id="s" width="fill" height="7mm" value="{$=level min=0 max=100}"/></col></lumilang>');
  const hint = xmlDiagnose(slider, { state: { level: 4 } }, diagnose).find((d) => /a finger's move changes nothing/.test(d.message));
  ok(applyXml(slider, fixesOf(slider, hint)[0].edits).includes('bind="{$=level min=0 max=100}"'), "a slider showing a key is offered bind, its range kept");
  const snake = xml('<lumilang version="1" id="t"><col><box background_color="accent" transition_property="background_color" transition_duration="200"/></col></lumilang>');
  const renames = fixesOf(snake, xmlDiagnose(snake, {}, diagnose).find((d) => /snake_case/.test(d.message)))[0];
  ok(renames?.safe && applyXml(snake, renames.edits).includes('<box background-color="accent" transition-property="background-color" transition-duration="200"/>'), "snake_case keys and a word under one are renamed in the XML, safely");
  ok(/lumilang-lsp --check --fix/.test(renames.title), "and the fix speaks of the XML tool");
  const typed = '<lumilang version="1" id="t"><slider /></lumilang>', typing = xml(typed);
  same(xmlComplete(typing, typing.positionAt(typed.indexOf("<slider ") + 8)).slice(0, 2).map((i) => i.label), ["bind", "value"], "a slider's keys offer bind first");
  ok(!xmlDiagnose(xml('<lumilang version="1" id="t"><col><label text="a"/></col>\n</lumilang>'), {}, diagnose).some((d) => d.source === "xml"), "an unfenced document has no fence finding");
}

// --- a name with a character a JSON pointer escapes is marked where it stands, and stops nothing -----------------------------
for (const name of ["a/b", "/a", "a/", "/", "//", "~", "a~b", "~0", "~1", "~01", "a~1b", "a/~b", "children/0"]) {
  const label = (more) => ({ type: "label", text: "x", ...more }), box = (child, more) => ({ lumilang: 1, id: "t", ...more, root: { type: "box", children: [child] } });
  const places = {
    "the root node": { lumilang: 1, id: "t", root: label({ [name]: 1 }) },
    "a node in a list": box(label({ [name]: 1 })),
    "a style": box(label({ style: { [name]: 1 } })),
    "a class": box(label({ class: "c" }), { classes: { c: { [name]: 1 } } }),
    "the document": box(label({}), { [name]: 1 }),
  };
  for (const [place, document] of Object.entries(places)) {
    const opened = open(document);
    const marks = diagnose(opened.doc, {}).filter((d) => d.range).map((d) => opened.doc.getText(d.range));
    ok(marks.includes(JSON.stringify(name)), `${JSON.stringify(name)} on ${place} is marked: ${marks}`);
  }
  const named = open(box(label({}), { classes: { [name]: { color: "fg" } } }));
  ok(diagnose(named.doc, {}).some((d) => d.range && JSON.parse(named.doc.getText(d.range)).color === "fg"), `a class that cannot be named ${JSON.stringify(name)} is marked`);
}
const either = open({ lumilang: 1, id: "t", root: { type: "label", text: "x", style: { color: "fg" }, "style/colour": 1 } });
same(diagnose(either.doc, {}).filter((d) => d.range).map((d) => either.doc.getText(d.range)), ['"style/colour"'], "a name that begins like a key beside it is its own");

// --- the work of placing findings, in steps of the schema library: not with the depth of each ------------------------------
const library = Object.getPrototypeOf(jsonSchemaLibrary.Draft07.prototype);
const stepsAt = (levels) => {
  const nested = open({ lumilang: 1, id: "t", root: Array.from({ length: levels }).reduce((inner) => ({ type: "box", bogus: 1, children: [inner] }), { type: "label", text: "a" }) });
  const { step } = library;
  let steps = 0;
  library.step = function counted(...given) { steps++; return step.apply(this, given); };
  try { ok(diagnose(nested.doc, {}).length >= levels, "each is placed"); } finally { library.step = step; }
  return steps;
};
stepsAt(12);   // what is kept between checks is kept now
const [six, twelve] = [6, 12].map(stepsAt);
ok(twelve <= 2.5 * six + 10, `twice the depth: ${six} steps, then ${twelve}`);

const many = open({ lumilang: 1, id: "t", root: { type: "label", text: "x", ...Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${i}`, 1])) } });
const work = withWork((counted) => { same(diagnose(many.doc, {}).length, 40, "every key is placed"); return counted.steps; }, Infinity);
const early = withWork(() => diagnose(many.doc, {}), Math.floor(work * 0.7));
ok(early.length > 1 && early.length < 41 && early.some((d) => d.code === "too-involved" && d.range), `placing past the limit of work keeps what is placed and says so: ${early.length}`);

console.log(`test_locate: ok, ${n} checks`);

const SLIPS = [
  ["locate.js", "return walk(tree, path) ?? path.split(\"/\");", "return path.split(\"/\");", "a name with a slash is taken for several steps"],
  ["locate.js", "if (f.data.detail === undefined) return valueToken(c, f, str, at);", "if (false) return valueToken(c, f, str, at);", "a value refusal is worded from the scanner's detail"],
  ["locate.js", "const best = f.data.code === \"value-function\" && closest(name, Object.keys(VALUE_FUNCTIONS));", "const best = false;", "an unknown function is offered no fix"],
  ["locate.js", "found.fixes = f.fix_ops?.length ? [", "found.fixes = false ? [", "the checker's operations are no quick fix"],
  ["locate.js", "if (!quoted(f.message).includes(bare)) return [];", "", "a word fix lands on whatever the diagnostic covers"],
  ["locate.js", "const colours = /is not a colour/.test(f.message) ?", "const colours = true ?", "any quoted word of a fix is offered as a replacement"],
  ["locate.js", "while (start > 0 && /[\\w.#-]/.test(old[start - 1])) start--;", "", "a changed id is a stray stretch, no token XML can carry"],
  ["tree.js", "if (s?.type === \"string\") out.push(...(valueRefs(s) ?? [s]));", "if (s?.type === \"string\") out.push(s);", "a class value string is one style name"],
  ["tree.js", "export const refRange = (doc, ref) => (ref.within ? strRange(doc, ref.within.str, ref.within.at, ref.within.end) : inner(doc, ref));", "export const refRange = (doc, ref) => inner(doc, ref.within?.str ?? ref);", "an unknown class is marked on the whole string"],
];
if (process.argv.includes("--mutants")) {
  const { runSlips } = await import("../lumilangcheck/plantedslips.mjs");
  await runSlips("test_locate.mjs", SLIPS, new URL(".", import.meta.url).pathname.replace(/\/$/, ""));
}
