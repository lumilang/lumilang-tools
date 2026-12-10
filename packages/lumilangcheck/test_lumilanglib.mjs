/* Component libraries (FMT-5): each lib_* fixture resolves to its .resolved.json, each
 * refusal of docs/architecture/component-library.md §2 on its own case, libcheck's compat. @req FMT-5 */
import { readFileSync } from "node:fs";
import { check, readLibraries } from "./lumilangcheck.js";
import { inlineLibraries, resolve } from "./lumilanglib.js";
import { checkLibrary, compat } from "./libcheck.js";
import { loadLibs } from "./libload.js";
import { lowerValues } from "./valuesyntax.js";
import { lowerKinds } from "./lower.js";
import { liveParams } from "./prune.js";

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log("usage: node packages/lumilangcheck/test_lumilanglib.mjs\n"
    + "Resolves each fixtures/lib_*.lumi.json against fixtures/lib/ and compares its .resolved.json; each lib-* rule refused\n"
    + "on its own case; libcheck's scope, colour and compat refusals. Exit 1 on a failure.");
  process.exit(0);
}

const FX = new URL("./fixtures/", import.meta.url).pathname;
const libs = loadLibs([`${FX}lib`]);
const read = (f) => JSON.parse(readFileSync(`${FX}${f}`, "utf8"));
const fail = [];
const ok = (cond, msg) => { if (!cond) fail.push(msg); console.log(`${cond ? "ok  " : "FAIL"} ${msg}`); };
const byName = (name, version) => libs.find((l) => l.lib === name && l.version === version);
const doc = (use, root, extra = {}) => ({ lumilang: 1, id: "t", use, ...extra, root });
const inst = (type, more = {}) => ({ type: "col", children: [{ type, id: "a", name: "A", ...more }] });
const refused = (d, rule, re, label, held = libs) => {
  const got = resolve(d, held).problems;
  ok(got.some((f) => f.rule === rule && re.test(f.message)), `${rule}: ${label} (${got.map((f) => `${f.rule} ${f.message}`).join("; ") || "accepted"})`);
};

for (const name of ["qualified", "import", "two"]) {
  const r = resolve(read(`lib_${name}.lumi.json`), libs);
  ok(!r.problems.length && JSON.stringify(r.doc) === JSON.stringify(read(`lib_${name}.resolved.json`)), `lib_${name} resolves to lib_${name}.resolved.json`);
  ok(!check(read(`lib_${name}.lumi.json`), { libs }).some((f) => f.severity === "error"), `lib_${name} passes lumilangcheck`);
}
const two = resolve(read("lib_two.lumi.json"), libs);
ok(two.lock["o/d"]?.startsWith("1.1.0 ") && two.lock.d === `1.0.0 ${byName("demo", "1.0.0").sha256}`, "the lock pins each alias path, a library's own `use` included");
ok("d_tile" in two.doc.components && "o_tile" in two.doc.components, "two libraries export one name, and each inlines under its alias");
ok(two.doc.components.o_tile.root.style?.["background-color"] === "surface-3" && !("o_card" in two.doc.classes),
  "a library class one node names as its only class is inlined as that node's style (UI-52)");
const imp = resolve(read("lib_import.lumi.json"), libs).doc;
ok(imp.classes.inner.color === "fg" && imp.components.glyph.root.class === "d_inner", "a document's class never restyles a library's internal one of that name");
ok(imp.classes.card["border-radius"] === "3mm" && imp.classes.card.while.length === 1 && imp.classes.card.while[0].state === "pressed" && imp.classes.card.while[0].color === "muted" && imp.classes.card.while[0]["background-color"] === "surface-2",
  "a look, then a document's patch, merge over a class, a `while` entry on the same condition merged");

{
  // @req UI-66 - an override's entry keeps its own timing with its properties.
  const { mergeWhile } = await import("./looks.js");
  const spin = { state: "pressed", rotate: 360, repeat: -1, duration: 1000 };
  const m = mergeWhile([spin], [{ state: "pressed", color: "fg" }]);
  ok(m.length === 2 && m[0].rotate === 360 && !("color" in m[0]) && m[1].color === "fg",
    "a held colour refining a looping turn follows it, so the colour does not loop");
  const looks = (entries) => lowerValues({ classes: { c: { while: entries } } }).doc.classes.c.while;   // the entries as the merge reads them
  const held = mergeWhile(looks([{ state: "{on}", color: "fg", duration: 100 }]), looks([{ state: "{on}", "border-color": "warn", duration: 300 }]));
  ok(held.length === 1 && held[0].color.duration === 100 && held[0].duration === 300, "two held looks fold, each property its own timing");
}
{
  // A class value string names the classes of its quoted results, never itself (FMT-29).
  const demo = byName("demo", "1.0.0");
  const held = (cls) => [...libs.filter((l) => l !== demo), { ...demo, components: { ...demo.components, led: { params: {}, root: { type: "box", class: cls } } }, export: [...demo.export, "led"] }];
  const lit = (extra, cls) => resolve(doc({ d: "demo@1.0.0" }, inst("d.led"), extra), held(cls));
  const named = lit({ classes: { inner: { color: "fg" } } }, "{on ? 'card' : 'inner'}");
  ok(!named.problems.length && named.doc.components.led.root.class === "{on ? 'card' : 'd_inner'}" && "d_inner" in named.doc.classes, "a library's class pick names its classes, each inlined as a class is");
  refused(doc({ d: "demo@1.0.0" }, inst("d.led")), "lib-scope", /uses the class 'nope', which it cannot see/, "a pick naming a class the library lacks", held("{on ? 'card' : 'nope'}"));
  ok(!lit({}, "{on ? 'card' : ''}").problems.length, "an empty branch names no class");
  refused(doc({ d: "demo@1" }, { type: "box", class: "{x ? 'd.inner' : ''}" }), "lib-scope", /internal to demo/, "a document's pick naming a class the library keeps to itself");
}
refused(doc({ x: "nope@1" }, inst("x.tile")), "lib-missing", /library 'nope' is not available/, "a library not held");
refused(doc({ a: "loopa@1" }, inst("label")), "lib-missing", /use each other in a loop/, "libraries using each other in a cycle");
refused(doc({ d: "demo@2" }, inst("d.tile")), "lib-version", /demo 2\.x is not available/, "no matching version");
refused(doc({ d: `demo@1.0.0#${"0".repeat(64)}` }, inst("d.tile")), "lib-version", /has changed since this document pinned it/, "a pinned hash that differs");
refused(doc({ f: "future@1" }, inst("f.tile")), "lib-version", /lumilang 2/, "a library for another lumilang major",
  [...libs, { ...byName("demo", "1.0.0"), lib: "future", lumilang: 2 }]);
refused(doc({ d: { lib: "demo@1", import: ["tile"] }, o: { lib: "other@1", import: ["tile"] } }, inst("tile")), "lib-clash", /imported from d too/, "two imports of one name");
refused(doc({ d: { lib: "demo@1", import: ["tile"] } }, inst("tile"), { components: { tile: { root: { type: "label" } } } }), "lib-clash", /imported and also defined here/, "an import named like a local component");
refused(doc({ d: "demo@1" }, inst("label"), { classes: { "d.card": {} } }), "lib-clash", /looks like a d library name/, "a local class starting with an alias");
refused(doc({ d: "demo@1" }, inst("x.tile")), "lib-scope", /names the alias 'x'/, "an alias not in `use`");
refused(doc({ d: "demo@1" }, inst("d.glyph")), "lib-scope", /internal to demo/, "a name the library does not export");
refused(doc({ d: "demo@1" }, { type: "box", class: "d.inner" }), "lib-scope", /internal to demo/, "a class the library does not export");
refused(doc({ d: { lib: "demo@1", import: ["glyph"] } }, inst("label")), "lib-scope", /does not offer 'glyph'/, "an import of an internal name");
refused(doc({ d: { lib: "demo@1", classes: { inner: {} } } }, inst("label")), "lib-scope", /offers no class 'inner' to change/, "a patch on an internal class");
refused(doc({ d: { lib: "demo@1", look: "loud" } }, inst("label")), "lib-scope", /no look 'loud'/, "a look the library lacks");
refused(doc({ l: "leaky@1" }, inst("l.tile")), "lib-scope", /which it cannot see/, "a library naming outside its scope");
refused(doc({ d: { lib: "demo@1", classes: { card: { "background-color": "#ff0000" } } } }, inst("label")), "lib-colour", /#ff0000/, "a hex colour in a patch");
refused(doc({ h: "hexy@1" }, inst("label")), "lib-colour", /#ff0000/, "a hex colour in a look");

{
  // @req UI-69 - a component's own `classes` are its own, whatever a library or an import calls the same name.
  const demo = byName("demo", "1.0.0");
  const scoped = { ...structuredClone(demo), lib: "scoped", export: ["pip", "card"], looks: {},
    components: { pip: { classes: { card: { "background-color": "accent" }, dot: { "border-radius": "1mm" } }, root: { type: "box", class: ["card", "dot"] } } } };
  const held = [...libs, scoped];
  const viaLib = resolve(doc({ s: "scoped@1" }, { type: "col", children: [{ type: "s.pip", id: "a" }] }), held);
  ok(!viaLib.problems.length, `a library component's own class is not outside its scope (${viaLib.problems.map((f) => f.message).join("; ")})`);
  ok(JSON.stringify(viaLib.doc.components.pip.root.class) === '["card","dot"]' && "dot" in viaLib.doc.components.pip.classes && !("card" in (viaLib.doc.classes ?? {})),
    "... it keeps its name and its body, and the library's class of that name is not inlined for it");
  ok(!checkLibrary(scoped, held).some((f) => f.severity !== "info"), `libcheck accepts a library component's own classes (${checkLibrary(scoped, held).map((f) => f.rule + " " + f.message).join("; ")})`);
  ok(!check(doc({ s: "scoped@1" }, { type: "col", children: [{ type: "s.pip", id: "a" }] }), { libs: held }).some((f) => f.severity === "error"), "a document using it passes lumilangcheck");
  const mine = { chip: { classes: { card: { color: "fg" } }, root: { type: "label", class: "card", text: "x" } } };
  const imported = resolve(doc({ d: { lib: "demo@1", import: ["card"] } }, { type: "col", children: [{ type: "chip", id: "c" }] }, { components: mine }), libs);
  ok(imported.doc.components.chip.root.class === "card" && !("card" in (imported.doc.classes ?? {})) && !imported.problems.length,
    "a document component's own class is not the import of the same name, which nothing reaches");
  const single = resolve(doc({ d: { lib: "demo@1", import: ["tone_on"] } }, { type: "col", children: [{ type: "chip", id: "c" }, { type: "box", id: "b", class: "tone_on" }] },
    { components: { chip: { classes: { tone_on: { color: "fg" } }, root: { type: "label", class: "tone_on", text: "x" } } } }), libs);
  ok(single.doc.components.chip.root.class === "tone_on" && single.doc.components.chip.classes.tone_on.color === "fg" && !("class" in single.doc.root.children[1]) && "style" in single.doc.root.children[1],
    "... and the import's only use elsewhere still becomes an inline style, the component's own class untouched");
}

const inner = check(doc({ d: "demo@1" }, { type: "col", children: [{ type: "d.tile", id: "a", name: "A", tone: "d.card", bogus: 1 }] }), { libs });
ok(inner.some((f) => f.rule === "component" && /bogus/.test(f.message)), "an instance's own finding stays on the instance");
const passed = check(doc({ d: "demo@1" }, { type: "col", children: [{ type: "d.tile", id: "a", name: 5 }] }), { libs });
ok(passed.some((finding) => finding.path === "root/0" && finding.property?.[0] === "name" && /^`name` of '\w+' a is 5/.test(finding.message)), `a value the instance passes that its body does not take lands on the instance (${passed.map((finding) => finding.where).join("; ")})`);

const [v10, v11] = [byName("demo", "1.0.0"), byName("demo", "1.1.0")];
ok(!checkLibrary(v10, libs).length && !compat(v11, v10, libs).length, "demo 1.1.0 only adds to 1.0.0");
const edit = (f) => { const l = structuredClone(v11); f(l.components.tile); return l; };
const refusedCompat = (lib, re, label, published = v10) => {
  const got = compat(lib, published, libs);
  ok(got.some((f) => f.rule === "lib-compat" && re.test(f.message)), `lib-compat: ${label} (${got.map((f) => f.message).join("; ") || "accepted"})`);
};
refusedCompat(edit((t) => delete t.params.tone), /loses the parameter 'tone'/, "a minor that drops a parameter");
refusedCompat(edit((t) => { t.params.tone = "card"; }), /changes the default of 'tone'/, "a minor that changes a default");
refusedCompat(edit((t) => { t.root.on.tap.emit = "flip"; }), /sends \[flip\]/, "a minor that changes a verb");
refusedCompat(edit((t) => { t.root.on.tap.set = { lit: "{1 - lit}" }; }), /now reads \[g\.on,lit\], where it read \[g\.on,on\]/, "a minor that changes a key read");
refusedCompat({ ...v11, export: ["card"] }, /'tile' is removed or no longer exported/, "a minor that stops exporting a component");
refusedCompat(edit((t) => { t.params.size = null; }), /adds the required parameter 'size'/, "a minor that adds a required parameter");
ok(!compat(edit((t) => { t.params.size = "1x1"; }), v10, libs).length, "a minor may add a parameter with a default");
refusedCompat(edit((t) => { t.params.tone = null; }), /now requires 'tone'/, "a minor that makes a parameter required");
const required = structuredClone(v10);
required.components.tile.params.tone = null;
ok(!compat(v11, required, libs).length, "a minor may make a required parameter optional");
refusedCompat({ ...v10, version: "0.9.0" }, /version 0\.9\.0 is not above 1\.0\.0/, "a lower version, even a lower major");
refusedCompat({ ...v10 }, /version 1\.0\.0 is not above 1\.0\.0/, "the same version");
const v10c = { ...v10, needs: { icons: ["mdi:home"] } };  // demo 1.0.0 already exports class `card` and look `soft`
const v11c = { ...structuredClone(v10c), version: "1.1.0" };
ok(!compat(v11c, v10c, libs).length, "an unchanged class, look and needs are compatible");
refusedCompat({ ...v11c, export: v11c.export.filter((x) => x !== "card") }, /class 'card' is removed or no longer exported/, "a minor that stops exporting a class", v10c);
refusedCompat({ ...v11c, looks: {} }, /look 'soft' is removed/, "a minor that removes a look", v10c);
refusedCompat({ ...v11c, needs: { icons: ["mdi:home", "mdi:fan"] } }, /needs more icons .*mdi:fan/, "a minor that needs a new icon", v10c);
ok(!compat({ ...v11, version: "2.0.0", export: ["card"] }, v10, libs).length, "a new major may break");
const misshapen = [{ ...v10, version: "1.0" }, { ...v10, components: { ...v10.components, tile: { ...v10.components.tile, root: 1 } } }];
ok(misshapen.every((l) => checkLibrary(l, libs).some((f) => f.rule === "schema")), "libcheck refuses a library, or a component in it, that library.schema.json does not describe");
const libFindings = (name) => checkLibrary(libs.find((l) => l.lib === name), libs).map((f) => f.rule);
ok(libFindings("hexy").includes("lib-colour") && libFindings("leaky").includes("lib-scope"), "libcheck refuses a hex look and a name outside the library's scope");
{
  const hexy = libs.find((l) => l.lib === "hexy");
  const inWhile = { ...hexy, looks: { loud: { card: { while: [{ state: "pressed", "background-color": "#ff0000" }] } } } };
  ok(checkLibrary(inWhile, libs).some((f) => f.rule === "lib-colour"), "libcheck refuses a hex colour inside a look's `while` entry (UI-66)");
}

{   /* the native kinds lowered to std instances before a resolve (lower.js) @req UI-31 */
  const dial = { lumilang: 1, id: "d", root: { type: "col", children: [
    { type: "scale", id: "s", width: 100, height: 100, "scale-ticks": 11, "scale-major-every": 5, min: 0, max: 50, style: { "scale-color": "accent", "scale-width": "0.6mm" } },
    { type: "line", width: 50, height: 50, ticks: { count: 12, inner: 40, outer: 46 }, style: { "stroke-color": "fg" } },
    { type: "line", width: 50, height: 50, needle: { value: { $: "v", min: 0, max: 100 }, length: 40, from: 135, to: 45 } }] } };
  const low = lowerKinds(dial);
  const [s, t, h] = low.doc.root.children;
  ok(low.changed === 3 && low.doc.use.std === "std@2", "a scale, ticks and a needle lower to three std instances and the document takes std@2");
  ok(s.type === "std.scale_dial" && s.id === "s" && s.ticks === 11 && s.major_every === 5 && s.max === 50 && s.tint === "accent" && s.stroke === "{0.6mm}" && !("style" in s),
    "a scale's closed set and look become the dial's params");
  ok(t.type === "std.ticks" && t.id === "ticks1" && t.count === 12 && t.inner === 40 && t.outer === 46 && t.style["stroke-color"] === "fg" && !("ticks" in t),
    "line.ticks becomes std.ticks with its counts, an id and the line's paint");
  ok(h.type === "std.hand" && h.value?.$ === "v" && h.min === 0 && h.max === 100 && h.length === 40 && h.from === 135 && h.to === 45,
    "line.needle becomes std.hand, its binding the state key with its range as params");
  const plain = { lumilang: 1, id: "p", root: { type: "box" } };
  ok(lowerKinds(plain).doc === plain && lowerKinds(plain).changed === 0, "a document writing none of the three comes back as it is");
  const bar = lowerKinds({ lumilang: 1, id: "b", use: { s: "std@2" }, root: { type: "scale", "scale-mode": "horizontal-top", width: "fill", height: 18 } }).doc;
  ok(bar.root.type === "s.scale_horizontal" && bar.root.flip === 1 && bar.use.s === "std@2", "a bar takes the document's own std alias and its side as flip");
  ok(resolve(dial, libs).problems.some((f) => f.rule === "lib-missing"), "resolve lowers first: with no std among the libraries the lowered instances are lib-missing");
  const classed = { lumilang: 1, id: "c", classes: { dial: { "scale-color": "accent", "scale-width": 2, width: 80 }, hour: { "stroke-width": 3 } }, root: { type: "col", children: [
    { type: "scale", id: "s", class: "dial" }, { type: "line", id: "h", class: "hour", needle: { value: 3, length: 30 } }] } };
  const lowClassed = lowerKinds(classed).doc;
  ok(JSON.stringify(lowClassed.root.children.map((n) => n.class)) === '[["dial"],["hour"]]', "a class name goes to the instance as the list its `class` param is");
  ok(lowClassed.root.children[0].tint === "accent" && JSON.stringify(lowClassed.classes.dial) === '{"width":80}' && lowClassed.classes.hour["stroke-width"] === 3 && classed.classes.dial["scale-color"] === "accent",
    "a class's scale look is the instance's params, and the lowered document's class no longer states it");
  const shadowed = (params, version) => { const l = structuredClone(v11); l.version = version; l.components.shadowed_needle = { params, root: { type: "box" } }; l.export = [...l.export, "shadowed_needle"]; return l; };
  ok(!compat(shadowed({ length: 0 }, "1.2.0"), shadowed({ needle: {}, length: 0 }, "1.1.0"), libs).length, "a minor may drop the object param the lowering writes as flat ones");
  refusedCompat(shadowed({ needle: {} }, "1.2.0"), /'shadowed_needle' loses the parameter 'length'/, "... and no other param of that component", shadowed({ needle: {}, length: 0 }, "1.1.0"));
  const stdLib = (version, params) => ({ lib: "std", version, lumilang: 1, components: Object.fromEntries(["scale_dial", "scale_vertical"]
    .map((name) => [name, { params, root: { type: "box" } }])) });
  const std22 = stdLib("2.2.0", { ticks: 6, major_every: 1, labels: 1 }), std23 = stdLib("2.3.0", { ticks: 6, major_every: 1, labels: 1, majors: 6 });
  const dials = (use) => ({ lumilang: 1, id: "m", use: { std: use }, root: { type: "col", children: [
    { type: "scale", id: "a", "scale-ticks": 41, "scale-major-every": 5 }, { type: "scale", id: "b", "scale-ticks": 121 },
    { type: "scale", id: "c", "scale-major-every": 2 }, { type: "std.scale_dial", id: "d", ticks: 21, major_every: 5 },
    { type: "std.scale_dial", id: "e", ticks: 24, major_every: 5, majors: 2 }, { type: "std.scale_dial", id: "f", ticks: "{n}" },
    { type: "scale", id: "g", "scale-mode": "vertical-left", "scale-ticks": 11 }, { type: "scale", id: "h", "scale-ticks": 121, "scale-labels": false },
    { type: "std.scale_dial", id: "j", ticks: 24, labels: 0 }] } });
  const majorsOf = (doc, libs) => lowerKinds(doc, libs).doc.root.children.map((n) => n.majors);
  ok(JSON.stringify(majorsOf(dials("std@2"), [std22, std23])) === "[9,121,3,5,2,null,11,0,0]",
    "a scale's majors is written where std 2.3 takes it: floor((ticks - 1) / major_every) + 1, a stated one kept, none for a count that is not a number, 0 with its numbers off");
  ok(majorsOf(dials("std@2"), [std22]).every((m) => m === undefined || m === 2) && majorsOf(dials("std@2.2.0"), [std22, std23]).every((m) => m === undefined || m === 2)
    && majorsOf(dials("std@2"), []).every((m) => m === undefined || m === 2), "... and none where the std library picked has no `majors`, or none is held");
  const own = { lumilang: 1, id: "o", use: { std: "std@2" }, root: { type: "box" } };
  ok(lowerKinds(own, [std23]).doc === own, "a document with no dial still comes back as it is with libraries held");
  const resolvedDial = inlineLibraries({ lumilang: 1, id: "r", root: { type: "scale", id: "s", "scale-ticks": 13, "scale-major-every": 4 } },
    [{ ...std23, export: ["scale_dial"], sha256: "0".repeat(64) }]);
  ok(JSON.stringify(resolvedDial.doc).includes('"majors":4'), "inlineLibraries() hands the held libraries to the lowering");
  const std23s = { ...std23, components: { ...std23.components, scale_dial: { params: { ...std23.components.scale_dial.params, steps: 5 }, root: { type: "box" } } } };
  const stepsOf = (doc, libs) => lowerKinds(doc, libs).doc.root.children.map((n) => n.steps);
  ok(JSON.stringify(stepsOf(dials("std@2"), [std23s])) === "[40,120,5,20,23,null,null,120,23]",
    "a dial's steps, its tick run's count, is written where std takes it: ticks - 1, none for a count that is not a number or a bar");
  ok(stepsOf(dials("std@2"), [std23]).every((m) => m === undefined), "... and none where the std library picked has no `steps`");
  const keysOf = lowerKinds(dials("std@2"), [std23s]).doc.root.children[3];
  ok(JSON.stringify(Object.keys(keysOf)) === '["type","id","ticks","steps","major_every","majors"]', "... written after the tick count it follows from");
  const stated = { lumilang: 1, id: "t", use: { std: "std@2" }, root: { type: "std.scale_dial", id: "s", ticks: 24, steps: 7 } };
  ok(lowerKinds(stated, [std23s]).doc.root.steps === 7, "... a stated one kept");
  const bounded = { ...std23s, components: { ...std23s.components, scale_dial: { params: { ...std23s.components.scale_dial.params, steps_bound: 0, majors_bound: 0 }, root: { type: "box" } } } };
  const copies = (dial) => ({ lumilang: 1, id: "c", use: { std: "std@2" }, root: { type: "row", children: [{ type: "repeat", count: 3, children: [dial] }] } });
  const countsOf = (doc) => { const n = lowerKinds(doc, [bounded]).doc.root.children[0].children[0]; return [n.steps, n.steps_bound, n.majors, n.majors_bound]; };
  ok(JSON.stringify(countsOf(copies({ type: "std.scale_dial", id: "d", ticks: "{20+i}", major_every: 5 }))) === "[0,21,0,5]"
    && JSON.stringify(countsOf(copies({ type: "scale", id: "d", "scale-ticks": "{20+i}", "scale-major-every": 5 }))) === "[0,21,0,5]",
    "a count read from the index of a repeat of instances goes to the bounded run, the most it takes over the copies (ticks 20, 21, 22)");
  ok(JSON.stringify(countsOf(copies({ type: "std.scale_dial", id: "d", ticks: 21, major_every: "{2+i}" }))) === "[20,null,0,11]"
    && JSON.stringify(countsOf(copies({ type: "std.scale_dial", id: "d", ticks: "{10*2}", major_every: 5, labels: "{on}" }))) === "[19,null,4,null]",
    "... a major_every alike; a count reading no name stays exact, numbers a state key may turn off counted as on");
  const kept = { lumilang: 1, id: "k", use: { std: "std@2" }, components: { gauge: { params: { n: 12 }, root: { type: "std.scale_dial", ticks: { param: "n" } } } },
    root: { type: "gauge", id: "g", n: 30 } };
  const keptDial = lowerKinds(kept, [bounded]).doc.components.gauge.root;
  ok(keptDial.steps === 0 && keptDial.steps_bound === 253 && keptDial.majors_bound === 254, "... and a dial inside a definition reading its ticks from a param bounded by the most a dial holds");
  const statedBound = lowerKinds({ lumilang: 1, id: "b", use: { std: "std@2" }, root: { type: "std.scale_dial", id: "d", ticks: "{n}", steps_bound: 19, majors_bound: 5 } }, [bounded]).doc.root;
  ok(statedBound.steps === 0 && statedBound.majors === 0 && statedBound.steps_bound === 19 && statedBound.majors_bound === 5, "... a bound the instance states kept, its exact runs' counts 0");
}

{ /* prune.js: an inlined component is sent as its uses need it */
  const dial = { params: { labels: 1, n: 3, q: "{n * 2}", r: "{labels ? 1 : 0}" }, root: { type: "shapes", children: [
    { type: "repeat", count: { param: "n" }, children: [{ type: "line", points: [[0, 0], [1, 1]], hidden: "{i == n - 1}" }] },
    { type: "label", text: "{q}", hidden: "{!labels}" }, { type: "box", width: 1, height: 1, hidden: "{r == 0}" }] } };
  const lib = { lib: "std", version: "2.3.0", lumilang: 1, export: ["dial"], sha256: "0".repeat(64), components: { dial } };
  const sent = (...uses) => resolve({ lumilang: 1, id: "p", use: { std: "std@2" }, root: { type: "col", children: uses } }, [lib]).doc;
  const off = sent({ type: "std.dial", id: "a", labels: 0 });
  ok(JSON.stringify(off.components.dial.root.children.map((c) => c.type)) === '["repeat"]' && JSON.stringify(Object.keys(off.components.dial.params)) === '["n"]'
    && !("labels" in off.root.children[0]), "the parts no instance can show are not sent, nor the params nothing reads any more, on the instances neither");
  ok(sent({ type: "std.dial", id: "a", labels: 0 }, { type: "std.dial", id: "b" }).components.dial.root.children.length === 3, "... a part one instance can show is sent");
  ok(sent({ type: "std.dial", id: "a", labels: "{show}" }).components.dial.root.children.length === 3, "... and one a param bound to state decides");
  ok(sent({ type: "std.dial", id: "a", n: 0 }).components.dial.root.children.length === 2, "... a repeat of no instances is not sent");
  ok(!liveParams(dial, { labels: 0 }).has("q") && liveParams(dial, { labels: 1 }).has("q") && liveParams(dial, { labels: 0 }).has("labels"),
    "liveParams() names what an instance's parts that can show read, and what decides the ones that cannot");
}

{ /* check() lowers only the held libraries a document can read: lowering all of them cost more than the document */
  const names = (d, held = libs) => readLibraries(d, held).map((l) => `${l.lib}@${l.version}`).sort().join(" ");
  ok(names(doc({ d: "demo@1" }, inst("d.card"))) === "demo@1.0.0 demo@1.1.0", `the library a document uses is read, no other (${names(doc({ d: "demo@1" }, inst("d.card")))})`);
  ok(names(doc({ o: "other@1" }, inst("o.card"))) === "demo@1.0.0 demo@1.1.0 other@1.0.0", "... and the libraries that library uses in turn");
  const std = { lib: "std", version: "2.3.0", lumilang: 1, sha256: "0".repeat(64), components: {} };
  ok(names(doc(undefined, { type: "scale", id: "s", width: 100, height: 100 }), [...libs, std]) === "std@2.3.0", "... a scale written without `use` takes std");
  const stored = { lib: "shop", version: "1.0.0", lumilang: 1, sha256: "0".repeat(64), store: { item: "i", seq: 1, sha256: "0".repeat(64) }, components: {} };
  ok(names(doc({ d: "demo@1" }, inst("d.card")), [...libs, stored]).includes("shop@1.0.0"), "... and a store library is always read, its `use` naming an item");
}

console.log(fail.length ? `\n${fail.length} failed` : "\nall passed");
process.exitCode = fail.length ? 1 : 0;
