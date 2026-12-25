/* Components written out with value strings (FMT-29, V5.1): the keys inside braces take the instance's scope as the panel's
 * scope reads them (its fixtures are the same cases), a parameter its value, a repeat's `i` and `total` their numbers. @req UI-58 @req FMT-29 */
import assert from "node:assert/strict";
import { lumilangSchema } from "./data.js";
import { expand } from "./lumilangexpand.js";

const core = new Set(lumilangSchema.$defs.node.properties.type.enum);
let n = 0;
const same = (got, want, what) => { assert.deepEqual(got, want, what); n++; };
const out = (components, root, extra = {}) => expand({ lumilang: 1, id: "t", components, root: { type: "col", children: root }, ...extra }, core).doc.root.children;

// a key is the instance's own; `/key` is a global, a declared global the host's, `.field` an item's
const cell = { params: { w: 3, t: "{level}" }, root: { type: "label", id: "l", text: "{name} {.dist} {v + /g > 12}", hidden: "{g > 1}", width: "{w * 2 + t}" } };
const [a] = out({ cell }, [{ type: "cell", id: "a" }], { globals: { g: 0 } });
same(a.text, "{a.name} {.dist} {a.v + g > 12}", "keys take the instance's prefix, a global its own name, an item's field stays");
same(a.hidden, "{g > 1}", "a declared global is the host's");
same(a.width, "{(3) * 2 + a.level}", "a parameter is its value, a number in brackets, a key its name");

// a whole value that is a parameter is the parameter's value, read where it was written
const gauge = { params: { v: "{level}", label: null }, root: { type: "bar", id: "b", value: { param: "v" }, hidden: "{v > 3}", text: "{label}" } };
const [b1, b2] = out({ gauge }, [{ type: "gauge", id: "p", label: "CH 1" }, { type: "gauge", id: "q", v: "{bus * 2}", label: "{title}" }]);
same(b1.value, { $: "p.level" }, "a key passed to a control's value stays a $ the control writes");
same(b1.text, "CH 1", "a text parameter is the text");
same(b2.value, "{bus * 2}", "an expression passed to it is the expression, in the caller's scope");
same(b2.text, "{title}", "a text read from the caller's key");
same(b2.hidden, "{(bus * 2) > 3}", "an expression passed in an expression is in brackets");

// a repeat's copies: `i` and `total` are the copy's numbers, an instance in a copy its own prefix
const dot = { params: { n: null }, root: { type: "box", id: "d", width: "{v + n}", hidden: "{i > 1}" } };
const copies = out({ dot }, [{ type: "repeat", count: 2, children: [{ type: "dot", id: "r", n: "{i * 10 + total}" }] }]);
same(copies.map((c) => c.width), ["{r_0.v + (0 * 10 + 2)}", "{r_1.v + (1 * 10 + 2)}"], "a parameter's value reads the copy's i and total");

// a text parameter inside an expression is a quoted text; a class pick names the component's own classes
const tagger = { classes: { dim: { color: "muted" } }, params: { word: "hi" }, root: { type: "label", id: "g", text: "{on ? word : 'x'}", class: "{on ? 'dim' : 'plain'}" } };
const [t] = out({ tagger }, [{ type: "tagger", id: "m" }]);
same(t.text, "{m.on ? 'hi' : 'x'}", "a text parameter read in an expression is quoted");
same(t.class, "{m.on ? 'tagger.dim' : 'plain'}", "a quoted class the component declares is its own, the others the document's");

// a template passed in is kept with its escapes; a plain text's backslash is doubled
const said = { params: { t: null }, root: { type: "label", id: "s", text: "{on ? t : 'x'}" } };
const [d1, d2] = out({ said }, [{ type: "said", id: "u", t: "Say \\{hi\\} {n}" }, { type: "said", id: "w", t: "a\\b it's" }]);
same(d1.text, "{u.on ? 'Say \\{hi\\} {n}' : 'x'}", "a template's escapes stay, its keys are the caller's");
same(d2.text, "{w.on ? 'a\\\\b it\\'s' : 'x'}", "a plain text is quoted, backslash and quote escaped");

// a set's value is read in the instance too
const keyed = { root: { type: "button", id: "k", on: { tap: { set: { n: "{n + 1}", label: "plain" } } } } };
const [k] = out({ keyed }, [{ type: "keyed", id: "z" }]);
same(k.on.tap.set, { "z.n": "{z.n + 1}", "z.label": "plain" }, "a set writes the instance's key from the instance's keys");

// a default reads the instance's other params, a default of a default too; a key no param names is the instance's own
const derived = { params: { n: 4, twice: "{n * 2}", more: "{twice + level}" }, root: { type: "box", id: "x", width: "{more}", hidden: "{twice > lim}" } };
const [e1, e2] = out({ derived }, [{ type: "derived", id: "e" }, { type: "derived", id: "f", n: "{k}" }]);
same([e1.width, e1.hidden], ["{((4) * 2) + e.level}", "{((4) * 2) > e.lim}"], "a default is computed from the instance's params");
same([e2.width, e2.hidden], ["{(k * 2) + f.level}", "{(k * 2) > f.lim}"], "a param the caller passed reaches the defaults that read it");

// the names a point reads itself, and a shape's `at` its group's size, are no key of the instance
const dial = { params: { r: 2 }, root: { type: "shapes", id: "g", width: 40, height: 40, children: [
  { type: "line", points: [["{w / 2 + r * pct}", "{progress * h}"], ["{v}", 0]] },
  { type: "label", text: "{w}", at: ["{w / 2}", "{h - r}"] }] } };
const [g] = out({ dial }, [{ type: "dial", id: "d" }]);
same(g.children[0].points, [["{w / 2 + (2) * pct}", "{progress * h}"], ["{d.v}", 0]], "a point's own names stay, a key beside them is the instance's");
same([g.children[1].at, g.children[1].text], [["{w / 2}", "{h - (2)}"], "{d.w}"], "a shape's at reads its group's w and h, its text the instance's key");
same(out({ flat: { root: { type: "box", id: "b", at: ["{w}", "{h}"] } } }, [{ type: "flat", id: "o" }])[0].at, ["{o.w}", "{o.h}"], "outside a shapes group they are keys");
const meter = { params: { r: 2 }, root: { type: "col", id: "m", children: [{ type: "shapes", width: 40, height: 20, binding: { mid: "{w / 2 + v}", top: { expr: "h - r" } }, children: [] }] } };
same(out({ meter }, [{ type: "meter", id: "n" }])[0].children[0].binding, { mid: "{w / 2 + n.v}", top: { expr: "h - (2)" } }, "a group's binding reads its own w and h, a key beside them is the instance's");
same(out({ dial: { ...dial, root: { ...dial.root, binding: { half: "{h / 2}" } } } }, [{ type: "dial", id: "d" }])[0].binding, { half: "{h / 2}" }, "and so does a group that is the root");
const drum = { params: { shows: null }, root: { type: "shapes", id: "s", binding: { v: { expr: "shows * 2" } }, children: [] } };
same(out({ drum }, [{ type: "drum", id: "r", shows: "{room}" }, { type: "drum", id: "q", shows: "{a ? b : c}" }]).map((s) => s.binding.v.expr), ["room * 2", "(a ? b : c) * 2"],
  "a value string passed in is read in a binding's expression, as the panel reads it");

// a param that is "" leaves its key unstated: the default, or what the caller passed
const tinted = { params: { tint: "" }, root: { type: "box", id: "t", "border-color": { param: "tint" }, children: [{ type: "label", text: "x", style: { color: { param: "tint" } } }] } };
const [plain, red, cleared] = out({ tinted }, [{ type: "tinted", id: "p" }, { type: "tinted", id: "q", tint: "red" }, { type: "tinted", id: "c", tint: "" }]);
same(["border-color" in plain, red["border-color"], "border-color" in cleared], [false, "red", false], "an empty param leaves the root's key it fills out");
same([plain.children[0].style, red.children[0].style], [{}, { color: "red" }], "and a child's");

same(out({ cell }, [{ type: "col", children: [{ type: "label", text: "a { b" }] }])[0].children[0].text, "a { b", "a brace that does not compile is left as written");
console.log(`test_expand_values: ok (${n} checks)`);
