/* Paint written on the node, and `style` written back onto it (display-fleet FMT-25). `node packages/lumilangcheck/test_paint_on_node.mjs` */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "./lumilangcheck.js";
import { resolve } from "./lumilanglib.js";
import { loadLibs } from "./libload.js";
import { liftPaint, styleToNode } from "./paintonnode.js";
import { applyOperations } from "./fixops.js";
import { fixDocument } from "./lumilangfix.js";

const doc = (root, extra = {}) => ({ lumilang: 1, id: "p", root, ...extra });
const col = (...children) => ({ type: "col", width: "fill", height: "fill", children });
const sorted = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((y) => [y, x[y]])) : x));
const lifted = (d) => liftPaint(d).doc;
const found = (d) => check(d).filter((f) => f.severity !== "info").map((f) => `${f.severity} ${f.rule} ${f.where}`);
const first = (d, rule) => check(d).find((f) => f.rule === rule);

/* the lift: paint keys on a node are its `style`, as written there */
const onNode = doc(col({ type: "label", text: "a", color: "accent", font: "title", "text-align": "center" }, { type: "box", width: 8, height: 8, "background-color": "surface-2", "border-radius": "1mm" }));
const inStyle = doc(col({ type: "label", text: "a", "text-align": "center", style: { color: "accent", font: "title" } }, { type: "box", width: 8, height: 8, style: { "background-color": "surface-2", "border-radius": "1mm" } }));
assert.equal(sorted(lifted(onNode)), sorted(inStyle), "paint on the node is the node's style");
assert.equal(lifted(inStyle), inStyle, "a document with no paint on a node comes back as itself");
const once = lifted(onNode);
assert.equal(lifted(once), once, "lifting twice changes nothing more");
assert.deepEqual(found(onNode), found(inStyle).map((s) => s), "both forms are accepted alike");
assert.deepEqual(found(onNode), [], "paint on the node is accepted");

/* a node's style keeps its keys, the node's join them; a key said twice is refused naming both places */
const both = doc(col({ type: "label", text: "a", color: "accent", style: { font: "title" } }));
assert.deepEqual(lifted(both).root.children[0].style, { font: "title", color: "accent" }, "the node's paint joins its style");
const twice = doc(col({ type: "label", text: "a", color: "accent", style: { color: "fg" } }));
const t = first(twice, "paint-twice");
assert.ok(t && t.severity === "error" && t.message.includes("on the node and in its `style`") && t.where === "root/0", "a key on the node and in its style is refused");
assert.ok(first(doc(col({ type: "box", width: 5, height: 5, "background-color": "accent", when: { compact: { "background-color": "danger" } }, style: { when: { compact: { "background-color": "ok" } } } })), "paint-twice"), "the same in a size-class patch");

/* a size class's patch carries paint too, into the style's own `when` */
const patch = doc(col({ type: "box", width: 8, height: 8, "background-color": "surface-2", when: { compact: { width: 4, "background-color": "surface-3" } } }));
assert.equal(sorted(lifted(patch)), sorted(doc(col({ type: "box", width: 8, height: 8, when: { compact: { width: 4 } },
  style: { "background-color": "surface-2", when: { compact: { "background-color": "surface-3" } } } }))), "a patch's paint moves to style.when, its layout stays");
assert.equal(lifted(doc(col({ type: "box", width: 8, height: 8, when: { round: { "background-color": "accent" } } }))).root.children[0].when, undefined, "an emptied patch is gone");

/* a key the node takes itself stays: it is already the node's own */
const own = doc(col({ type: "row", width: "fill", height: 9, gap: "1mm", padding: "1mm", align: "center", children: [] }, { type: "image", src: "x", width: 4, height: 4, tint: "accent", radius: "1mm" }));
assert.equal(lifted(own), own, "width, gap, padding, tint and radius are not paint");
assert.equal(lifted(doc(col({ type: "scale", width: 20, height: 20, from: 200, to: 340, "scale-color": "outline" }))).root.children[0].from, 200, "a scale's from stays its own");
const arc = lifted(doc(col({ type: "arc", width: 20, height: 20, value: 5, from: 135, to: 45, "arc-color": "accent" }))).root.children[0];
assert.deepEqual(arc.style, { from: 135, to: 45, "arc-color": "accent" }, "an arc's from and to are paint");
assert.ok(found(doc(col({ type: "label", text: "x", gap: "1mm" }))).some((s) => s.startsWith("error schema")), "a layout key the kind lacks is refused as before");

/* the spelling of a paint key */
const camel = first(doc(col({ type: "label", text: "a", backgroundColor: "accent" })), "paint-spelling");
assert.ok(camel && camel.fix === "Write `background-color`", "camelCase is refused with the exact word, in kebab-case");
assert.ok(camel.fix_safe === true && camel.fix_ops[0].op === "move" && camel.fix_ops[0].path === "/root/children/0/background-color", "and carries the move that mends it");
assert.deepEqual(found(doc(col({ type: "label", text: "a", "border-radius": "1mm", "text-align": "center" }))), [], "kebab-case is the form: accepted, no note");
assert.equal(sorted(lifted(doc(col({ type: "label", text: "a", border_radius: "1mm", text_align: "center" })))), sorted(lifted(doc(col({ type: "label", text: "a", "border-radius": "1mm", "text-align": "center" })))), "kebab-case is read as the wire key");
assert.ok(first(doc(col({ type: "label", text: "a", border_radius: "1mm" })), "style-key-snake"), "snake_case is read, with a note");
assert.ok(check(doc(col({ type: "label", text: "a", flavour: "x" }))).every((f) => f.rule !== "paint-spelling"), "another unknown word is the schema's");

/* shapes, instances, bodies */
const group = lifted(doc({ type: "shapes", width: 40, height: 40, opacity: 80, children: [{ type: "box", at: [0, 0], width: 10, height: 10, "background-color": "accent" }] }));
assert.deepEqual([group.root.style, group.root.children[0].style], [{ opacity: 80 }, { "background-color": "accent" }], "a group and its shapes take paint");
const comp = doc(col({ type: "knob", id: "k", tone: "danger" }), { components: { knob: { params: { tone: "accent" }, root: { type: "box", width: 10, height: 10, "background-color": { param: "tone" }, children: [] } } } });
assert.deepEqual(lifted(comp).components.knob.root.style, { "background-color": { param: "tone" } }, "a component body's paint is its style");
assert.deepEqual(found(comp), [], "its instances draw as before");
assert.equal(lifted(doc(col({ type: "knob", id: "k", color: "fg" }), { components: comp.components })).root.children[0].color, "fg", "an instance's keys are its parameters, never paint");

/* a type is looked up by its own name, never an inherited one */
for (const type of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
  assert.doesNotThrow(() => check(doc(col({ type, width: 5, color: "fg" }))), `a node of type ${type} is the schema's to refuse`);
}

/* the node's own value beats a class's patch: a key it says beside a patch of the style for any size is refused, not flipped */
assert.ok(first(doc(col({ type: "box", width: 5, height: 5, color: "fg", style: { when: { compact: { color: "danger" } } } })), "paint-twice"), "a key on the node and in a style patch");
assert.ok(first(doc(col({ type: "box", width: 5, height: 5, when: { round: { color: "fg" } }, style: { when: { compact: { color: "danger" } } } })), "paint-twice"), "a node patch for one size and a style patch for another");
assert.equal(first(doc(col({ type: "box", width: 5, height: 5, when: { round: { color: "fg" } }, style: { color: "danger" } })), "paint-twice"), undefined, "a node patch over the style's own value is what the cascade says");

/* a `style` that is not an object is left for the schema, not replaced */
const broken = doc(col({ type: "box", width: 5, height: 5, color: "fg", style: "x" }));
assert.equal(lifted(broken), broken, "a string style is not overwritten");
assert.ok(found(broken).some((s) => s.startsWith("error schema")), "and the schema refuses it");
assert.equal(lifted(doc(col({ type: "box", width: 5, height: 5, color: "fg", style: { when: 5 } }))).root.children[0].style.when, 5, "nor is a style's `when`");

/* a misspelt paint key in a size-class patch is named as on the node */
assert.ok(check(doc(col({ type: "box", width: 5, height: 5, when: { compact: { backgroundColor: "fg" } } }))).some((f) => f.rule === "paint-spelling" && f.fix === "Write `background-color`"), "the same hint inside a patch");

/* a library written with paint on its nodes is read as a document is, and resolves to the panel's format */
const libraries = loadLibs([new URL("./fixtures/lib", import.meta.url).pathname]);
const painted = structuredClone(libraries.find((l) => l.lib === "demo" && l.version === "1.0.0"));
painted.components.tile.root.children[1].color = "fg";
const withLib = { ...doc(col({ type: "d.tile", id: "a", name: "A" })), use: { d: "demo@1" } };
assert.deepEqual(check(withLib, { libs: [...libraries.filter((l) => l.lib !== "demo"), painted] }).filter((f) => f.severity === "error"), [], "a library's paint on its node is accepted");
const resolved = resolve(withLib, [...libraries.filter((l) => l.lib !== "demo"), painted]).doc;
assert.deepEqual(Object.values(resolved.components).flatMap((c) => c.root.children ?? []).find((n) => n.type === "label").style, { color: "fg" }, "and the resolved document carries it in `style`");

/* where a finding lands: on the key the author wrote */
const bad = first(doc(col({ type: "box", width: 5, height: 5, "border-radius": "x" })), "schema");
assert.ok(bad && bad.path.endsWith("border-radius") && !bad.path.includes("style") && !bad.where.includes("style"), `a bad value is placed on the node's key: ${bad && bad.where}`);
const inline = first(doc(col({ type: "box", width: 5, height: 5, "fill-level": 20, "background-color": "surface-1" })), "fill");
assert.ok(inline && inline.where === "root/0" && inline.message.startsWith("this node "), `a style-wide finding speaks of the node: ${inline && inline.message}`);
assert.ok(!first(doc(col({ type: "box", width: 5, height: 5, "background-color": "{mix(#081021, 'accent', c)}" })), "schema"), "a colour follows the state");
assert.ok(first(doc(col({ type: "box", width: 5, height: 5, while: [{ state: "pressed", "background-color": "{c}" }] })), "schema"), "a look's colour does not");

/* the note: written once, with the count, and only for a `style` the author wrote */
const note = check(inStyle).filter((f) => f.rule === "style-object");
assert.equal(note.length, 1, "one note");
assert.ok(note[0].severity === "info" && note[0].message.startsWith("2 nodes write paint in a `style` object (4 keys)") && note[0].where === "root/0" && note[0].fix.includes("lumilangcheck --fix"), note[0].message);
assert.deepEqual(check(onNode).filter((f) => f.rule === "style-object"), [], "none when the paint is on the node");

/* --fix: style onto the node */
const old = doc(col({ type: "label", text: "a", color: "accent", style: { font: "title", width: 9, "text-align": "end", "background-color": "surface-2", when: { compact: { font: "label", width: 5 } } } }));
const fixed = styleToNode(old);
assert.deepEqual(fixed.doc.root.children[0], { type: "label", text: "a", color: "accent", font: "title", width: 9, "text-align": "end", "background-color": "surface-2", when: { compact: { font: "label", width: 5 } } }, "paint and own keys move, patches with them, written in kebab-case");
assert.equal(fixed.kept.length, 0);
assert.equal(sorted(lifted(styleToNode(old, { layout: false }).doc)), sorted(lifted(old)), "paint only moves, and the panel's format is the same");
assert.equal(sorted(lifted(styleToNode(inStyle, { layout: false }).doc)), sorted(inStyle), "the round trip is byte-identical (keys sorted)");
const dead = styleToNode(doc(col({ type: "box", width: 7, height: 7, style: { width: 3, when: { compact: { width: 1 } } } })));
assert.deepEqual([dead.dropped, dead.doc.root.children[0].width, dead.doc.root.children[0].style], [2, 7, undefined], "a style key the node says itself is dead and dropped");
const held = styleToNode(doc(col({ type: "box", height: 7, when: { round: { width: 2 } }, style: { width: 3 } })));
assert.deepEqual(held.kept, [{ path: "root/0", key: "width", size: null }], "an own key the node patches stays in its style");
assert.deepEqual(styleToNode(doc(col({ type: "label", text: "a", style: { padding: "1mm" } }))).kept.map((k) => k.key), ["padding"], "a key its kind lacks stays in its style");
const flipped = styleToNode(doc(col({ type: "box", width: 5, height: 5, color: "fg", style: { when: { compact: { color: "danger" } } } }))).doc.root.children[0];
assert.deepEqual([flipped.color, flipped.when], ["fg", undefined], "a style patch under the node's own value is dead and does not become a node patch over it");
const apart = styleToNode(doc(col({ type: "box", width: 5, height: 5, when: { round: { color: "fg" } }, style: { when: { compact: { color: "danger" } } } }))).doc.root.children[0];
assert.deepEqual(apart.style, { when: { compact: { color: "danger" } } }, "a style patch for another size than the node's own stays where it is");
assert.doesNotThrow(() => styleToNode(doc(col({ type: "box", width: 5, height: 5, while: 5, style: { while: [{ state: "pressed", opacity: 50 }] } }))), "a malformed own `while` does not stop the migration");
const w1 = styleToNode(doc(col({ type: "box", width: 5, height: 5, while: [{ state: "pressed", opacity: 50 }], style: { while: [{ state: "checked", opacity: 80 }] } }))).doc.root.children[0].while;
assert.deepEqual(w1.map((e) => e.state), ["checked", "pressed"], "a style's looks come before the node's own, as the panel layers them");
const many = Array.from({ length: 10 }, (_, i) => ({ state: "pressed", opacity: i }));
assert.equal(styleToNode(doc(col({ type: "box", width: 5, height: 5, while: many, style: { while: many } }))).kept[0].key, "while", "looks past the limit stay apart");
assert.equal(styleToNode(old).doc.root.children[0].style, undefined, "an emptied style is gone");

/* the command */
const dir = mkdtempSync(join(tmpdir(), "paint-"));
const file = join(dir, "d.lumi.json");
writeFileSync(file, `${JSON.stringify(inStyle, null, "\t")}\n`);
const cli = (...args) => spawnSync("node", [new URL("./cli.js", import.meta.url).pathname, ...args], { encoding: "utf8" });
const run = cli(file, "--fix");
assert.match(run.stdout, /style-object: 4 keys moved onto their nodes, 0 dead copies dropped, 0 left in a style/);
const written = readFileSync(file, "utf8");
assert.ok(written.startsWith('{\n\t"lumilang"') && written.endsWith("}\n"), "the file keeps its indent and last newline");
assert.equal(sorted(JSON.parse(written)), sorted(styleToNode(inStyle).doc), "and holds the migration");
assert.equal(run.status, 0, "and the result is checked");
const emit = cli(file, "--emit");
assert.equal(sorted(JSON.parse(emit.stdout)), sorted(inStyle), "--emit prints what the panel reads");
assert.equal(cli(file, "--fix", "--emit").status, 2, "the two are exclusive");
// A shell pipe, as python's subprocess gives: node's own `input` is a socket, which /dev/stdin cannot open.
const piped = spawnSync("sh", ["-c", 'cat "$1" | node "$2" /dev/stdin --emit', "sh", file, new URL("./cli.js", import.meta.url).pathname], { encoding: "utf8" });
assert.equal(piped.status, 0, `--emit reads a pipe once: ${piped.stderr}`);
assert.equal(piped.stdout, emit.stdout, "and prints what it prints for the file");
const wrong = join(dir, "wrong.lumi.json");
{
  writeFileSync(wrong, JSON.stringify(doc(col({ type: "box", width: 5, height: 5, class: "c" }), { classes: { c: { min_width: 5 } } })));
  const snaked = cli(wrong, "--emit");
  assert.ok(snaked.status === 1 && snaked.stdout === "" && snaked.stderr.includes("--fix"), "--emit converts no spelling: snake_case is sent to --fix");
}
writeFileSync(wrong, JSON.stringify(doc(col({ type: "label", text: "a", backgroundColor: "accent" }))));
const refused = cli(wrong, "--emit");
assert.ok(refused.status === 1 && refused.stdout === "" && refused.stderr.includes("Write `background-color`"), "--emit prints nothing for a key it cannot move, and says which");
const twiceText = '{"lumilang":1,"id":"p","root":{"type":"box","width":5,"height":5,"width":6,"style":{"color":"fg"}}}';
writeFileSync(wrong, twiceText);
const kept = cli(wrong, "--fix");
assert.ok(readFileSync(wrong, "utf8") === twiceText && kept.status === 1 && kept.stdout.includes("duplicate-key"), "--fix leaves a file that names a member twice as it is, and the check refuses it");
writeFileSync(wrong, "{ not json");
cli(wrong, "--fix");
assert.equal(readFileSync(wrong, "utf8"), "{ not json", "--fix leaves a file that is not JSON as it is");
writeFileSync(wrong, `${JSON.stringify(inStyle, null, 2).replace(/\n/g, "\r\n")}\r\n`);
cli(wrong, "--fix");
assert.ok(readFileSync(wrong, "utf8").includes("\r\n") && !/[^\r]\n/.test(readFileSync(wrong, "utf8")), "--fix keeps CRLF line endings");
const spaced = JSON.stringify(styleToNode(onNode).doc).replace(/,/g, ",   ");
writeFileSync(wrong, spaced);
cli(wrong, "--fix");
assert.equal(readFileSync(wrong, "utf8"), spaced, "--fix with nothing to move does not rewrite the file");

/* a key its kind never reads is refused where the author wrote it (the key-per-kind rule), not as a warning about a style */
const unread = first(doc(col({ type: "label", text: "a", "arc-color": "accent" })), "kind-key");
assert.ok(unread && unread.severity === "error" && unread.where === "root/0" && unread.property[0] === "arc-color" && unread.message.startsWith("a label never reads `arc-color`"), `${unread && unread.message}`);
assert.equal(first(doc(col({ type: "label", text: "a", style: { "arc-color": "accent" } })), "kind-key").severity, "warning", "the same key in a style stays the warning it is");

/* a fix that does not touch the renamed keys stays a fix; one on a renamed key is not offered */
const kebab = check(doc(col({ type: "box", "max-width": 9, height: 5, width: "20px", color: "fg" }))).find((f) => f.fix_ops);
assert.ok(kebab && kebab.fix_ops[0].path === "/root/children/0/width", "a safe fix on another key of the node is kept");
assert.ok(check(doc(col({ type: "box", "max-width": 9, height: 5, width: 5 }))).every((f) => f.severity === "info" || f.rule !== "schema"), "kebab-case is a key of the language");

/* every multi-word language key in snake_case is read as its kebab-case word, wherever it is written, and an author's own names are left alone */
const everywhere = doc(col({ type: "label", text: "a", text_align: "end", max_lines: 2, margin_left: "1mm" }, { type: "scale", width: 20, height: 20, scale_color: "outline", scale_mode: "ticks" }), { classes: { btn: { border_radius: "1mm" } }, state: { fill_level: 3 } });
const asKebab = liftPaint(everywhere).doc;
assert.equal(asKebab.classes.btn["border-radius"], "1mm", "a class's keys are read as kebab-case");
assert.equal(asKebab.state.fill_level, 3, "a state key is the author's and stays");
assert.equal(asKebab.root.children[0]["margin-left"], "1mm");
assert.equal(asKebab.root.children[1]["scale-mode"], "ticks", "a node-only key too");
assert.deepEqual(check(everywhere).filter((f) => f.severity !== "info" && f.rule !== "style-key-snake").map((f) => f.rule), check(asKebab).filter((f) => f.severity !== "info").map((f) => f.rule), "the same verdict as the kebab-case spelling, and a warning that the panel reads only kebab-case");
assert.equal(first(everywhere, "style-key-snake")?.severity, "warning", "which an editor shows");
assert.ok(first(doc(col({ type: "box", width: 5, height: 5, border_radius: "1mm", "border-radius": "2mm" })), "key-twice"), "a key written in both spellings is refused");
assert.equal(sorted(styleToNode(everywhere).doc), sorted(styleToNode(asKebab).doc), "--fix writes every language key in kebab-case, and an author's name as it is");
assert.deepEqual(styleToNode(styleToNode(asKebab).doc).doc, styleToNode(asKebab).doc, "--fix twice changes nothing");

/* snake_case enum values are read as kebab-case too, where the schema gives the key that enum; free text is never rewritten */
const vals = doc(col({ type: "row", width: "fill", height: 9, justify: "space_between", children: [{ type: "box", width: 5, height: 5, background_color: "surface_2", gradient_direction: "to_right" }, { type: "label", text: "surface_2 on_accent", id: "surface_1" }] }), { layers: [{ id: "s", dismiss: "tap_outside", root: { type: "box", width: 5, height: 5, on: { dismiss: "close_sheet" } } }] });
const read = liftPaint(vals).doc, rowOut = read.root.children[0];
assert.equal(rowOut.justify, "space-between", "an enum value is read as kebab-case");
assert.deepEqual(rowOut.children[0].style, { "background-color": "surface-2", "gradient-direction": "to-right" }, "in a style too");
assert.equal(rowOut.children[1].text, "surface_2 on_accent", "free text is left alone");
assert.equal(rowOut.children[1].id, "surface_1", "an id is the author's");
assert.equal(read.layers[0].dismiss, "tap-outside", "a layer's dismiss is an enum");
assert.equal(read.layers[0].root.on.dismiss, "close_sheet", "an event named dismiss takes free text");
assert.ok(first(vals, "style-key-snake"), "snake_case values are read, with a note");
const placed = doc(col({ type: "knob", id: "k", min_width: "9mm", fill_level: 3 }), { components: { knob: { params: { fill_level: 1 }, root: { type: "box", width: 5, height: 5 } } } });
assert.deepEqual(Object.keys(liftPaint(placed).doc.root.children[0]), ["type", "id", "min-width", "fill_level"], "an instance's placement is the language's, its parameters the author's");
assert.equal(lifted(doc(col({ type: "label", text: "a", background_color: "accent" }))).root.children[0].style["background-color"], "accent", "paint in snake_case is lifted under its kebab-case word");
{
  /* the snake_case finding's renames apply as written, a word under a renamed key included */
  const snake = doc(col({ type: "box", background_color: "accent", transition_property: ["background_color"], transition_duration: 200 }));
  const found = check(snake).find((f) => f.rule === "style-key-snake");
  const mended = applyOperations(snake, found.fix_ops);
  assert.ok(found.fix_safe && mended, "the renames are one safe fix that applies");
  assert.deepEqual(Object.keys(mended.root.children[0]).sort(), ["background-color", "transition-duration", "transition-property", "type"], "every key is renamed");
  assert.deepEqual(mended.root.children[0]["transition-property"], ["background-color"], "and the word under a renamed key");
}
{
  /* a key that got a new name is read under the old one, with a warning that names the new one and a safe fix (FMT-4) */
  const graph = (key, trend = { value: { $: "v" }, count: 4 }) => doc(col({ type: "line", id: "t", width: 50, height: 20, [key]: trend }));
  const old = graph("poc-trend"), told = check(old).filter((f) => f.rule === "old-name");
  assert.deepEqual(check(graph("trend")).filter((f) => f.severity !== "info"), [], "`trend` is a key of a line");
  assert.deepEqual(check(old).filter((f) => f.severity !== "info").map((f) => f.rule), ["old-name"], "the old name costs one warning, and no refusal");
  assert.deepEqual([told[0].severity, told[0].property], ["warning", ["poc-trend"]]);
  assert.match(`${told[0].message}. ${told[0].fix}`, /`poc-trend` is now called `trend`.*Write `trend`/);
  assert.deepEqual(fixDocument(old).doc, graph("trend"), "--fix writes the new name");
  assert.deepEqual(liftPaint(old).doc, graph("trend"), "and so does what a panel is sent");
  assert.ok(first(graph("poc-trend", { value: { $: "v" }, count: 33 }), "schema"), "what the old name holds is still held to the schema");
  assert.ok(first(doc(col({ type: "line", width: 50, height: 20, trend: { value: { $: "v" } }, "poc-trend": { value: { $: "v" } } })), "key-twice"), "both names at once are refused");
}
console.log("test_paint_on_node: ok");
