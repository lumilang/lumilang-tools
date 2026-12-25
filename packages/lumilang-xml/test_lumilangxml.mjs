/* LumiLang XML (SPEC.md): an attribute value that opens with `{` is a value string (FMT-29) as written, or an object when it opens `{name=value`;
 * no spelling is turned into a `$` or an `expr` the document did not write. JSON to XML to JSON, the source map inside a value string,
 * style declarations and class runs that hold braces. @req WEB-13 @req FMT-29 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { oldValueForms } from "../lumilangcheck/valuesyntax.js";
import { fenced, isObject, jsonToXml, parseXml, toJsonOffset, toXmlOffset, xmlSpelling, xmlToJson } from "./lumilangxml.js";
import { roundTrip } from "./roundtrip.mjs";

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log("usage: node packages/lumilang-xml/test_lumilangxml.mjs\nValue strings and objects in attribute values, round trips of every LumiLang JSON fixture of lumilangcheck, the source map. Exit 1 on a failure.");
  process.exit(0);
}

let n = 0;
const same = (got, want, what) => { assert.deepEqual(got, want, what); n++; };
const ok = (cond, what) => { assert.ok(cond, what); n++; };
const read = (attrs, body = "") => xmlToJson(`<lumilang version="1" id="t"><label ${attrs}>${body}</label></lumilang>`).json.root;
const val = (attrs, key = "text") => read(attrs)[key];

// --- a value that opens with `{`: a value string, or an object ---------------------------------------------------------------
same(val('text="{temp}"'), "{temp}", "a brace is the value string");
same(val('text="Temp {fixed(temp, 1)} °C"'), "Temp {fixed(temp, 1)} °C", "a template is a string as written");
same(val('text="{a} b {c}"'), "{a} b {c}", "text after a brace is part of the string");
same(val('hidden="{level &gt; 3 ? 1 : 0}"', "hidden"), "{level > 3 ? 1 : 0}", "entities are decoded");
same(val('text="{a == b}"'), "{a == b}", "a compare is no member");
same(val('text="{a&lt;=b}"'), "{a<=b}", "nor is a <=");
same(val(`text="{'{X}px'}"`), "{'{X}px'}", "a quoted template inside a brace");
same(val('text="{"'), "{", "an unclosed brace is a string for the checker to refuse");
same(read("", "Temp {temp} C").text, "Temp {temp} C", "a label's content holding a brace is its text");
same(val('text="{}"'), {}, "{} is the empty object");
same(val("text=\"{param=label}\""), { param: "label" }, "a component's parameter reference");
same(val('width="{$=level min=0 max=10}"', "width"), { $: "level", min: 0, max: 10 }, "a key a control writes, with its range, is an object");
same(val('width="{$=k}"', "width"), { $: "k" }, "and alone");
same(val('width="{expr=\'level * 2\' ease=follow}"', "width"), { expr: "level * 2", ease: "follow" }, "an expression with an ease is an object");
same(val('binding="{v={$=levels ease=follow}}"', "binding"), { v: { $: "levels", ease: "follow" } }, "objects nest");
same(val('on.tap.set.n="{n + 1}"', "on"), { tap: { set: { n: "{n + 1}" } } }, "a value string in a dotted attribute");
ok(isObject("{a=1}") && isObject("{ 'my key'=1}") && isObject("{}") && !isObject("{a == 1}") && !isObject("{a}") && !isObject("{a<=b}") && !isObject("{= a}"), "what opens an object");
same(val('on.tap.set="{/page={n}}"', "on"), { tap: { set: { "/page": "{n}" } } }, "a global key opens an object: `/page` is a member name");
same(val('on.tap.set="{n=1 /page=2 \'a b\'={x}}"', "on"), { tap: { set: { n: 1, "/page": 2, "a b": "{x}" } } }, "and a member name after the first");
ok(isObject("{/page={n}}") && isObject("{ /mixer.vol=3}") && !isObject("{/night == 1}") && !isObject("{/night}") && !isObject("{/night < 3}"), "a compare or a lone global key is still a value string");
same(val('hidden="{/night == 1}"', "hidden"), "{/night == 1}", "a value string over a global key is kept as written");
const withGlobal = { lumilang: 1, id: "t", root: { type: "box", id: "b", on: { tap: { set: { "/page": "{n + 1}", "/mixer.vol": 3 } } } } };
same(xmlToJson(jsonToXml(withGlobal)).json, withGlobal, "an action that sets a global key round-trips");
same(jsonToXml(withGlobal).includes('on.tap.set="{/page={n + 1} /mixer.vol=3}"'), true, "and is written as one object attribute");

// --- the old spellings are no conversion: they are strings, which the checker refuses ---------------------------------------------
same(val('text="{= a + b}"'), "{= a + b}", "`{= e}` is kept as the string it is written");
same(val('text="{temp min=5}"'), "{temp min=5}", "a key with members is kept as written");
same(val('text="{mode eq=1 then=lit}"'), "{mode eq=1 then=lit}", "a pick is kept as written");
for (const spelled of ['text="{temp}"', 'text="{= a + b}"', 'text="{temp min=5}"', 'hidden="{mode eq=1}"', 'class="card {drive eq=1 then=lit}"', 'text="Temp {temp}"']) {
  same(oldValueForms({ root: read(spelled) }), [], `${spelled} makes no old read form`);
}

// --- class runs, style declarations and lists that hold value strings --------------------------------------------------------------
same(val('class="card {on ? \'lit\' : \'\'}"', "class"), ["card", "{on ? 'lit' : ''}"], "a class run splits outside braces");
same(val('class="a {x ? \'p q\' : \'r\'} b"', "class"), ["a", "{x ? 'p q' : 'r'}", "b"], "a space inside a quoted text of a brace does not split");
same(val('class="{on ? \'lit\' : \'dim\'}"', "class"), "{on ? 'lit' : 'dim'}", "one brace is one class value");
same(read('style="color: {on ? \'a;b\' : \'c\'}; border-radius: 2mm"').style, { color: "{on ? 'a;b' : 'c'}", "border-radius": "2mm" }, "a ; inside a brace's quote does not end a declaration");
same(read('style="width: {a ? {b} : 1}; height: 3"').style.height, 3, "a declaration after a brace");
same(val("at=\"[{x} {y ? 1 : 2}]\"", "at"), ["{x}", "{y ? 1 : 2}"], "a list of value strings");
same(val("text=\"'{x}'\""), "{x}", "a quoted string is a string, braces and all");

// --- JSON to XML to JSON -------------------------------------------------------------------------------------------------------------
const doc = { lumilang: 1, id: "t", root: { type: "col", class: ["card", "{on ? 'lit' : ''}"], children: [
  { type: "label", id: "a", text: "{temp}", hidden: "{a == b}" },
  { type: "slider", id: "s", value: { $: "level", min: 0, max: 10 }, binding: 5 },
  { type: "label", id: "b", text: "{a} b {c}", width: "{x ? '{y}' : 'z'}" },
  { type: "label", id: "c", text: "{}" }, { type: "label", id: "d", text: "{a=1}" }, { type: "label", id: "e", text: "'{q}'" }, { type: "label", id: "f", text: "[{q}]" },
  { type: "label", id: "g", text: " {x} " }, { type: "label", id: "h", text: "{" }, { type: "label", id: "i", text: "{x}\n{y}" },
] } };
// Member order carries no meaning; roundtrip.mjs holds that only the keys the element itself spells change place.
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
same(sorted(xmlToJson(jsonToXml(doc)).json), sorted(doc), "value strings and objects come back as they went");
const xml = jsonToXml(doc);
ok(xml.includes('hidden="{a == b}"') && xml.includes('<label id="a" hidden="{a == b}">{temp}</label>') && xml.includes('value="{$=level min=0 max=10}"'), "value strings are written as they are, an object in the value syntax");
ok(!xml.includes("{= ") && !xml.includes("{temp "), "no `{=` and no key-first object is written");
same(jsonToXml(xmlToJson(xml).json), xml, "XML to JSON to XML is stable");

const FIXTURES = fileURLToPath(new URL("../lumilangcheck/fixtures", import.meta.url));
const files = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : f.endsWith(".json") ? [join(dir, f)] : []));
const corpus = [];
for (const file of files(FIXTURES)) {
  let d;
  try { d = JSON.parse(readFileSync(file, "utf8")); } catch { continue; }
  if (Array.isArray(d?.cases)) corpus.push(...d.cases.map((c) => [`${file} ${c.name}`, c.doc]));
  else corpus.push([file, d]);
}
let walked = 0;
for (const [name, d] of corpus) {
  if (!d || d.lumilang !== 1 || typeof d.root !== "object") continue;
  const r = roundTrip(d);
  if (r.noForm) continue;
  assert.ok(!r.problem, `${name} does not come back: ${r.problem}`);
  walked++;
}
ok(walked >= 60, `${walked} fixture documents came back from XML`);

// --- a points run holds value strings as well as numbers -----------------------------------------------------------------------------
{
  const shape = (points) => ({ lumilang: 1, id: "t", root: { type: "line", points } });
  const pts = [[0, "{100 - lvl}"], ["{max(0, k * 6.25 - 100)}", "{50 + 25 * sin(a)}"], [10, 20], { x: 1, y: "{y}" }];
  const xml = jsonToXml(shape(pts));
  ok(xml.includes("<points>0,{100 - lvl} {max(0, k * 6.25 - 100)},{50 + 25 * sin(a)} 10,20</points>"), "a run of pairs holds value strings, spaces and commas inside braces");
  same(xmlToJson(xml).json.root.points, pts, "and reads back as the same pairs, an {x, y} point as itself");
  same(xmlToJson('<lumilang version="1" id="t"><line><points>0,{a &lt; 3 ? 1 : 0}</points></line></lumilang>').json.root.points, [[0, "{a < 3 ? 1 : 0}"]], "entities decode inside a pair");
  assert.throws(() => xmlToJson('<lumilang version="1" id="t"><line><points>0,50%</points></line></lumilang>'), /0,50% is not a pair/, "a coordinate that is no number and no value string is refused");
  n++;
  const text = '<lumilang version="1" id="t"><line><points>0,{lvl + 1}</points></line></lumilang>';
  const conv = xmlToJson(text);
  const back = toXmlOffset(conv, conv.text.indexOf("+ 1"));
  ok(text.slice(back, back + 3) === "+ 1", "an offset inside a pair's value string maps into the run");
}

// --- the source map reaches into a value string -------------------------------------------------------------------------------------
{
  const text = '<lumilang version="1" id="t"><label id="a" hidden="{x &lt; 3 ? 1 : 0}"/></lumilang>';
  const conv = xmlToJson(text);
  const at = conv.text.indexOf("? 1");
  const back = toXmlOffset(conv, at);
  ok(text.slice(back, back + 3) === "? 1", "a JSON offset inside a value string lands on the same character in the XML, past an entity");
  ok(toJsonOffset(conv, back) === at, "and back");
}
// --- SPEC.md's example is what the printer writes, and what the reader reads ----------------------------------------------------
{
  const spec = readFileSync(new URL("SPEC.md", import.meta.url), "utf8");
  const block = (lang) => spec.split(`\`\`\`${lang}\n`)[1].split("```")[0];
  const specXml = block("xml"), specJson = JSON.parse(block("json"));
  same(xmlToJson(specXml).json, specJson, "SPEC.md's XML example reads as its JSON example");
  same(jsonToXml(specJson), specXml, "and its JSON example prints as its XML example");
  same(specXml.includes("<label>{temp_txt}</label>"), true, "a label's text, a value string too, is its content");
}

// --- a parser error in words, with its position ---------------------------------------------------------------------------------
{
  const said = (xml) => parseXml(xml).errors.map((e) => e.message);
  const D = (inner) => `<lumilang version="1" id="a">${inner}</lumilang>`;
  ok(said('{"lumilang": 1}')[0].includes("this is LumiLang JSON, not XML"), "a JSON file read as XML is named");
  ok(said(D('<col width=fill/>'))[0].startsWith("line 1, column 41: an attribute's value is quoted"), "an unquoted value names the quotes, at its column");
  ok(said(D('<label hidden="{a && b}"/>'))[0].includes("&amp;&amp;"), "a bare && names its entity");
  ok(said(D('<label hidden="{a < b}"/>'))[0].includes("&lt;"), "a < in a value names its entity");
  ok(said(D('<label text="say "hi""/>'))[0].includes("&quot;"), "a quote inside a value names &quot;");
  ok(said(D('<col width="fill" </lumilang>'))[0].includes("this start tag is not closed"), "an open start tag is named");
  ok(said('<lumilang version="1" id="a"><col/>')[0].includes("ends before every element is closed"), "a missing end tag is named");
  ok(said(D("<col/>") + "<x/>")[0].includes("text after </lumilang>"), "text after the document is named");
  ok(parseXml(D("<col width=fill/>")).errors.every((e) => !/Expecting|-->/.test(e.message) && e.raw), "no parser token reaches the author; the parser's text stays in raw");
  const wrapped = "```xml\n" + D("<col/>") + "\n```\n";
  const fence = fenced(wrapped);
  same(fence && [fence.text.length, xmlToJson(fence.text).json.root.type], [wrapped.length, "col"], "a fenced document reads with its offsets kept");
  same(fence.lines.map(([a, b]) => wrapped.slice(a, b)), ["```xml\n", "```\n"], "and names the fence lines");
  same(fenced(D("<col/>")), null, "an unfenced document has no fence");
  same(xmlSpelling('Write the verb alone: "emit": "lamp.off"'), 'Write the verb alone: emit="lamp.off"', "a message's JSON member reads as an attribute");
  same(xmlSpelling('Add {"state": "pressed", ...} to it'), "Add {state=pressed …} to it", "an object reads in the value syntax");
  same(xmlSpelling("Write && for and"), "Write &amp;&amp; for and", "and && as an attribute holds it");
}

console.log(`test_lumilangxml: ok (${n} checks)`);
