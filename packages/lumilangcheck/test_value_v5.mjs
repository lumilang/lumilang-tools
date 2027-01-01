/* Value strings (FMT-29, V5.1): the engine's corpus through fvalue.js, what stops a brace compiling and the number it names,
 * the owner's `!` and `has`, how a document's values are read by the checks that follow, the object forms refused (with `$` kept
 * where a key is written), the language a board's `inline_values` picks, and a document `script` refused.
 * `node packages/lumilangcheck/test_value_v5.mjs` */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as lumilangcheck from "./lumilangcheck.js";
import { check } from "./lumilangcheck.js";
import { checkLibrary } from "./libcheck.js";
import { VALUE_LIMITS, asNumber, compileValue, evalValue, textBytesOf } from "./fvalue.js";
import { runCorpus } from "./valuecorpus.js";
import { lowerValues, oldValueForms } from "./valuesyntax.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const corpus = JSON.parse(readFileSync(join(HERE, "fixtures", "value_corpus.json"), "utf8"));
let n = 0;
const ok = (cond, what) => { assert.ok(cond, what); n++; };
const same = (got, want, what) => { assert.deepEqual(got, want, what); n++; };

// --- the engine's corpus ---------------------------------------------------------------------------------
const ran = runCorpus(corpus);
same(ran.failed, [], "every case of the engine's corpus gives the engine's verdict, keys and refusal");
ok(ran.ran === corpus.cases.length && ran.ran >= 508, `the corpus ran ${ran.ran} cases`);
const probe = JSON.parse(readFileSync(join(HERE, "fixtures", "value_probe.json"), "utf8"));
const probed = runCorpus(probe);
same(probed.failed, [], "so does every probe case, recorded from the engine's own compiler");
ok(probed.ran >= 500, `the probe ran ${probed.ran} cases`);

/** What a value string gives, as a label shows it. */
const shown = (src, state = {}, ctx = {}) => {
  const c = compileValue(src);
  assert.equal(c.kind, "ok", `${src} compiles: ${c.error?.what}`);
  return evalValue(c, { lookup: (k) => state[k], ...ctx }).show();
};
const refused = (src) => { const c = compileValue(src); assert.equal(c.kind, "refused", `${src} is refused`); return c.error; };

// --- what stops a brace compiling: the code, the place, the number ------------------------------------------
const placed = (src, code, at, what) => { const e = refused(src); same([e.code, e.at], [code, at], what ?? `${src} -> ${code} at ${at}`); return e; };
placed("a { b", "value-unclosed", 2);
placed("{level +}", "value-end", 8);
placed("Temp {level", "value-unclosed", 5);
placed("{}", "value-empty", 0);
placed("{level level}", "value-trailing", 7);
placed("{nofn(1)}", "value-function", 1);
placed("{min(1)}", "value-arity", 1);
placed("{min(1, 2}", "value-paren", 4);
placed("{5.}", "value-number", 1);
placed("{5cm}", "value-unit", 2);
placed("{'abc}", "value-quote", 1);
placed("{level > 5 ? 'a'}", "value-ternary", 11);
placed("{'a{'b{'c{'d{'e{level}'}'}'}'}'}", "value-nest", 13);
placed(`{${"a".repeat(64)}}`, "value-name-length", 1);
same(compileValue(`{${"a".repeat(63)}}`).kind, "ok", "a key a value reads takes 63 characters, the engine's VP_NAME_LEN");
same(refused("{a1 + a2 + a3 + a4 + a5 + a6 + a7 + a8 + a9}").number, 9, "nine keys: the number is 9");
same(refused(`{'${"x".repeat(254)}'}`).number, 258, "a source past 255 bytes names its length");
same(refused(`${"é".repeat(130)}{level}`).number, 267, "a source's length is in bytes");
same(refused(`{x${"?1:2".repeat(24)}}`).code, "value-stack", "24 ?: pairs need a stack past 48");
same(compileValue(`{x${"?1:2".repeat(23)}}`).kind, "ok", "23 fit");
same(refused(`{(((((((((1)))))))))}`).code, "value-depth", "nine brackets nest past 8");
const long = `${"x".repeat(246)}{temp}`;
same(refused(long).code, "value-program", "a program past 255 bytes");
ok(refused(long).number > 255, "and names its size");
same(compileValue("{'a{level}b{home}c{people}d{t}e{vol}f{open}g{home}h{level}i{w}j{row}k{xp}l{X}m{X6}}'}").code ?? "ok", "ok", "templates are counted as the engine counts them");
same(Object.keys(VALUE_LIMITS).sort(), ["depth", "names", "nameLength", "nest", "padMax", "prefixes", "program", "room", "source", "stack", "texts", "uptimeWrap"].sort(), "the limits are the engine's");
// a key twice is one key; the text of a program is the engine's byte count
same(compileValue("{a + a + a + a + a + a + a + a + a + a}").kind, "ok", "ten reads of one key are one key");
same(compileValue("Temp {temp} °C").size, 21, "a program is counted in bytes: a run's text is in it, a key is 2");

// --- the owner's additions ---------------------------------------------------------------------------------
same(shown("{!open}", { open: 0 }), "1", "`!` of zero");
same(shown("{!level}", { level: 7 }), "0", "`!` of a number");
same(shown("{!mode ? 'a' : 'b'}", { mode: "" }), "a", "`!` of an empty text");
same(shown("{!(level > 5)}", { level: 3 }), "1", "`!` of a compare");
same(shown("{-!open}", { open: 0 }), "-1", "unary operators nest, the nearest first");
same(shown("{!open == 1}", { open: 0 }), "1", "`!` binds tighter than `==`");
same(shown("{has(level)}", { level: 0 }), "1", "`has` is true for a key at zero");
same(shown("{has(nokey)}", {}), "0", "`has` is false for an absent key");
same(shown("{has(.name) ? .name : 'none'}", {}), "none", "`has` guards a read");
same(evalValue(compileValue("{has(nokey)}"), { lookup: () => undefined }).missing, false, "`has` alone does not make a key missing");
same(refused("{has(1)}").code, "value-has", "`has` takes a key");
same(refused("{has(a, b)}").code, "value-paren", "and only one");
same(compileValue("{has(a) + a}").names, ["a"], "`has` and a read of one key are one key");
same(shown("{a != b}", { a: 1, b: 2 }), "1", "`!=` is no prefix");

// --- numbers and texts as the label and the slots take them --------------------------------------------------
same(shown("{fixed(temp, 1)}", { temp: 21.54 }), "21.5", "fixed: a number as a label shows it");
same(shown("{pad(level, 3)}", { level: 7 }), "007", "pad");
same(asNumber(evalValue(compileValue("{mode}"), { lookup: () => "heat" })), 1, "a text in a number slot is 1 when it is not empty");
same(asNumber(evalValue(compileValue("{mode}"), { lookup: () => "" })), 0, "and 0 when it is empty");
same(shown("{i * 30deg}", {}, { i: 2 }), "60", "deg adds nothing");
same(shown("{w * 1mm}", { w: 10 }), "40", "an mm literal is the board's pixels");
same(shown("{w * 1mm}", { w: 10 }, { pxPerMm: 6 }), "60", "(the board's, so a board says it)");
same(shown("{g.uptime / 1000}", {}, { tick: 5000 }), "5", "g.uptime");
ok(compileValue("{g.uptime}").tick && !compileValue("{level}").tick, "a value that reads the clock says so");
same(shown("{1 / 0}"), "0", "a division by zero is 0");
same(shown("{map(5, 0, 10, 0, 100)}"), "50", "map");
same(shown("{wrap(-1, 60)}"), "59", "wrap is never negative");
same(shown("{clamp(15, 0, 10)}"), "10", "clamp");
same(shown("{round(2.5)}{floor(-0.5)}{ceil(0.2)}"), "3-11", "round, floor and ceil");
same(shown("{min(3, 4)} {max(3, 4)} {abs(-3)} {sign(-3)} {sqrt(16)}"), "3 4 3 -1 4", "the rest of the exact functions");
// the float32 arithmetic (FMT-30): single precision, a number shows at 7 significant digits and then half away from zero; each line is what the engine's own evaluator gives
same(shown("{100000000 * 1000000000}"), "99999998430674944", "a number is the float itself, past 7 digits too");
same(shown("{-100000000 * 1000000000}"), "-99999998430674944", "and a negative one");
same(shown("{340282346638528859811704183484516925440 * 2}"), "340282346638528859811704183484516925440", "a result past 3.4028235e38 is held there");
same(shown("{-340282346638528859811704183484516925440 * 2}"), "-340282346638528859811704183484516925440", "and below it");
same(shown("{1000000}"), "1000000", "a literal past the Q16 range is exact");
same(shown("{200 * 200}"), "40000", "a product past it too");
same(shown("{200 * 100 + 0.5}"), "20000.5", "a half is exact");
same(shown("{16777216 + 1}"), "16777216", "an integer past 2^24 rounds to the float");
same(shown("{1 / 3}"), "0.3333", "up to 4 decimals, trailing zeros dropped");
same(shown("{0.1 + 0.2}"), "0.3", "0.1 + 0.2 in single precision");
same(shown("{12345.6}"), "12345.6", "a float shows at 7 significant digits first: 12345.6, not its 12345.599609");
same(shown("{fixed(2.675, 2)}"), "2.68", "then half away from zero at its decimals: fixed(2.675, 2) shows 2.68");
same(shown("{fixed(0.1 + 0.2, 6)}"), "0.300000", "fixed up to 6 decimals, zeros kept");
same(shown("{0.00001234}"), "0", "under 4 decimals it is 0");
same(shown("{-0.00001}"), "0", "a negative one too, without a sign");
same(shown("{1 / 0}") + shown("{5 % 0}") + shown("{log10(0)}") + shown("{sqrt(-4)}"), "0000", "a division by zero, a remainder by zero, a log of 0 and a root of a negative are 0, never NaN");
same(shown("{sqrt(2)} {sin(30)} {cos(60)} {tan(45)} {asin(0.5)} {atan2(1, 1)} {pow(2, 10)} {pow(2, 0.5)} {log10(1000)} {hypot(3, 4)}"), "1.4142 0.5 0.5 1 30 45 1024 1.4142 3 5", "the functions that were approximate in Q16 are the engine's integer kernels now");
same(shown("{g.uptime % 7000}", {}, { tick: 15121000 }), "1000", "g.uptime wraps at 15120000 ms");
same(shown("{4mm} {25.4mm} {50%}"), "17 102 0.5", "mm, and a percent as a fraction");
// a literal is its float's top bytes: 1.5 (0x3FC00000) takes 2, 0 takes none, a long one all 4
same([compileValue("{0}").size, compileValue("{1.5}").size, compileValue("{0.1}").size, compileValue("{16777216}").size], [2, 4, 6, 4], "a literal's program bytes are its float32's non-zero top bytes");

// --- lowerValues, as a caller of one check reads it ----------------------------------------------------------------
{
  const written = { lumilang: 1, id: "t", root: { type: "label", id: "a", text: "Temp {temp} C", hidden: "{level > 5}" } };
  same(lumilangcheck.lowerValues, lowerValues, "lumilangcheck exports the one lowerValues");
  const low = lumilangcheck.lowerValues(written, { temp: 1, level: 1 });
  same(Object.keys(low).sort(), ["alias", "changed", "doc", "problems", "spans", "textReads", "warnings"], "it answers {doc, problems, warnings, changed, spans, alias, textReads}");
  same(low.doc.root.hidden, { expr: "level > 5" }, "a value string is its wire form in `doc`");
  same(low.changed, ["/root/text", "/root/hidden"], "and the places lowered are listed");
  same(written.root.hidden, "{level > 5}", "the document passed is not changed");
  const plain = { lumilang: 1, id: "t", root: { type: "label", id: "a", text: "x" } };
  ok(lumilangcheck.lowerValues(plain).doc === plain, "a document without a value string comes back as the same object");
}

// --- what lowering keeps for the rules that read a class and a size ----------------------------------------------------
{
  const cls = "c {round(hr) == 3 ? 'on' : ''}";
  const scrub = { type: "box", id: "s", width: "40mm", height: "8mm", drag: { x: { set: "hr", min: 0, max: 100, step: 1 } } };
  const drag = (node) => check({ lumilang: 1, id: "t", classes: { c: {}, on: {} }, root: { type: "col", children: [scrub, node] } }, { state: { hr: 1 } })
    .filter((f) => f.rule === "drag" && /^`class` reads 'hr', which a drag writes/.test(f.message));
  same(drag({ type: "box", class: cls }).length, 1, "a class template that reads a key a finger writes is warned: the drag rule sees `hr`");
  same(drag({ type: "box", class: ["c", "{hr > 1 ? 'on' : ''}"] }).length, 1, "a pick in a list, as before");
  same(drag({ type: "shapes", children: [{ type: "box", class: cls, at: [50, 50], width: 4, height: 4 }] }).length, 0, "inside shapes a picked class patches: no warning");
  same(drag({ type: "box", class: "c {other}" }).length, 0, "another key is not warned");
  const lowered = (node, state = { hr: 1, mode: "heat" }) => lumilangcheck.lowerValues({ lumilang: 1, id: "t", root: { type: "col", children: [node] } }, state).doc.root.children[0].class;
  same(lowered({ type: "box", class: cls }), { expr: "hr" }, "the lowered class keeps the keys it reads, a condition with no branch");
  same(lowered({ type: "box", class: "c {1 + 1}" }), undefined, "a class that reads nothing is no condition");
  same(lowered({ type: "box", class: "{mode}" }), undefined, "nor is a key the state says is text");
  same(lowered({ type: "box", class: "{hr > 1 ? 'a' : 'b'}" }), { expr: "hr", then: "a", else: "b" }, "a pick is unchanged");

  const size = (width) => check({ lumilang: 1, id: "s", root: { type: "box", width: 100, height: 100, children: [{ type: "box", width, height: 20 }] } }, { state: { level: 1 } }).filter((f) => f.severity === "error");
  const inside = size("{max(level * 1%, 2mm)}");
  same(inside.length, 1, "a percent inside a function in a bound width is refused");
  ok(/^`1%` is inside a function in a `width` expression/.test(inside[0].message), inside[0].message);
  same(size("{min(max(level, 1), 5) * 2%}"), [], "a percent beside the function is the parent's");
  same(size("{level * 1% + 2mm}"), [], "and beside a unit");
  same(size("{abs(level) * 3%}"), [], "the function's own argument holds none");
  same(size("{clamp(level, 0, 3%)}").length, 1, "any call, any argument");
  const wire = (width) => lumilangcheck.lowerValues({ lumilang: 1, id: "s", root: { type: "box", width, height: 20 } }, { level: 1 }).doc.root.width;
  same([wire("{max(level * 1%, 2mm)}"), wire("{level * 1%}")], [{ expr: "level + abs(1%) + 2mm" }, { expr: "level + 1%" }], "the call is kept around the percent in it, and only there");
}

// --- the value in a document, as the checks that follow read it -----------------------------------------------
const wrap = (node, extra = {}) => ({ lumilang: 1, id: "t", ...extra, root: { type: "col", width: "fill", height: "fill", children: [node] } });
const state = { temp: 21.5, mode: "heat", level: 7, on: 1, open: 0, home: 3, people: 4 };
const found = (doc, opts = { state }) => check(doc, opts).filter((f) => f.severity !== "info");
const errors = (doc, opts) => found(doc, opts).filter((f) => f.severity === "error");
const label = (text) => wrap({ type: "label", id: "a", text });
same(errors(label("Temp {fixed(temp, 1)} °C, {home} of {people}")), [], "a template reads its keys");
same(errors(label("{mode == 'heat' ? 'On' : 'Off'}")), [], "a text key compared with a text is no number read");
same(errors(wrap({ type: "box", id: "a", width: 10, height: 10, hidden: "{mode == 'heat'}" })), [], "a flag compared with a text");
same(errors(wrap({ type: "box", id: "a", width: "{level * 4px}", height: "{level * 1mm}" })), [], "sizes in px and mm");
same(errors(wrap({ type: "bar", id: "b", width: 40, height: 6, value: "{level}" })), [], "a bar reads a value in braces");
same(errors(wrap({ type: "bar", id: "b", width: 40, height: 6, value: { $: "level", min: 0, max: 10 } })), [], "a range stays in the old form that carries it");
same(errors(wrap({ type: "arc", id: "r", width: 40, height: 40, value: { expr: "level * 2", min: 0, max: 20 } })), [], "an `expr` with a range too: no value string holds one yet");
same(errors(wrap({ type: "bar", id: "b", width: 40, height: 6, value: "{level}", min: 0, max: 10 })).map((f) => f.rule), ["schema", "schema"], "a range on the node is not read");
const undeclared = errors(label("Temp {nokey} °C"));
same(undeclared.map((f) => f.rule), ["binding"], "a key the state lacks is refused");
same(undeclared[0].token, { at: 6, end: 11 }, "at the key, inside the string");
const kind = errors(wrap({ type: "box", id: "a", width: "{mode * 2}", height: 10 }));
same([kind[0].rule, kind[0].token], ["state-kind", { at: 1, end: 5 }], "a text key in arithmetic: the key, in the string");
same(errors(wrap({ type: "box", id: "a", width: "{i * 4px}", height: 10 })).length, 1, "`i` outside a repeat reads nothing that moves");
same(errors(wrap({ type: "box", id: "a", width: 10, height: 10, class: ["c1", "{level > 3 ? 'lit' : 'dim'}"] }, { classes: { c1: { "background-color": "accent" }, lit: { "border-width": 1 }, dim: { "border-width": 2 } } })), [], "a class picked by a value");
same(errors(wrap({ type: "box", id: "a", width: 10, height: 10 }, { classes: { c: { "background-color": "accent", while: [{ state: "{open == 1}", "background-color": "warn" }, { state: "pressed", "background-color": "accent" }] } } })).filter((f) => f.rule !== "schema" || !/warn|colour/.test(f.message)), [], "a look's `while` condition is a value string, a state is a name");
// the value strings that do not compile are the only findings, each at its string
const broken = found(wrap({ type: "label", id: "a", text: "Temp {level" }));
same(broken.map((f) => [f.rule, f.severity, f.token]), [["value-unclosed", "error", { at: 5, end: 6 }]], "a brace that does not compile is an error naming the place");
same(found(label("{a1 + a2 + a3 + a4 + a5 + a6 + a7 + a8 + a9}"), {}).map((f) => [f.rule, f.data.number]), [["value-names", 9]], "a value past the keys it may read: the number");
ok(found(label("{a1 + a2 + a3 + a4 + a5 + a6 + a7 + a8 + a9}"), {})[0].message.includes("9"), "is in the message");

// --- `$` and the object forms --------------------------------------------------------------------------------
const old = (node, extra) => errors(wrap(node, extra)).filter((f) => f.rule === "old-value-form");
const SHARED = "this value is an object or a list: the panel reads a value as one string, with its expression in braces";
same(old({ type: "label", id: "a", text: { $: "temp" } }).map((f) => f.message), [SHARED], "`$` in a reading place is refused, with the one message");
same(old({ type: "box", id: "a", width: { expr: "level * 2" }, height: 10 }).map((f) => f.message), [SHARED], "`expr` too");
same(old({ type: "box", id: "a", width: 10, height: 10, hidden: { $: "open", eq: 0 } }).length, 1, "a compare");
same(old({ type: "label", id: "a", text: { $: "on", eq: 1, then: "On", else: "Off" } }).length, 1, "a pick");
same(old({ type: "label", id: "a", text: { $: "temp", step: 0.1 } }).length, 1, "a value with options");
same(old({ type: "label", id: "a", text: ["Temp ", { $: "temp" }] }).length, 1, "a text list");
same(old({ type: "label", id: "a", text: { value: "{temp}", step: 0.1 } }).length, 1, "an options object");
same(old({ type: "box", id: "a", width: 10, height: 10, class: [{ $: "on", eq: 1, then: "lit" }] }, { classes: { lit: { "border-width": 1 } } }).length, 1, "a conditional class");
same(old({ type: "slider", id: "s", width: 60, height: 8, value: { $: "level" } }).length, 0, "`$` stays on a slider's value");
same(old({ type: "toggle", id: "s", width: 12, height: 7, value: { $: "on" } }).length, 0, "and a toggle's");
same(old({ type: "image", id: "p", width: 8, height: 8, src: { $: "mode" } }).length, 0, "and an image's `src`");
same(old({ type: "box", id: "a", width: 20, height: 20, drag: { angle: { set: "level", min: 0, max: 10 } } }).length, 0, "a drag names the key it writes, no `$`");
same(old({ type: "slider", id: "s", width: 60, height: 8, value: { expr: "level" } }).length, 1, "but `expr` there is the old form");
same(old({ type: "bar", id: "s", width: 60, height: 8, value: { $: "level" } }).length, 0, "and any node's `value`, as the migrator leaves it");
same(old({ type: "box", id: "s", width: { $: "level" }, height: 8 }).length, 1, "but `$` in a size reads, so it is refused");
same(old({ type: "image", id: "p", width: 8, height: 8, src: { $: "mode", eq: 1, then: "a", else: "b" } }).length, 1, "a pick under `src` is refused: the panel keeps only a plain `$` there");
same(old({ type: "bar", id: "s", width: 60, height: 8, value: { $: "level", eq: 1 } }).length, 1, "a compare under `value` is refused");
same(old({ type: "toggle", id: "s", width: 12, height: 7, checked: { $: "on", eq: 1 } }).length, 1, "and under `checked`");
same(old({ type: "bar", id: "s", width: 60, height: 8, value: { $: "level", min: 0, max: 9, eq: 1 } }).length, 1, "a compare is refused beside min and max too");
same(old({ type: "bar", id: "s", width: 60, height: 8, value: { $: "level", min: 0, max: 9 } }).length, 0, "while min and max alone stay");
same(old({ type: "box", id: "s", width: { $: "level", min: 1, max: 9 }, height: 8 }).length, 0, "an old form that carries `min`, `max` or `ease` stays");
same(old({ type: "box", id: "s", width: 5, height: 8, on: { change: { $: "level", emit: "moved" } } }).length, 0, "a watched `change` names what it watches");
same(oldValueForms({ root: { type: "label", text: ["a", "b"], children: [] } }).map((x) => x.kind), ["list"], "a list under `text` says what it is");
same(errors(wrap({ type: "slider", id: "s", width: 60, height: 8, value: "{level}" })), [], "a slider read by a brace reads and writes no key");
same(oldValueForms({ id: "x", title: { $: "k" } }), [], "what is no node or look is not a value");

// --- a refusal says what the author wrote wrong, wherever in the expression it stands --------------------------------------
const refusal = (v) => compileValue(v, {}).error ?? null;
same(refusal("{fixed(temp 1)}").fix, "Separate the arguments with a comma: fixed(a, b)", "two values side by side in a call want a comma");
same(refusal("{map(a b c d e)}").fix, "Separate the arguments with a comma: map(a, b, c, d, e)", "named for every argument");
for (const v of ["{fixed(temp}", "{fixed(temp"]) ok(!/comma/.test(refusal(v).fix), `a call cut short is no missing comma: ${v}`);
for (const v of ["{a and b}", "{max(a and b, 1)}", "{(a and b)}", "{a or b ? 1 : 2}"]) same(refusal(v).code, "value-logic", `\`and\`, \`or\`, \`not\` are named wherever they stand: ${v}`);
same([refusal("{level %").code, refusal("{level %").at], ["value-unclosed", 0], "a brace never closed is marked on the brace");

// --- how a string is lowered ---------------------------------------------------------------------------------
const lowered = (node, st = state) => lowerValues(wrap(node), st).doc.root.children[0];
same(lowered({ type: "label", id: "a", text: "{temp}" }).text, { $: "temp" }, "a lone key is a key");
same(lowered({ type: "label", id: "a", text: "Temp {temp} {mode}" }).text.at(-1), { expr: "temp" }, "a template reads its keys as one part, a text key by the state not among them");
same(lowered({ type: "box", id: "a", width: "{level * 2 + on}", height: 10 }).width, { expr: "level + on" }, "an expression is its names");
same(lowered({ type: "box", id: "a", width: 10, height: 10, class: "{level > 3 ? 'lit' : 'dim'}" }).class, { expr: "level", then: "lit", else: "dim" }, "a pick is its condition and its branches");
same(lowered({ type: "box", id: "a", width: 10, height: 10, hidden: "{mode == 'heat'}" }).hidden, { expr: "0" }, "a text key compared is read as text");
same(lowered({ type: "slider", id: "s", width: 60, height: 8, value: "{level}" }).value, { $: "level" }, "a lone key beside a slider is that key, as the engine's binding_key() reads it");
same(errors(wrap({ type: "toggle", id: "t", value: "{on}" })), [], "and a toggle's value of one key is accepted");

// --- a text lowers to the size the panel holds it at: its bytes, 64 a key, 20 any other expression, at most 129, one brace alone 64 ------------------
for (const [text, bytes] of [["{temp}", 64], ["Temp {temp} \u00b0C", 1 + 5 + 64 + 6 + 1], ["Temp {fixed(temp, 1)} C", 28], ["{temp + 1}", 64], ["Batt {level * 10}%", 1 + 5 + 20 + 1], ["{temp}{mode}", 129], ["{mode == 'heat' ? 'On' : 'Off'}", 64], ["a {mode == 'heat' ? 'On' : 'Off'} b", 1 + 2 + 20 + 2],
  ["{ level }", 64], ["{i} of {total}", 129], ["{has(temp)} ok", 1 + 20 + 3], ["no braces", 10], ["\\{literal}", 66]]) {
  same([text, textBytesOf(text)], [text, bytes], `'${text}' is held at ${bytes} bytes`);
}

// --- g.uptime is milliseconds modulo 15,120,000 (4 h 12 min = 2^7 * 3^3 * 5^4 * 7): a period that does not divide it jumps where the clock wraps (a warning) ----------------------------------
const periods = (node) => check(wrap(node), { state }).filter((f) => f.rule === "uptime-period").map((f) => f.message.match(/every (\S+) ms/)[1]);
const dot = (extra) => ({ type: "polygon", id: "p", width: 20, height: 20, points: [[0, 0], [10, 0], [0, 10]], ...extra });
const trace = (x) => ({ type: "line", id: "l", width: 40, height: 20, points: [[0, 0], { x, y: 5 }] });
same(periods(trace("{g.uptime % 11000 / 110}")), ["11000"], "g.uptime % C: the period is C");
same(periods(trace("{g.uptime % 6000 / 60}")), [], "a period that divides the wrap says nothing");
same(periods(trace("{g.uptime % 7000 / 70}")), [], "7000 divides it too, as 30000 did not allow");
same(periods(trace("{g.uptime % 30000 / 300}")), [], "and a 30 s period");
same(periods(trace("{floor(g.uptime / 400) % 11}")), ["4400"], "floor(g.uptime / A) % B: A * B");
same(periods(trace("{(g.uptime / 400) % 11}")), ["4400"], "without the floor too");
same(periods(trace("{floor(g.uptime / 250) % 8}")), [], "250 * 8 = 2000 divides it");
same(periods(trace("{wrap(g.uptime, 11000)}")), ["11000"], "wrap(g.uptime, C) is a modulus");
same(periods(trace("{g.uptime % 0.11}")), ["0.11"], "a decimal literal is read exactly");
same(periods(trace("{g.uptime % 2.5}")), [], "2.5 divides it six million times");
same(periods(trace("{g.uptime % w}")), [], "a period that is no literal is not judged");
same(periods(dot({ rotate: "{g.uptime / 11}" })), ["3960"], "a linear angle: 360 / k");
same(periods(dot({ rotate: "{g.uptime * 0.0003}" })), ["1200000"], "a turn in 20 minutes does not divide 4 h 12 min");
same(periods(dot({ rotate: "{g.uptime * 0.05}" })), [], "7200 ms divides it: the turn is whole");
same(periods(dot({ rotate: "{g.uptime * 0.06}" })), [], "6000 ms divides it");
same(periods(dot({ rotate: "{(g.uptime % 6000) * 0.06}" })), [], "a turn that is wrapped to a period that divides is whole");
same(periods(trace("{50 + 40 * sin(g.uptime / 11)}")), ["3960"], "an angle inside sin, cos or tan");
same(periods(trace("{50 + 40 * sin(g.uptime * 0.036)}")), [], "10000 ms divides it");
same(check(wrap(dot({ rotate: "{g.uptime / 11}" })), { state }).find((f) => f.rule === "uptime-period").severity, "warning", "it is a warning");
same(VALUE_LIMITS.uptimeWrap % 30000 === 0 && VALUE_LIMITS.uptimeWrap % 1440 === 0 && VALUE_LIMITS.uptimeWrap % 7000 === 0 && VALUE_LIMITS.uptimeWrap < 2 ** 24, true, "the wrap is a multiple of 30000, 1440 and 7000 and exact in a float32");

// --- what the engine leaves as written: a range or an ease beside a `$` or an `expr`, in a write-back place and in a read ---------
const kept = (node) => errors(wrap(node)).map((f) => f.rule);
same(kept({ type: "slider", id: "s", width: 60, height: 8, value: { $: "level", min: 0, max: 10 } }), [], "a slider's value keeps its range");
same(kept({ type: "arc", id: "r", width: 40, height: 40, value: { $: "level", min: 0, max: 10 } }), [], "an arc's too");
same(kept({ type: "label", id: "a", width: 60, text: { $: "level", min: 0, max: 99 } }), [], "a text keeps the range that holds its width");
same(kept({ type: "box", id: "a", width: { expr: "level * 2", ease: "follow" }, height: 8 }), [], "a size keeps its ease");
same(kept({ type: "polygon", id: "a", width: 10, height: 8, points: [[0, 0], [10, 0], [0, 10]], rotate: { expr: "level * 9", ease: "follow" } }), [], "and a rotation");
same(kept({ type: "box", id: "a", width: { $: "level" }, height: 8 }), ["old-value-form"], "a `$` with nothing kept in a read is refused");
const pressed = (checked) => errors(wrap({ type: "button", id: "t", width: 40, height: 20, checked }), { state: { on: 1, level: 3 } }).map((f) => f.rule);
same(pressed({ $: "on" }), [], "a checked that names its key keeps the `$`");
same(pressed({ $: "level", gt: 2 }), ["old-value-form"], "but a compare beside it is refused: the engine keeps no compare");
same(pressed({ expr: "level" }), ["old-value-form"], "an `expr` there is a read and is refused");
const bound = (binding, child = { type: "label", id: "t", width: 40, text: "{name}" }) => wrap({ type: "col", id: "l", width: "fill", height: "fill", children: [{ type: "repeat", count: 2, binding, children: [child] }] });
const boundState = { rows: [{ name: "a" }, { name: "b" }], level: 3 };
same(errors(bound({ name: { $: "rows" } }), { state: boundState }).map((f) => f.rule), [], "a repeat's binding keeps the `$` that names its array");
same(errors(bound({ name: { $: "rows" } }, { type: "box", id: "t", width: { $: "level" }, height: 8 }), { state: boundState }).map((f) => f.rule), ["old-value-form"], "a `$` beside it in a read is still refused");
same(errors(bound({ name: { expr: "level" } }), { state: boundState }).map((f) => f.rule).includes("old-value-form"), true, "an `expr` entry is a read and is refused");

// --- a list item's field and a global are names in a value, as they are in a key --------------------------------------------
const rows = (node, extra = {}) => wrap({ type: "col", id: "l", width: "fill", height: "fill", each: { $: "rows" }, children: [node] }, extra);
const listState = { rows: [{ name: "a", due: 1 }], "/night": 1, level: 3 };
const pick = { classes: { a: { "border-width": 1 }, b: { "border-width": 2 } } };
same(errors(rows({ type: "box", id: "r", width: 10, height: 6, class: "{.due == 1 ? 'a' : 'b'}" }, pick), { state: listState }), [], "a class picked by an item's field");
same(errors(rows({ type: "box", id: "r", width: 10, height: 6, hidden: "{.due == 0}" }), { state: listState }), [], "a flag over an item's field");
same(errors(rows({ type: "label", id: "n", width: 40, text: "{.name} ({.due * level})" }), { state: listState }), [], "a text of fields and keys");
same(errors(wrap({ type: "box", id: "r", width: 10, height: 6, hidden: "{.due == 0}" }), { state: listState }).map((f) => f.rule), ["binding"], "an item field outside a list reads nothing");
same(errors(wrap({ type: "box", id: "r", width: 10, height: 6, class: "{/night ? 'a' : 'b'}" }, pick), { state: listState }), [], "a global in a pick");
same(errors(rows({ type: "box", id: "r", width: 10, height: 6, class: "{.due == 1 ? 'a' : 'b'}" }, pick), { state: listState }).length, 0, "one pick on a field does not refuse the other values");

// --- one language, and a panel that does not announce it ------------------------------------------------------
const gate = (features) => check(label("{temp}"), { state, manifest: { lumilang: 1, types: ["col", "label"], features } }).filter((f) => f.message.includes("inline_values"));
same(gate(["mm"]).map((f) => [f.rule, f.severity, f.message]), [["capability", "error", "this panel does not announce `inline_values`: it would show every value in braces as written"]], "a panel without `inline_values` is refused, with its name");
same(gate(["mm", "inline_values"]), [], "one that announces it is not");
same(check(label("{temp}"), { state, manifest: { lumilang: 1, types: ["col", "label"] } }).filter((f) => f.message.includes("inline_values")), [], "a manifest that lists no features says nothing");
same(errors(label({ $: "temp" }), { state }).map((f) => f.rule), ["old-value-form"], "an old form is refused whatever the panel announces");

// --- a library's values ---------------------------------------------------------------------------------------
const lib = (root, extra = {}) => ({ lumilang: 1, lib: "vals", version: "1.0.0", export: ["tile"], components: { tile: { params: { name: "Kitchen" }, root, example: { instance: {} } } }, ...extra });
same(checkLibrary(lib({ type: "label", text: "{lit}" })).filter((f) => f.severity === "error"), [], "a library body holds values in braces");
const libOld = checkLibrary(lib({ type: "label", text: { $: "lit" } })).filter((f) => f.severity === "error");
same(libOld.map((f) => f.rule), ["old-value-form"], "its object forms are refused, once");
ok(libOld[0].where.startsWith("vals@1.0.0 "), "at the library");
same(checkLibrary(lib({ type: "label", text: "{lit" })).filter((f) => f.severity === "error").map((f) => f.rule), ["value-unclosed"], "and its braces must compile");

// --- a text key read inside a longer value is read ------------------------------------------------------------
const unread = (doc, st) => check(doc, { state: st }).filter((f) => f.message.includes("nothing reads")).map((f) => f.message.split("'")[1]);
const words = { viewer: "Ann" };
same(unread(label("{viewer} is watching."), words), [], "a text key inside a longer text");
same(unread(label("Code of {viewer}."), words), [], "and at its end");
same(unread(wrap({ type: "box", id: "a", width: 10, height: 10, hidden: "{viewer == ''}" }), words), [], "in a flag's compare");
same(unread(wrap({ type: "box", id: "a", width: 10, height: 10, class: ["{viewer == 'Ann' ? 'lit' : ''}"] }, { classes: { lit: { "border-width": 1 } } }), words), [], "in a class pick");
same(unread(wrap({ type: "box", id: "a", width: 10, height: 10, while: [{ state: "{viewer == 'Ann'}", opacity: 50 }] }), words), [], "in a `while` condition");
same(unread(wrap({ type: "label", id: "a", text: "Hi {viewer}" }, { shared: ["viewer"] }), words), [], "and a shared one is used");
same(unread(label("{viewer} is watching."), { viewer: "Ann", spare: "x" }), ["spare"], "a text nothing reads is still said");
const own = wrap({ type: "who", id: "w" }, { components: { who: { root: { type: "label", text: "{viewer} here" } } } });
same(unread(own, words), ["viewer"], "a component's body reads its instance's key, not the document's");

// --- a text picks between any number of texts ------------------------------------------------------------------
for (const source of ["{level == 1 ? 'A' : level == 2 ? 'B' : 'C'}", "{level == 1 ? 'A' : (level == 2 ? 'B' : 'C')}", "{level == 1 ? (on ? 'A' : 'B') : 'C'}", "{mode == 'a' ? 'A' : mode == 'b' ? 'B' : mode == 'c' ? 'C' : 'D'}"]) {
  same(errors(label(source)), [], `a chained pick in a label: ${source}`);
  same(errors(wrap({ type: "button", id: "a", text: source, width: 80, height: 40 })), [], `and on a button: ${source}`);
}
same(lowerValues(label("{on ? 'A' : 'B'}"), state).doc.root.children[0].text, { expr: "on", then: "A", else: "B" }, "a pick of two texts is still a pick");
const keyOnly = errors(wrap({ type: "toggle", id: "t", value: "{on == 1}" }));
same(keyOnly.map((f) => f.data?.code), ["bare-expr"], "a toggle takes a key, not a calculation");
ok(!/then|else|`\$`|expr/.test(`${keyOnly[0].message} ${keyOnly[0].fix}`), `and the refusal names no object form: ${keyOnly[0].message}. ${keyOnly[0].fix}`);

// --- a colour computed from the state ---------------------------------------------------------------------------
same(compileValue("{ramp(hour, 6, 'fg', 12, #6fb4e8)}").names, ["hour"], "a ramp reads its place");
same(evalValue(compileValue("{mix('fg', #ffffff, 0)}"), { token: (name) => (name === "fg" ? 0x102030 : 0) }).num, 0x102030, "a quoted token is its colour");
same(refused("{mix(#fff, #000000, 1)}").code, "value-color", "three digits are no colour");
same(refused("{ramp(hour, 6, #000000, 12)}").code, "value-arity", "a stop has a place and a colour");
same(refused("{ramp(hour, 12, #000000, 6, #ffffff)}").code, "value-ramp", "stops written as numbers rise");
same(compileValue("{ramp(hour, 6, #000000, 6, #ffffff, hour, #102030, 0, #ffffff)}").names, ["hour"], "equal stops, and a stop that reads the state, pass");
const errorsIn = (doc, more = {}) => check(doc, { state: { ...state, ...more } }).filter((f) => f.severity === "error").map((f) => f.message);
same(errorsIn({ ...wrap({ type: "box", id: "a", class: "sky", width: 10, height: 10 }), classes: { sky: { "background-color": "{ramp(level, 0, #081021, 12, #6fb4e8)}", "gradient-to": "{mix('accent', #ffffff, level)}" } } }), [], "a class's colours follow the state");

// --- what only a `shapes` group draws takes a colour picked by state, and a refusal names no form the author did not write ---------
const picked = "{on == 1 ? '#fff6cf' : '#5b667d'}", inGroup = (child, more = {}) => wrap({ type: "shapes", width: 100, height: 100, ...more, children: [child] });
const camera = { angle: 0, pitch: 45, scale: [6, 6], at: [50, 50] }, corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0]];
for (const kind of [{ type: "cuboid", position: [0, 0, 0], size: [2, 2, 2] }, { type: "prism", position: [0, 0, 0], size: [2, 2, 1, 1] }, { type: "extrusion", position: [0, 0, 0], size: [2], points: [[0, 0], [1, 0], [0, 1]] }, { type: "face", points: corners }]) {
  for (const colour of [picked, "{on == 1 ? 'light' : 'muted'}", "{on == 1 ? '#fff6cf' : level == 2 ? '#aabbcc' : '#5b667d'}"]) same(errorsIn(inGroup({ ...kind, style: { "fill-color": colour } }, { camera })), [], `a ${kind.type} takes ${colour} in its own style`);
}
same(errorsIn(inGroup({ type: "polyline", points: corners, style: { "stroke-color": picked, "stroke-width": 2 } }, { camera })), [], "so does a polyline");
const drawn = { type: "path", at: [50, 50], width: "90%", height: "90%", d: "M 10 10 L 90 10 L 50 90 Z" };
same(errorsIn(inGroup({ ...drawn, "fill-color": picked })), [], "and a path");
same(errorsIn({ ...wrap({ type: "path", id: "a", tone: picked }), components: { path: { params: { tone: "accent" }, root: { type: "box", width: 10, height: 10, "background-color": "{tone}" } } } }),
  errorsIn({ ...wrap({ type: "chip", id: "a", tone: picked }), components: { chip: { params: { tone: "accent" }, root: { type: "box", width: 10, height: 10, "background-color": "{tone}" } } } }), "a component with a shape's name takes parameters as any other");
same(errorsIn(wrap({ type: "image", src: "home", alt: "home", width: 20, height: 20, style: { tint: picked } })), [], "an image's tint in its own style too");
for (const [property, value] of [["align", "{on == 1 ? 'start' : 'end'}"], ["font", "{on == 1 ? 'body' : 'title'}"], ["fill-pattern", "{mode}"], ["min-width", "{level}"], ["while", "{on}"], ["zone", "{on}"], ["note", "{on}"], ["tint", picked]]) {
  const findings = check(wrap({ type: "box", id: "a", width: 20, height: 20, [property]: value }), { state }).filter((f) => f.severity === "error");
  ok(findings.every((f) => !/then|else|expr|\{"|`\$`|an object/.test(`${f.message} ${f.fix}`)) && (property === "tint" || findings.length > 0), `${property}: ${findings.map((f) => `${f.message}. ${f.fix}`).join(" | ")}`);
}

const said = (property, value, more = {}) => check(wrap({ type: "box", width: 100, height: 100, children: [{ type: "box", id: "a", width: 20, height: 20, [property]: value, ...more }] }), { state }).filter((f) => f.severity === "error").map((f) => `${f.message}. ${f.fix}`);
ok(said("at", "{level}").length === 1 && /list of two.*each may read state/.test(said("at", "{level}")[0]), "a place as one value is told the list it takes, whose parts read state");
same(said("at", ["{10 + level * 8}", 50]), [], "and the list it is told passes");
for (const [look, word] of [[{ "shadow-opacity": 60 }, "changes nothing"], [{ "border-width": 2, color: "#ffffff" }, "border-width"]]) {
  const told = said("while", [{ state: "{on == 1}", ...look }]);
  ok(told.length === 1 && told[0].includes(word) && !/fixed value|`state` is missing/.test(told[0]), `a while look with a right condition is told its wrong key, never to drop the condition: ${told.join(" | ")}`);
}
ok(said("while", [{ state: "{on == 1}" }]).length === 1, "a while entry with a condition and no look is told that alone");
same(said("while", [{ state: "{on == 1}", "background-color": "#ffffff" }]), [], "the same condition with a look passes");

// --- a colour where a number or a yes or no goes -------------------------------------------------------------
const solid = { type: "cuboid", position: [0, 0, 0], size: [2, 2, 2] }, stroke = { type: "line", points: [[0, 0], [50, 50]] };
for (const colour of [picked, "{on == 1 ? 'light' : 'muted'}", "{mix('bg', 'light', on)}"]) {
  ok(/a colour or a word.*yes or no.*a condition/.test(check(inGroup({ ...solid, cast: colour }, { camera }), { state }).map((f) => `${f.message}. ${f.fix}`).join()), `cast refuses ${colour}`);
  for (const key of ["stroke-width", "arc-width", "route-gap"]) {
    for (const child of [{ ...stroke, style: { [key]: colour } }, { ...stroke, [key]: colour }]) ok(errorsIn(inGroup(child)).some((m) => m.startsWith(`\`${key}\` is given`)), `${key} refuses ${colour}`);
  }
}
const course = { type: "path", d: "M0 0 L50 50 Z", width: 20, height: 20, at: [50, 50] };
for (const key of ["opacity", "width", "height"]) {
  for (const colour of [picked, "{on == 1 ? 'light' : 'muted'}"]) ok(errorsIn(inGroup({ ...course, [key]: colour })).some((m) => m.startsWith(`\`${key}\` is given`)), `a path's ${key} refuses ${colour}`);
}
same(errorsIn(inGroup({ ...course, opacity: "{on == 1 ? 40 : 80}", width: "{on == 1 ? '50%' : '20%'}" })), [], "a path takes a picked number and size");
same(errorsIn(inGroup({ ...solid, cast: "{on == 1}" }, { camera })), [], "cast takes a condition");
same(errorsIn(inGroup({ ...stroke, "stroke-width": "{on == 1 ? 4 : 2}" })), [], "a stroke takes a picked number");

// --- a parameter is a value of its own, and a size class's ease stands in place of the node's ------------------------
const many = Array.from({ length: 6 }, (_, index) => `/k${index}`).join("+"), more = many.replaceAll("k", "j");
const passed = { meter: { params: { v: 0 }, root: { type: "shapes", width: 20, height: 20, binding: { level: "{v}" }, children: [{ type: "box", width: 2, height: 2, hidden: "{level}" }] } },
  sum: { params: { a: `{${many}}`, b: `{${more}}` }, root: { type: "box", children: [{ type: "meter", id: "m", v: "{a*a+b*b+a*b+a*2+b*3+a*4+b*5}" }] } } };
same(errorsIn({ ...wrap({ type: "sum", id: "s" }), components: passed }, Object.fromEntries([..."kj"].flatMap((letter) => Array.from({ length: 6 }, (_, index) => [`${letter}${index}`, 1])))), [], "a parameter's keys and length are its own, not those of the value that reads it");
const glide = (value) => [50, { expr: value, ease: { duration: 200 } }];
const eased = Array.from({ length: 10 }, (_, index) => ({ type: "box", id: `e${index}`, width: 5, height: 5, at: glide("level"), when: { wide: { at: glide("level + 1") } } }));
same(errorsIn(wrap({ type: "box", id: "a", width: "fill", height: "fill", children: eased })), [], "ten eased places with one more for a wide panel are ten eased values");

// --- a document with a script ----------------------------------------------------------------------------------
const scripted = check({ ...wrap({ type: "box", id: "a", width: 10, height: 10 }), script: "x = 1" }, { state });
same(scripted.filter((f) => f.severity === "error").map((f) => [f.rule, f.message]),
  [["script", "this document has a `script`: LumiLang documents carry no script; drive the screen from outside (state and events)"]], "a script is refused, with the owner's words, and only once");

console.log(`value v5: ${n} checks`);
