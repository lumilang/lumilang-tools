/* Where the language server puts a refusal of a value string and a class written as one (FMT-29): the refusal in lumilangcheck's own words on the token it stopped at, with a
 * did-you-mean for a function; the class names a class value string picks are styles, each marked where it stands inside the string. `node packages/lumilang-lsp/test_locate.mjs` */
import assert from "node:assert/strict";
import { TextDocument } from "vscode-languageserver-textdocument";
import { diagnose } from "./lsp.js";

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

console.log(`test_locate: ok, ${n} checks`);

// --- planted slips ------------------------------------------------------------------------------------------------------

const SLIPS = [
  ["locate.js", "if (f.data.detail === undefined) return valueToken(c, f, str, at);", "if (false) return valueToken(c, f, str, at);", "a value refusal is worded from the scanner's detail"],
  ["locate.js", "const best = f.data.code === \"value-function\" && closest(name, Object.keys(VALUE_FUNCTIONS));", "const best = false;", "an unknown function is offered no fix"],
  ["tree.js", "if (s?.type === \"string\") out.push(...(valueRefs(s) ?? [s]));", "if (s?.type === \"string\") out.push(s);", "a class value string is one style name"],
  ["tree.js", "export const refRange = (doc, ref) => (ref.within ? strRange(doc, ref.within.str, ref.within.at, ref.within.end) : inner(doc, ref));", "export const refRange = (doc, ref) => inner(doc, ref.within?.str ?? ref);", "an unknown class is marked on the whole string"],
];
if (process.argv.includes("--mutants")) {
  const { runSlips } = await import("../lumilangcheck/plantedslips.mjs");
  await runSlips("test_locate.mjs", SLIPS, new URL(".", import.meta.url).pathname.replace(/\/$/, ""));
}
