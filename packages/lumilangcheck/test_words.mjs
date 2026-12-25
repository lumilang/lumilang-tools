/* The words an author writes that LumiLang spells another way (written-words.json): each table entry is held to the
 * format and to MESSAGES.md, each refusal of such a word says what to write and carries a ready fix, and a
 * spelling-only guess is not made from far away. `node test_words.mjs [--mutants]` */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { check } from "./lumilangcheck.js";
import { applyOperations } from "./fixops.js";
import { runSlips } from "./plantedslips.mjs";
import { FIX_WORDS, shapeFaults, words } from "./messagerules.mjs";
import { entries, nearest, kebabCase } from "./lumilangwords.js";
import { themeContract } from "#data";

const HERE = dirname(fileURLToPath(import.meta.url));
const NAMES = JSON.parse(readFileSync(join(HERE, "names.json"), "utf8"));
const FORMAT_WORDS = new Set([...NAMES.keys, ...NAMES.values]);

// --- the table ---------------------------------------------------------------------------------

/* A table entry's fix text is a fix: a short imperative with a capital, and no trailing mark the printer adds. */
for (const [where, word, entry] of entries()) {
  const named = `${where}.${word}`;
  if (entry.use !== undefined) {
    assert.ok(words(entry.use) <= FIX_WORDS, `${named}: use is ${words(entry.use)} words, past ${FIX_WORDS}`);
    assert.match(entry.use, /^[A-Z`]/, `${named}: use starts with a capital`);
    assert.doesNotMatch(entry.use, /[.;]$/, `${named}: use ends with a mark the printer adds`);
  }
  for (const target of Object.values(entry.on_ground ?? {})) assert.ok(FORMAT_WORDS.has(target) || /^on-/.test(target), `${named}: '${target}' is not a colour of the theme`);
  for (const text of [...Object.values(entry.by_type ?? {}), ...Object.values(entry.by_role ?? {}), entry.polar?.use].filter(Boolean)) {
    assert.ok(words(text) <= FIX_WORDS && /^[A-Z`]/.test(text) && !/[.;]$/.test(text), `${named}: '${text}' is not a fix`);
  }
  assert.ok(entry.use !== undefined || entry.rename || entry.moveTo || entry.moveInto || entry.moveOut || entry.renameKey || "replace" in entry, `${named}: says nothing`);
  /* Every word the table points at is a word of the format, so a rename in the format breaks this test and not the author. */
  for (const target of [entry.rename, ...(entry.moveTo ?? []), entry.moveInto, entry.renameKey].filter(Boolean)) assert.ok(FORMAT_WORDS.has(target), `${named}: '${target}' is not a word of the format`);
  if (typeof entry.replace === "string") assert.ok(FORMAT_WORDS.has(entry.replace), `${named}: '${entry.replace}' is not a word of the format`);
  if (entry.safe === true) assert.ok(entry.use === undefined || entry.rename || entry.moveTo || entry.moveInto || entry.moveOut || entry.renameKey || "replace" in entry, `${named}: safe but no change`);
}
/* The bundler gets the same data files as node: a name data.js exports is imported and exported by data.browser.js too. */
{
  const node = readFileSync(join(HERE, "data.js"), "utf8"), browser = readFileSync(join(HERE, "data.browser.js"), "utf8");
  for (const [, name, file] of node.matchAll(/export const (\w+) = read\("\.\/([^"]+)"\)/g)) {
    assert.ok(browser.includes(`import ${name} from "./${file}";`), `data.browser.js imports ${file}`);
    assert.match(browser, new RegExp(`export \\{[^}]*\\b${name}\\b`), `data.browser.js exports ${name}`);
  }
}

// --- a refusal says what to write --------------------------------------------------------------

const base = () => ({
  lumilang: 1, id: "t", classes: { btn: { "background-color": "surface-2", color: "fg" } },
  root: { type: "col", width: "fill", height: "fill", gap: "2mm", children: [
    { type: "label", id: "title", text: "Lamp" },
    { type: "row", width: "fill", children: [
      { type: "slider", id: "lvl", width: "fill", height: "9mm", value: { $: "level", min: 0, max: 100 } },
      { type: "button", id: "off", class: "btn", text: "Off", width: "fill", height: "10mm", on: { tap: "lamp.off" } },
    ] },
  ] },
});
const state = { level: 40 };
const kid = (doc, ...path) => path.reduce((node, index) => node.children[index], doc.root);
const errorsOf = (doc) => check(doc, { state }).filter((f) => f.severity === "error");

/* Each case: the slip, where it is made, and what the one refusal it earns must say and carry. */
const CASES = [
  ["a typo is a near word", (d) => { delete kid(d, 0).text; kid(d, 0).txet = "x"; }, { fix: "Did you mean \"text\"?", ops: [{ op: "move", from: "/root/children/0/txet", path: "/root/children/0/text" }], safe: false }],
  ["a typo of a key already set is a repeat", (d) => { kid(d, 0).txet = "x"; }, { fix: "Remove it, since `text` is already set" }],
  ["a camel key is its kebab-case form", (d) => { d.classes.btn.borderRadius = "1mm"; }, { fix: "Write `border-radius`", safe: true }],
  ["flex is width fill or grow", (d) => { kid(d, 1, 0).flex = 1; }, { fix: "Use width \"fill\"" }],
  ["margin_x is its two sides", (d) => { kid(d, 0).margin_x = "2mm"; }, { fix: "Write `margin-left` and `margin-right`" }],
  ["onClick moves into on.tap", (d) => { delete kid(d, 1, 1).on; kid(d, 1, 1).onClick = "a"; }, { fix: "Move it to `on.tap`", safe: true }],
  ["a click event is a tap", (d) => { kid(d, 1, 1).on = { click: "a" }; }, { fix: "Write `tap`", ops: [{ op: "move", from: "/root/children/1/children/1/on/click", path: "/root/children/1/children/1/on/tap" }], safe: true }],
  ["a value on a label belongs to controls", (d) => { kid(d, 0).value = 3; }, { fix: "Use `value` on a `bar`, `slider`, `toggle` or `arc`" }],
  ["columns belong to a row", (d) => { d.root.columns = 2; }, { fix: "Set `columns` on a row" }],
  ["a range on a slider goes inside its value", (d) => { kid(d, 1, 0).min = 0; delete kid(d, 1, 0).value.min; }, { fix: "Move it to `value.min`", safe: true }],
  ["20px is a bare number", (d) => { kid(d, 1, 0).width = "20px"; }, { fix: "Write 20, or a millimetre size such as \"5mm\"", ops: [{ op: "replace", path: "/root/children/1/children/0/width", value: 20 }], safe: true }],
  ["a fractional pixel size is rounded, not applied unasked", (d) => { kid(d, 1, 0).width = "20.5px"; }, { fix: "Write 21, or a millimetre size", safe: false }],
  ["1cm is 10mm", (d) => { kid(d, 1, 0).width = "1cm"; }, { fix: "Write \"10mm\"", safe: true }],
  ["9 mm loses its space", (d) => { kid(d, 1, 0).height = "9 mm"; }, { fix: "Write \"9mm\" with no space", safe: true }],
  ["auto is hug", (d) => { kid(d, 1, 0).width = "auto"; }, { fix: "Write \"hug\"", safe: true }],
  ["100vh is fill", (d) => { kid(d, 1, 0).height = "100vh"; }, { fix: "Write \"fill\"", safe: true }],
  ["a third decimal on a percent is rounded off", (d) => { kid(d, 1, 0).width = "33.333%"; }, { fix: "Write \"33.33%\"", ops: [{ op: "replace", path: "/root/children/1/children/0/width", value: "33.33%" }], safe: true }],
  ["a percent past the whole is not a size", (d) => { kid(d, 1, 0).width = "100.5%"; }, { fix: "Write \"100%\"", safe: false }],
  ["no percent is not a size", (d) => { kid(d, 1, 0).width = "0%"; }, { fix: "Remove the node, or write a share", noOps: true }],
  ["a calc size has no ready fix", (d) => { kid(d, 1, 0).width = "calc(100% - 4px)"; }, { fix: "LumiLang has no calc", noOps: true }],
  ["a number in quotes is a number", (d) => { d.root.gap = "3"; }, { fix: "Write 3 without quotes", safe: true }],
  ["a radius takes no percent", (d) => { d.classes.btn["border-radius"] = "50%"; }, { fix: "For a circle write half the side in px" }],
  ["a two-value padding is refused with the reason", (d) => { d.root.padding = "2mm 4mm"; }, { fix: "Write one length" }],
  ["a computed size is an expr", (d) => { kid(d, 1, 0).height = "level > 5 ? 10 : 20"; }, { fix: "Write \"{level > 5 ? 10 : 20}\"" }],
  ["a duration in seconds names milliseconds", (d) => { kid(d, 0)["transition-property"] = "opacity"; kid(d, 0)["transition-duration"] = 0.3; }, { text: "milliseconds", fix: "Write 300: milliseconds" }],
  ["a duration past the cap names milliseconds", (d) => { kid(d, 0)["transition-property"] = "opacity"; kid(d, 0)["transition-duration"] = 3000; }, { text: "above the greatest", fix: "in milliseconds" }],
  ["an arc angle below zero wraps", (d) => { d.classes.ring = { from: -90, to: 45 }; kid(d, 0).type = "arc"; kid(d, 0).class = "ring"; delete kid(d, 0).text; }, { fix: "Write 270: degrees run clockwise from three o'clock" }],
  ["a colour name is a token", (d) => { d.classes.btn.color = "red"; }, { fix: "Use \"danger\" for red" }],
  ["gray text is muted, not grass", (d) => { d.classes.btn.color = "gray"; }, { fix: "Write \"muted\" for secondary text" }],
  ["a white ground is a surface, not the text colour", (d) => { d.classes.btn["background-color"] = "white"; }, { fix: "Use \"surface-2\" for a card" }],
  ["black text is fg, not the page colour", (d) => { kid(d, 0).color = "black"; }, { fix: "Write \"fg\": text that reads on bg" }],
  ["white text on an accent ground is on-accent", (d) => { d.classes.btn["background-color"] = "accent"; kid(d, 0)["background-color"] = "accent"; kid(d, 0).color = "white"; }, { fix: "Write \"on-accent\"" }],
  ["a near token is still guessed", (d) => { d.classes.btn["background-color"] = "acent"; }, { fix: "Did you mean 'accent'?" }],
  ["a far token is not guessed from spelling", (d) => { d.classes.btn["background-color"] = "zzzzzzzz"; }, { fix: "Use a #rrggbb value or one of" }],
  ["h2 is title", (d) => { kid(d, 0).style = { font: "h2" }; }, { fix: "Write 'title'", safe: false }],
  ["bold is not body", (d) => { kid(d, 0).style = { font: "bold" }; }, { fix: "LumiLang has no bold" }],
  ["middle is center", (d) => { d.root.align = "middle"; }, { fix: "Write \"center\"", safe: true }],
  ["flex-start is start", (d) => { d.root.justify = "flex-start"; }, { fix: "Write \"start\"", safe: true }],
  ["space_around is not there", (d) => { d.root.justify = "space_around"; }, { fix: "Only `space-between` exists" }],
  ["right is end", (d) => { kid(d, 0).style = { "text-align": "right" }; }, { fix: "Write \"end\"", safe: true }],
  ["text is label", (d) => { kid(d, 0).type = "text"; }, { text: "is not a node type", fix: "Write \"label\"", safe: true }],
  ["an undefined component is said so", (d) => { d.root.children.push({ type: "strip", id: "s1" }); }, { text: "no component of that name is defined", fix: "Define it under `components`" }],
  ["every node type is listed", (d) => { d.root.children.push({ type: "zzzzzz", id: "s1" }); }, { text: "is not a node type", fix: "`box, row, col, spacer, label, button, arc, bar, slider, toggle" }],
  ["hover is pressed", (d) => { d.classes.btn.while = [{ state: "hover", "background-color": "accent" }]; }, { fix: "Write \"pressed\"", safe: false }],
  ["a media query is not a size class", (d) => { d.root.when = { "max-width:300px": { padding: 0 } }; }, { text: "is not a size class", fix: "Use a size class" }],
  ["screen is root", (d) => { d.screen = d.root; delete d.root; }, { rule: "schema", fix: "Write `root`", ops: [{ op: "move", from: "/screen", path: "/root" }], safe: true }],
  ["a lumilang version string is 1", (d) => { d.lumilang = "1.0"; }, { fix: "Write 1", ops: [{ op: "replace", path: "/lumilang", value: 1 }], safe: true }],
  ["a missing document id is added", (d) => { delete d.id; }, { text: "has no `id`", fix: "Add \"id\": \"my_screen\" beside \"lumilang\"", ops: [{ op: "add", path: "/id", value: "my_screen" }] }],
  ["an id with a hyphen is a name", (d) => { kid(d, 1, 1).id = "lvl-v"; }, { fix: "Write \"lvl_v\"" }],
  ["an emit object is a verb string", (d) => { kid(d, 1, 1).on = { tap: { emit: { verb: "lamp.off", value: 0 } } }; }, { text: "`emit` takes a verb string" }],
  ["reserve inside a text binding moves onto the label", (d) => { kid(d, 0).text = { $: "level", min: 0, reserve: "100" }; }, { fix: "Set `reserve` on the label itself", ops: [{ op: "move", from: "/root/children/0/text/reserve", path: "/root/children/0/reserve" }], safe: true }],
  ["reserve inside a binding of a label that has one is not moved", (d) => { Object.assign(kid(d, 0), { reserve: "88", text: { $: "level", min: 0, reserve: "100" } }); }, { fix: "Remove it, since `reserve` is already set", noOps: true }],
  ["arithmetic keys in a value are one state key", (d) => { kid(d, 1, 0).value = { mul: ["{level}", 2] }; }, { fix: "Bind one state key" }],
  ["a look's colour that follows state is two classes", (d) => { kid(d, 0).while = [{ state: "pressed", color: "{level}" }]; }, { text: "cannot follow state", fix: "Pick a class by state" }],
  ["a look's multi-word colour key that follows state is two classes", (d) => { kid(d, 0).while = [{ state: "pressed", "background-color": "{level}" }]; }, { text: "cannot follow state", fix: "Pick a class by state" }],
  ["a repeat count that reads state is a fixed number", (d) => { d.root.children.push({ type: "repeat", count: "{level}", children: [{ type: "box", width: 3, height: 3 }] }); }, { text: "state value where a fixed number goes", fix: "hide the extra copies" }],
  ["a radial direction is a gradient shape", (d) => { Object.assign(d.classes.btn, { "gradient-to": "accent", "gradient-direction": "radial" }); }, { fix: "Write `gradient-shape`", ops: [{ op: "move", from: "/classes/btn/gradient-direction", path: "/classes/btn/gradient-shape" }], safe: true }],
  ["a radial direction beside a shape is a repeat", (d) => { Object.assign(d.classes.btn, { "gradient-to": "accent", "gradient-shape": "conic", "gradient-direction": "radial" }); }, { fix: "Remove it, since `gradient-shape` is already set" }],
  ["a 600 character text is not echoed", (d) => { kid(d, 0).text = "x".repeat(600); }, { text: "this text is 600 characters", fix: "Shorten it to 128 characters" }],
];

let held = 0;
for (const [name, slip, want] of CASES) {
  const doc = base();
  slip(doc);
  const found = errorsOf(doc);
  const tell = `${name}: ${JSON.stringify(found.map((f) => `${f.rule}: ${f.message}. ${f.fix}`))}`;
  const hit = found.find((f) => (want.text ? f.message.includes(want.text) : true) && (want.fix ? f.fix.includes(want.fix) : true) && (want.rule ? f.rule === want.rule : true));
  assert.ok(hit, tell);
  for (const fault of shapeFaults(hit)) assert.fail(`${name}: ${fault}\n  ${hit.message}. ${hit.fix}`);
  if (want.ops) assert.deepEqual(hit.fix_ops, want.ops, name);
  if (want.noOps) assert.ok(!("fix_ops" in hit), `${name}: no operation without a replacement`);
  if ("safe" in want) {
    assert.ok(hit.fix_ops?.length, `${name}: a ready fix`);
    assert.equal(hit.fix_safe, want.safe, `${name}: safe`);
  }
  if (hit.fix_ops) {
    const fixed = applyOperations(doc, hit.fix_ops);
    assert.ok(fixed, `${name}: the operations apply`);
    assert.ok(!check(fixed, { state }).some((f) => f.message === hit.message), `${name}: the operations mend the finding`);
  }
  held++;
}

/* A unit the slot does not take is not mended by guessing a value outside the slot's own range. */
{
  const slot = (key, value) => { const doc = base(); kid(doc, 0)["transition-property"] = "opacity"; kid(doc, 0)[key] = value; return errorsOf(doc)[0]; };
  assert.doesNotMatch(slot("transition-duration", "20mm").message, /has a space/, "20mm is not 20 mm with a space");
  assert.ok(!slot("transition-duration", "20mm").fix_ops, "and gets no fix made up");
  assert.ok(!slot("transition-duration", "0.0001s").fix_ops?.some((op) => op.value === 0), "a duration the slot refuses is not offered");
  assert.ok(!slot("transition-duration", 0.0004).fix_ops, "nor from a number that rounds to zero");
  const gap = base();
  gap.root.gap = "2s";
  assert.match(errorsOf(gap)[0].message, /"2s" is not a unit LumiLang reads/);
  assert.ok(!errorsOf(gap)[0].fix_ops, "seconds mean something only to a duration");
  const both = base();
  Object.assign(kid(both, 0), { textAlign: "start", "text-align": "end" });
  assert.match(errorsOf(both)[0].fix, /Remove it, since `text-align` is already set/);
}

// --- spelling alone does not guess from far away ------------------------------------------------

assert.equal(nearest("txet", ["text", "type"]), "text", "a swap of two letters is one edit");
assert.equal(nearest("gray", ["grass", "grey"]), "grey", "a near word is still offered");
assert.equal(nearest("gray", ["grass"]), null, "two edits on four letters: no guess");
assert.equal(nearest("hint", ["hit"]), "hit", "one edit is within reach, which is why the table speaks first");
assert.equal(nearest("line-height", ["min-height"]), "min-height", "two edits on eleven letters is within reach");
assert.equal(nearest("zzzzzzzz", ["accent", "muted"]), null);
assert.equal(kebabCase("fontSize"), "font-size");
assert.equal(kebabCase("border_radius"), "border-radius");
assert.equal(kebabCase("text-align"), "text-align");

/* The table answers before spelling: `hint` is two letters from `hit` and gets the table's word. */
{
  const doc = base();
  kid(doc, 0).hint = "x";
  assert.doesNotMatch(errorsOf(doc)[0].fix, /Did you mean/, "a table word is not guessed from spelling");
}

// --- a node refused for several names says them once -------------------------------------------

{
  const { groupUnknownNames } = await import("./lumilangcheck.js");
  const doc = base();
  Object.assign(kid(doc, 0), { flex: 1, margin_x: "2mm", z_index: 3 });
  const grouped = groupUnknownNames(errorsOf(doc));
  assert.equal(grouped.length, 1, "one refusal for the node");
  assert.match(grouped[0].message, /`flex`, `margin_x`, `z_index` are not properties of a label/);
  for (const name of ["flex", "margin_x", "z_index"]) assert.ok(grouped[0].fix.includes(`${name}: `), `${name} has its equivalent`);
  assert.deepEqual(grouped[0].data.names, ["flex", "margin_x", "z_index"]);
  assert.ok(!grouped[0].fix_ops, "no operation for names that only have words");
  const paint = base();
  Object.assign(kid(paint, 0), { "background-color": "accent", color: "fg" });
  assert.equal(errorsOf(paint).length, 0, "paint written on a node is accepted: the checker reads it as the node's style");
  const top = base();
  Object.assign(top, { foo: 1, bar: 2 });
  assert.equal(groupUnknownNames(errorsOf(top)).length, 1, "two unknown document keys are one refusal");
  assert.equal(errorsOf(doc).length, 3, "check() still marks each key");
}

// --- the theme's own words are the theme's ------------------------------------------------------

for (const word of ["red", "gray", "primary"]) assert.ok(!themeContract.tokens[word], `${word} is not a token`);

{
  /* an unknown type is checked as the kind it names, so its other slips show in the same run */
  const doc = { lumilang: 1, id: "u", root: { type: "column", padding: "10px", children: [{ type: "div", fontSize: 3, onClick: "a" }] } };
  const where = errorsOf(doc).map((f) => f.where);
  for (const at of ["root/type", "root/padding", "root/0/type", "root/0/fontSize", "root/0/onClick"]) assert.ok(where.includes(at), `${at} is reported beside the unknown type: ${where}`);
  const onClick = errorsOf(doc).find((f) => f.where === "root/0/onClick");
  assert.ok(!/already set/.test(onClick.fix), `a stand-in names no key as set twice: ${onClick.fix}`);
}
{
  /* a repeat's child that reads its index by another name is told the name */
  const dots = (cls, extra = {}) => ({ lumilang: 1, id: "r", classes: { dot: {}, lit: {} }, root: { type: "row", children: [{ type: "repeat", count: 5, ...extra, children: [{ type: "box", width: 5, height: 5, class: ["dot", cls] }] }] } });
  const told = (doc) => check(doc, { state: { page: 1 } }).filter((f) => f.severity === "error").map((f) => f.fix).join(" | ");
  for (const doc of [dots("{index == page ? 'lit' : ''}"), dots("{.index == page ? 'lit' : ''}"), dots("{i == page ? 'lit' : ''}", { as: "i" })]) assert.ok(/index as `i`, 0 first/.test(told(doc)), `the repeat index is named: ${told(doc)}`);
}
console.log(`test_words: ok, ${held} refusals held`);

// --- planted slips ------------------------------------------------------------------------------

/* One source edit each, in a copy of the package: the test must go red, or the gate it plants a slip in is not held. */
const SLIPS = [
  ["lumilangwords.js", "const entry = entryFor(section, key);\n  const tabled", "const entry = null;\n  const tabled", "the table is never asked about a key"],
  ["lumilangwords.js", "return best !== null && bestDistance <= reach(word)", "return best !== null && bestDistance <= 9", "spelling guesses from any distance"],
  ["lumilangwords.js", "if (spelled !== key && valid.has(spelled)) return", "if (false) return", "snake and camel keys are not mended"],
  ["lumilangwords.js", "if (owners.length && owners.length <= 4) return { fix: `Set", "if (false) return { fix: `Set", "a key another node kind takes is moved into style"],
  ["lumilangwords.js", "fix: `Write ${whole}, or a millimetre", "fix: `Write ${whole + 1}, or a millimetre", "a px fix names the wrong number"],
  ["lumilangwords.js", "safe: Number.isInteger(amount) && amount >= 0", "safe: true", "a fractional px fix is applied unasked"],
  ["lumilangwords.js", "if (unit === \"%\" && !sizeKey)", "if (false)", "a radius is offered a percent"],
  ["lumilangwords.js", "safe: near === rounded", "safe: true", "a percent past the whole is cut to 100% unasked"],
  ["lumilangwords.js", "if (!(rounded > 0)) return", "if (false) return", "no percent is offered the smallest one"],
  ["schemacheck.js", "if (p.not?.pattern && typeof val === \"string\" && pattern(p.not.pattern).test(val)) return", "if (false) return", "a value the schema rules out with `not` is let through"],
  ["lumilangwords.js", "return has(holder.node, key) ? alreadySet(key) :", "return", "a key inside a binding moves onto a node that has it"],
  ["lumilangwords.js", "if (patch.moveOut) return", "if (false) return", "a key inside a binding gets no ready fix"],
  ["lumilangwords.js", "if (entry?.renameKey) {", "if (false) {", "a radial direction is not renamed to a shape"],
  ["lumilangwords.js", "has(parent, entry.renameKey) ?", "false ?", "a shape already set is overwritten"],
  ["schemacheck.js", "...(meta ?? data ? { meta: meta ?? data } : {})", "", "no error is explained"],
  ["schemacheck.js", ": standIn(node, components);", ": null;", "an unknown type hides every other slip in its node"],
  ["lumilangcheck.js", "if (node.type === \"repeat\") for (const name of [\"i\", \"total\"]) active.set(name, null);", "", "a repeat's child is not told its index"],
  ["lumilangcheck.js", "...(fixOps ? { fix_ops: fixOps, fix_safe: fixSafe } : {})", "", "a schema refusal carries no ready fix"],
  ["lumilangwords.js", "return key === \"value\"\n      ?", "return false\n      ?", "a value is told to be an expression"],
  ["data.browser.js", "import writtenWords from \"./written-words.json\";\n", "", "the bundler lacks the words table"],
  ["lumilangwords.js", "return /\\s/.test(text.trim()) ? {", "return true ? {", "20mm is called a spacing fault"],
  ["lumilangwords.js", "if (patch.replace !== undefined) return [{ op: \"replace\"", "if (\"replace\" in patch) return [{ op: \"replace\"", "a fix with no value is sent as a replace"],
  ["lumilangwords.js", "&& slot?.unit === \"milliseconds\") {", ") {", "seconds mend a gap"],
  ["lumilangcheck.js", "(f.path.includes(\"/\") ? f.path.slice(0, f.path.lastIndexOf(\"/\")) : \"\")", "f.path.slice(0, f.path.lastIndexOf(\"/\"))", "top-level names group by a cut-off path"],
];
if (process.argv.includes("--mutants")) await runSlips("test_words.mjs", SLIPS);
