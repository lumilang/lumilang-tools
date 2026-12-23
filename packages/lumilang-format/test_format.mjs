/* The formatter on value strings (FMT-29): a brace string in an XML attribute is text and is kept as written, an object's line breaks are one space,
 * and formatting twice gives the same text, a document that means the same. @req WEB-14 @req FMT-29 */
import assert from "node:assert/strict";
import { xmlToJson } from "@lumilang/xml";
import { formatJson, formatXml } from "./format.js";

let n = 0;
const same = (got, want, what) => { assert.deepEqual(got, want, what); n++; };

const xml = `<lumilang version="1" id="t">
<col class="card   {on ? 'a b' : ''}"   width="fill">
<label id="a"   text="Temp  {fixed(temp,1)}   C"   hidden="{a   ==   b}"/>
<slider id="s" value="{$=level   min=0
  max=10}"/>
<label id="b">{x}   {y}</label>
</col>
</lumilang>`;
const out = formatXml(xml);
same(out.split("\n").map((l) => l.trim()).filter((l) => l.includes("text=")), ['<label id="a" text="Temp  {fixed(temp,1)}   C" hidden="{a   ==   b}"/>'], "a value string keeps its spacing");
same(out.includes('value="{$=level   min=0 max=10}"'), true, "an object's line break is one space");
same(out.includes("<label id=\"b\">{x}   {y}</label>"), true, "a label's content is kept");
same(formatXml(out), out, "formatting twice gives the same text");
same(xmlToJson(out).json, xmlToJson(xml).json, "the document means the same");
same(out.includes("{="), false, "no `{=` is written");

const long = `<lumilang version="1" id="t"><label id="a" text="{aaaaaaaaaaaaaaaa + bbbbbbbbbbbbbbbbbbbb + cccccccccccccccccccc + dddddddddddddddddddd + eeeeeeeeeeeeeeeeeeee}" width="fill"/></lumilang>`;
same(formatXml(long).includes('text="{aaaaaaaaaaaaaaaa + bbbbbbbbbbbbbbbbbbbb + cccccccccccccccccccc + dddddddddddddddddddd + eeeeeeeeeeeeeeeeeeee}"'), true, "a long value string is not broken: it is text");
same(formatJson('{"lumilang":1,"id":"t","root":{"type":"box","width":{"expr":"a+b","ease":"follow"},"hidden":"{ a   +   b }"}}').includes('"expr": "a + b"'), true, "a kept expression is spaced, a value string untouched");
same(formatJson('{"lumilang":1,"root":{"type":"label","text":"{ a   +   b }"}}').includes('"{ a   +   b }"'), true, "a value string in JSON is untouched");
// A <points> run splits at whitespace outside braces only: a pair's value string keeps its spaces.
const run = (pairs) => `<lumilang version="1" id="t"><line><points>${pairs}</points></line></lumilang>`;
const short = formatXml(run("0,{100 - lvl}   {max(0, k)},{50 + r}"));
same(short.includes("<points>0,{100 - lvl} {max(0, k)},{50 + r}</points>"), true, "a short run's value strings keep their spaces");
const pairs = Array.from({ length: 9 }, (_, index) => `${index},{50 + ${index} * r}`);
const wrapped = formatXml(run(pairs.join(" ")));
same(wrapped.includes(`\n      ${pairs.slice(0, 8).join(" ")}\n      ${pairs[8]}\n`), true, "a long run wraps at eight pairs, between pairs");
same(xmlToJson(wrapped).json, xmlToJson(run(pairs.join(" "))).json, "and means the same");
same(formatXml(run("{a &lt; 0 &amp;&amp; b &gt; 1 ? 2 : 3},0")).includes("<points>{a &lt; 0 &amp;&amp; b &gt; 1 ? 2 : 3},0</points>"), true, "a pair's < and & stay entities");
console.log(`test_format: ok (${n} checks)`);
