/* Holes the checker once left open, each refused with the replacement to write. `node test_checker_holes.mjs`;
 * `--mutants` plants one slip per gate in a copy of the package and requires this test to go red on it. */
import { pool, runNode } from "./slippool.mjs";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = process.env.LUMILANGCHECK_UNDER_TEST ?? HERE;
const { check, checkMotion, checkSystemVerbs, line, SET_KEYS_MAX, REPEAT_COUNT_MAX } = await import(pathToFileURL(join(PACKAGE, "lumilangcheck.js")).href);
const schema = JSON.parse(readFileSync(join(PACKAGE, "lumilang.schema.json"), "utf8"));

const failures = [];
const expect = (name, ok, detail = "") => { if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ""}`); };
const clone = (value) => JSON.parse(JSON.stringify(value));

/* The audit's dimmer: a slider, a value label and two buttons that set `level`. */
const DIMMER = {
  lumilang: 1, id: "dimmer",
  classes: { btn: { "background-color": "surface-2", color: "fg", font: "label" } },
  root: { type: "col", width: "fill", height: "fill", padding: "3mm", gap: "2mm", justify: "center", children: [
    { type: "label", id: "title", text: "Living room lamp", style: { font: "title" } },
    { type: "row", width: "fill", gap: "3mm", align: "center", children: [
      { type: "slider", id: "lvl", width: "fill", height: "9mm", value: { $: "level", min: 0, max: 100 }, on: { change: "lamp.level" } },
      { type: "label", id: "lvlv", width: "10mm", text: { $: "level", min: 0, max: 100, step: 1 } }] },
    { type: "row", width: "fill", gap: "3mm", children: [
      { type: "button", id: "off", class: "btn", text: "Off", width: "fill", height: "10mm", on: { tap: { set: { level: 0 }, emit: "lamp.off" } } },
      { type: "button", id: "full", class: "btn", text: "Full", width: "fill", height: "10mm", on: { tap: { set: { level: 100 }, emit: "lamp.full" } } }] },
  ] },
};
const STATE = { level: 40 };
const OFF_BUTTON = (doc) => doc.root.children[2].children[0];
const mutant = (change) => { const doc = clone(DIMMER); change(doc); return doc; };
const findings = (doc, options = {}) => check(doc, { state: STATE, ...options }).filter((finding) => finding.severity !== "info");
const errorsOf = (doc, options) => findings(doc, options).filter((finding) => finding.severity === "error");
const refusedWith = (name, doc, rule, texts, options) => {
  const found = errorsOf(doc, options).filter((finding) => finding.rule === rule);
  expect(name, found.length > 0, `no '${rule}' error; got ${JSON.stringify(errorsOf(doc, options).map(line))}`);
  for (const text of texts) expect(name, found.some((finding) => line(finding).includes(text)), `no '${text}' in ${JSON.stringify(found.map(line))}`);
};
/* One check on its own, where a manifest is needed: findings as strings. */
const alone = (checker, doc, manifest) => { const found = []; checker(doc, manifest, found); return found.filter((finding) => finding.severity === "error").map(line); };
const accepted = (name, doc, options) => {
  const found = errorsOf(doc, options);
  expect(name, found.length === 0, JSON.stringify(found.map(line)));
};

expect("the dimmer itself is accepted", errorsOf(DIMMER).length === 0, JSON.stringify(errorsOf(DIMMER).map(line)));

// --- a `set` expression reads only declared state --------------------------------------------------
{
  const typo = (key = "levl") => mutant((doc) => { OFF_BUTTON(doc).on.tap.set.level = `{${key} + 1}`; });
  refusedWith("set expression typo is refused", typo(), "binding", ["'levl'", "Did you mean 'level'?"]);
  accepted("set expression reading a declared key", typo("level"));
  refusedWith("a hold's set expression typo is refused", mutant((doc) => {
    const button = OFF_BUTTON(doc); button.on = { hold: { set: { level: "{levl - 1}" } } };
  }), "binding", ["'levl'"]);
  refusedWith("a swipe's set expression typo is refused", mutant((doc) => {
    doc.on = { swipe: { left: { set: { level: "{levl - 1}" } } } };
  }), "binding", ["'levl'"]);
  accepted("a set expression reading a repeat's binding name", mutant((doc) => {
    doc.root.children.push({ type: "repeat", count: 2, binding: { item: "{levels}" }, children: [{ type: "button", id: "pick", text: "x", width: "fill", height: "10mm", on: { tap: { set: { level: "{item + 1}" } } } }] });
  }), { state: { level: 40, levels: [1, 2] } });
  accepted("a set expression calling a function", mutant((doc) => { OFF_BUTTON(doc).on.tap.set.level = "{clamp(level + 10, 0, 100)}"; }));
  refusedWith("a typo far from every key names no guess", typo("zzzzzz"), "binding", ["'zzzzzz'"]);
  expect("a far typo gets no 'Did you mean'", !errorsOf(typo("zzzzzz")).some((finding) => line(finding).includes("Did you mean")));
}

// --- one action writes at most the keys the device holds -----------------------------------------------
{
  const keys = (count) => Object.fromEntries(Array.from({ length: count }, (_, index) => [`k${index}`, 0]));
  const withKeys = (count) => mutant((doc) => { OFF_BUTTON(doc).on.tap.set = keys(count); });
  refusedWith("a set of 17 keys is refused", withKeys(17), "set-limit", ["17 keys", `${SET_KEYS_MAX}`]);
  accepted("a set of 16 keys is accepted", withKeys(16), { state: undefined });
  refusedWith("a swipe's set of 17 keys is refused", mutant((doc) => { doc.on = { swipe: { left: { set: keys(17) } } }; }), "set-limit", ["17 keys"], { state: undefined });
  refusedWith("a set of 17 keys in a layer is refused", mutant((doc) => {
    doc.layers = [{ id: "sheet", root: { type: "col", width: "fill", height: "fill", children: [{ type: "button", id: "go", text: "x", width: "fill", height: "10mm", on: { tap: { set: keys(17) } } }] } }];
  }), "set-limit", ["17 keys"], { state: undefined });
  expect("the set limit is 16", SET_KEYS_MAX === 16);
}

// --- the way out is the system's -------------------------------------------------------------------
{
  const emits = (verb) => mutant((doc) => { OFF_BUTTON(doc).on = { tap: verb }; });
  for (const verb of ["home", "exit", "quit", "sys.home", "app.exit"]) refusedWith(`emit '${verb}' is refused`, emits(verb), "system-verb", [`\`${verb}\``, "nav"]);
  for (const verb of ["alarm.home", "mode.home", "lamp.home", "door.exit"]) accepted(`a domain's own verb '${verb}'`, emits(verb));
  refusedWith("emit written as an object is refused", emits({ emit: "home" }), "system-verb", ["`home`"]);
  refusedWith("a hold's emit is refused", mutant((doc) => { OFF_BUTTON(doc).on = { hold: "quit" }; }), "system-verb", ["`quit`"]);
  accepted("a verb that only contains the word", emits("homepage.open"));
  accepted("nav to a document named home", emits({ nav: "home" }));
  accepted("a verb in the nav namespace", emits("nav.home"));
  expect("the system's own document may emit it", alone(checkSystemVerbs, emits("home"), { kind: "system" }).length === 0);
  expect("an app document may not", alone(checkSystemVerbs, emits("home"), { kind: "app" }).length === 1);
}

// --- a motion names a kind the panel draws ---------------------------------------------------------
{
  const moving = (kind) => mutant((doc) => { doc.root.children.push({ type: "line", id: "wire", width: "fill", height: "6mm", points: [[0, 50], [100, 50]], motion: { kind } }); });
  const warned = (doc) => findings(doc).filter((finding) => finding.rule === "motion-kind" && finding.severity === "warning").map(line);
  expect("a misspelt motion kind is warned of with the nearest kind", warned(moving("flwo")).some((text) => text.includes("'flwo'") && text.includes("Did you mean 'flow'?")), JSON.stringify(warned(moving("flwo"))));
  for (const kind of ["flow", "reveal", "none"]) accepted(`motion kind '${kind}'`, moving(kind));
  const warnedAlone = (kind, kinds) => { const found = []; checkMotion(moving(kind), { motion_kinds: kinds }, found); return found.filter((finding) => finding.rule === "motion-kind"); };
  expect("a misspelt advertised kind is warned of", warnedAlone("sparkel", ["sparkle"]).length === 1);
  expect("the advertised kind itself is not", warnedAlone("sparkle", ["sparkle"]).length === 0);
  expect("a kind far from the known ones is not", warnedAlone("rain", ["flow"]).length === 0);
}

// --- a drag's flags are state keys ---------------------------------------------------------------------
{
  const dragging = (flags) => mutant((doc) => {
    doc.root.children.push({ type: "box", id: "knob", width: "20mm", height: "10mm", drag: { x: { set: "level", min: 0, max: 100 }, ...flags } });
  });
  accepted("a drag with a valid pressed key", dragging({ pressed: "held" }));
  for (const flag of ["pressed", "past"]) {
    const bad = mutant((doc) => {
      doc.root.children.push({ type: "box", id: "knob", width: "20mm", height: "10mm", drag: { x: { set: "level", min: 0, max: 100, threshold: 50 }, [flag]: "Bad-Name" }, on: { threshold: "lamp.over" } });
    });
    refusedWith(`drag.${flag} with a bad key name is refused`, bad, "drag", [`drag.${flag}`, "Bad-Name"]);
  }
}

// --- a drag with no part reports nothing, so an event stated on it is refused ---------------------------
{
  const held = (on) => mutant((doc) => {
    doc.root.children.push({ type: "box", id: "talk", width: "20mm", height: "10mm", drag: { pressed: "talking" }, ...(on ? { on } : {}) });
  });
  accepted("a drag of pressed alone", held());
  for (const event of ["drag", "drag-end", "drag-cancel"]) {
    refusedWith(`on.${event} on a drag with no part is refused`, held({ [event]: "talk.stop" }), "drag", [`on.${event}`, "never sends it"]);
  }
}

// --- a drag event only reports: a set beside its emit is never written ----------------------------------
{
  const reporting = (event, action) => mutant((doc) => {
    doc.root.children.push({ type: "box", id: "knob", width: "20mm", height: "10mm", drag: { x: { set: "level", min: 0, max: 100 } }, on: { [event]: action } });
  });
  for (const event of ["drag", "drag-end", "drag-cancel"]) {
    accepted(`on.${event} with an emit`, reporting(event, { emit: "lamp.level" }));
    refusedWith(`on.${event} with a set beside its emit is refused`, reporting(event, { emit: "lamp.level", set: { done: 1 } }), "drag", [`on.${event}`, "writes nothing", "`pressed`", "`release`", "`step`"]);
  }
}

// --- repeat counts: schema, checker and panel agree on 0 to 255 -----------------------------------
{
  const repeating = (count) => mutant((doc) => { doc.root.children.push({ type: "repeat", count, children: [{ type: "box", width: 3, height: 3 }] }); });
  expect("the schema's repeat count is 0 to 255", schema.$defs.node_repeat.properties.count.minimum === 0 && schema.$defs.node_repeat.properties.count.maximum === 255);
  expect("the exported repeat limit is 255", REPEAT_COUNT_MAX === 255);
  for (const count of [0, 1, 17, 24, 255]) accepted(`repeat count ${count}`, repeating(count));
  for (const count of [-1, 256, 1.5, "3"]) {
    expect(`repeat count ${JSON.stringify(count)} is refused`, errorsOf(repeating(count)).length > 0);
  }
}

// --- a percent holds hundredths: "1.5%" is a size, shares add up exactly ---------------------------
{
  const shares = (...widths) => mutant((doc) => { doc.root.children.push({ type: "row", width: "fill", height: "5mm", children: widths.map((width) => ({ type: "box", width, height: "5mm" })) }); });
  const spills = (doc) => findings(doc).filter((finding) => finding.rule === "percent");
  for (const width of ["1.5%", "0.01%", "33.33%", "99.99%", "100.00%"]) accepted(`width ${width}`, shares(width));
  const thirds = spills(shares("33.34%", "33.33%", "33.33%")), over = spills(shares("50.5%", "50%"));
  expect("three thirds in hundredths do not spill", thirds.length === 0, JSON.stringify(thirds.map(line)));
  expect("half a percent over the whole spills", over.some((finding) => line(finding).includes("100.5%")), JSON.stringify(over.map(line)));
  for (const width of ["0%", "0.00%", "100.01%", "101%", "1.555%"]) expect(`width ${width} is refused`, errorsOf(shares(width)).length > 0);
}

// --- fill-color paints a polygon: on any other kind it is said, with the key that paints it --------
{
  const painted = (type, style, extra = {}) => mutant((doc) => { doc.root.children.push({ type, id: "p", ...extra, style }); });
  const said = (doc) => findings(doc).filter((finding) => finding.rule === "paint").map(line);
  const box = said(painted("box", { "fill-color": "accent" }, { width: "5mm", height: "5mm" }));
  expect("a box's fill-color is said", box.some((text) => text.includes("Write `background-color`")), JSON.stringify(box));
  const label = said(painted("label", { "fill-color": "accent" }, { text: "x" }));
  expect("a label's fill-color names color", label.some((text) => text.includes("Write `color`")), JSON.stringify(label));
  const snake = said(mutant((doc) => { doc.root.children.push({ type: "box", id: "p", width: "5mm", height: "5mm", style: { fill_color: "accent" } }); }));
  expect("a snake_case fill_color is said too", snake.length === 1, JSON.stringify(snake));
  const classed = mutant((doc) => { doc.classes.ink = { "fill-color": "accent" }; doc.root.children[0].class = "ink"; });
  expect("a class's fill-color is said", said(classed).length === 1, JSON.stringify(said(classed)));
  expect("a polygon's fill-color is its own", said(painted("polygon", { "fill-color": "accent" }, { width: "5mm", height: "5mm", points: [[0, 0], [100, 0], [50, 100]] })).length === 0);
  expect("a class shared with polygons sets both", said(painted("box", { "fill-color": "accent", "background-color": "accent" }, { width: "5mm", height: "5mm" })).length === 0);
  expect("a bar's fill-color is said beside a track's colour", said(painted("bar", { "fill-color": "accent", "background-color": "accent" }, { width: "5mm", height: "5mm", value: 40 })).length === 1);
  expect("fill-pattern marks read it", said(painted("box", { "fill-color": "accent", "fill-pattern": "dots" }, { width: "5mm", height: "5mm" })).length === 0);
}

// --- a drawing with no size draws nothing: refused, with the size to add (#3722, #3712) ------------
{
  const group = (extra = {}) => ({ type: "shapes", id: "art", ...extra, children: [{ type: "box", width: "20mm", height: "20mm", style: { "background-color": "accent" } }] });
  const placed = (node, parent = "box", extra = {}) => mutant((doc) => { doc.root = { type: parent, width: "fill", height: "fill", ...extra, children: [node] }; });
  const fixOf = (doc, rule) => errorsOf(doc).find((finding) => finding.rule === rule)?.fix_ops;
  refusedWith("a shapes group with no size in a box is refused", placed(group()), "shapes", ["no width and no height", 'width "fill" and height "fill"']);
  expect("its fix adds both sizes", JSON.stringify(fixOf(placed(group()), "shapes")) === JSON.stringify([
    { op: "add", path: "/root/children/0/width", value: "fill" }, { op: "add", path: "/root/children/0/height", value: "fill" }]), JSON.stringify(fixOf(placed(group()), "shapes")));
  refusedWith("a shapes group with no size as the root is refused", mutant((doc) => { doc.root = group(); }), "shapes", ["no width and no height"]);
  refusedWith("a shapes group with no height in a col is refused", placed(group(), "col"), "shapes", ["no height:", 'height "fill"']);
  accepted("a shapes group that grows in a col", placed(group({ grow: 1 }), "col"));
  accepted("a shapes group sized fill", placed(group({ width: "fill", height: "fill" })));
  accepted("a shapes group sized by its class", mutant((doc) => { doc.classes.art = { width: "30mm", height: "30mm" }; doc.root = { type: "box", width: "fill", height: "fill", children: [group({ class: "art" })] }; }));
  accepted("a shapes group sized in a size-class patch", placed(group({ when: { compact: { width: "fill", height: "fill" } } })));
  const line = (type, extra = {}) => ({ type, id: "mark", points: [[0, 0], [100, 100], [0, 100]].slice(0, type === "line" ? 2 : 3), style: { "stroke-color": "fg" }, ...extra });
  refusedWith("a line with points and no size is refused", placed(line("line")), "line", ["no width or height", "speck"]);
  expect("its fix adds both sizes", fixOf(placed(line("line")), "line")?.length === 2, JSON.stringify(fixOf(placed(line("line")), "line")));
  refusedWith("a polygon with points and no size in a col is refused", placed(line("polygon"), "col"), "line", ["polygon has `points`"]);
  accepted("a line with points and a width", placed(line("line", { width: "fill" })));
  accepted("a line with points that grows in a row", placed(line("line", { grow: 1 }), "row"));
  accepted("a line with points in a shapes group, sized by the group", placed(group({ width: "fill", height: "fill", children: [line("line")] })));
}

// --- `at` is percent of the box: a `%` or `mm` on a number in its expression is refused (#3825, UI-139) -----
{
  const placed = (position, wrap = (box) => box) => mutant((doc) => { doc.root = { type: "box", width: "fill", height: 40, children: [wrap({ type: "box", width: 10, height: 10, at: position })] }; });
  const repeated = (position) => placed(position, (box) => ({ type: "repeat", count: 3, children: [box] }));
  const unitless = (name, doc, token, key) => refusedWith(name, doc, "unit", [`\`${token}\``, `\`${key}\``, "percent of the box"]);
  unitless("a % in at.x is refused", placed({ x: "{50%}", y: 50 }), "50%", "at.x");
  unitless("a mm in at.x is refused", placed({ x: "{10mm}", y: 50 }), "10mm", "at.x");
  unitless("a % in at.y is refused", placed({ x: 50, y: "{20%}" }), "20%", "at.y");
  unitless("a % in a repeat's step is refused", repeated({ x: "{i * 30%}", y: 50 }), "30%", "at.x");
  unitless("a mm in an array position is refused", placed(["{10mm}", 50]), "10mm", "at.x");
  unitless("a % in a radius is refused", placed({ radius: "{30%}", angle: 90 }), "30%", "at.radius");
  unitless("a % in a function argument is refused", repeated({ x: "{min(i * 20%, 90)}", y: 50 }), "20%", "at.x");
  expect("each unit is one finding", errorsOf(placed({ x: "{10% + 5mm}", y: "{5%}" })).filter((finding) => finding.rule === "unit").length === 3);
  accepted("the same step as a bare number", repeated({ x: "{i * 30}", y: 50 }));
  accepted("a modulo is not a unit", repeated({ x: "{i % 3 * 30 + 50 % 7}", y: "{i*5}" }));
  accepted("a bare coordinate", placed({ x: "{50}", y: 50 }));
  const shape = (position) => mutant((doc) => { doc.root = { type: "shapes", width: "fill", height: 40, children: [{ type: "label", text: "a", at: position }] }; });
  accepted("a mm in a shape's at is a length beside the group's w and h", shape(["{(w / 2 + 2mm) * 100 / w}", 50]));
  unitless("a % in a shape's at is refused", shape(["{50%}", 50]), "50%", "at.x");
  accepted("a % in a width stays a size", mutant((doc) => { doc.root = { type: "box", width: "{50%}", height: "{10mm}", children: [] }; }));
  accepted("a % in a points coordinate stays a position unit", mutant((doc) => { doc.root = { type: "box", width: "fill", height: 40, children: [{ type: "line", id: "ln", width: "fill", height: "fill", style: { "stroke-color": "fg" }, points: [["{10%}", 0], [100, 100]] }] }; }));
}

// --- a state value of another kind than the place that reads it is refused (#3824, UI-142) -----------------
{
  const placed = (node) => mutant((doc) => { doc.root = { type: "box", width: "fill", height: 40, children: [{ width: 20, height: 10, ...node }] }; });
  const polygon = (extra) => ({ type: "polygon", width: 20, height: 10, points: [[10, 10], [90, 10], [90, 50]], ...extra });
  const wrong = (name, node, found, wanted = "number", key = "s", value = "hello") =>
    refusedWith(name, placed(node), "state-kind", [`'${key}'`, `a ${found} in the state`, `takes a ${wanted}`], { state: { [key]: value } });
  const right = (name, node, value, key = "s") => accepted(name, placed(node), { state: { [key]: value } });
  wrong("a string in a width is refused", { type: "box", width: "{s}" }, "string");
  wrong("a string in a height is refused", { type: "box", height: "{s}" }, "string");
  wrong("a boolean in a width is refused", { type: "box", width: "{s}" }, "boolean", "number", "s", true);
  wrong("a null in a width is refused", { type: "box", width: "{s}" }, "null", "number", "s", null);
  wrong("a list in a width is refused", { type: "box", width: "{s}" }, "list", "number", "s", [1]);
  wrong("a string in hidden is refused", { type: "box", hidden: "{s}" }, "string");
  wrong("a boolean in hidden is refused", { type: "box", hidden: "{s}" }, "boolean", "number", "s", true);
  wrong("a string in disabled is refused", { type: "button", text: "x", disabled: "{s}" }, "string");
  wrong("a string in checked is refused", { type: "box", checked: { $: "s" } }, "string");
  wrong("a string in a bar's value is refused", { type: "bar", value: { $: "s", min: 0, max: 100 } }, "string");
  wrong("a string in a slider's value is refused", { type: "slider", value: { $: "s", min: 0, max: 100 } }, "string");
  wrong("a string in a toggle's value is refused", { type: "toggle", value: { $: "s" } }, "string");
  wrong("a string in a rotation is refused", polygon({ rotate: "{s}" }), "string");
  wrong("a string in an at coordinate is refused", { type: "box", at: { x: "{s}", y: 50 } }, "string");
  wrong("a string in an array position is refused", { type: "box", at: ["{s}", 50] }, "string");
  wrong("a string in a polar radius is refused", { type: "box", at: { radius: "{s}", angle: 90 } }, "string");
  wrong("a string an expression reads is refused", { type: "box", width: "{s * 2}" }, "string");
  wrong("a string a text's expression reads is refused", { type: "label", text: "{s * 2}" }, "string");
  wrong("a string a flag's expression reads is refused", { type: "box", hidden: "{s > 1}" }, "string");
  wrong("a string an at expression reads is refused", { type: "box", at: { x: "{min(s, 90)}", y: 50 } }, "string");
  wrong("a string in a variant's flag is refused", { type: "box", hidden: false, when: { round: { hidden: "{s}" } } }, "string");
  wrong("a number in an image's name is refused", { type: "image", alt: "x", src: { $: "s" } }, "number", "string or an object", "s", 7);
  wrong("a boolean in an image's name is refused", { type: "image", alt: "x", src: { $: "s" } }, "boolean", "string or an object", "s", false);
  right("a number in a width", { type: "box", width: "{s}" }, 30);
  right("a number in hidden, with its comparison", { type: "box", hidden: "{s == 0}" }, 0);
  right("a number in a bar's value", { type: "bar", value: { $: "s", min: 0, max: 100 } }, 40);
  right("a number an expression reads", { type: "box", width: "{s * 2}" }, 4);
  right("a string in an image's name", { type: "image", alt: "x", src: { $: "s" } }, "mdi:lock");
  right("an object in an image's name", { type: "image", alt: "x", src: { $: "s" } }, { data: "AAAA" });
  right("a number as the condition of a picked image name", { type: "image", alt: "x", src: "{s ? 'mdi:lock' : 'mdi:lock-open'}" }, 1);
  right("a string in a label's text", { type: "label", text: "{s}" }, "hello");
  right("a string in a text field's value", { type: "input", id: "name", value: { $: "s" } }, "hello");
  accepted("a list a repeat's binding reads", mutant((doc) => { doc.root = { type: "col", width: "fill", height: 40, children: [{ type: "repeat", count: 2, binding: { item: "{s}" }, children: [{ type: "box", width: "{item}", height: 10 }] }] }; }), { state: { s: [10, 20] } });
}

// --- a component's parameter of another kind than the place it fills is refused, naming the instance and the parameter (#3826, UI-142) -----
{
  const strip = (params, body, passed = {}, extra = {}) => mutant((doc) => {
    doc.components = { strip: { params, root: { type: "col", children: body } } };
    doc.root = { type: "col", width: "fill", height: 40, children: [{ type: "strip", id: "s1", ...passed }, ...(extra.after ?? [])] };
    if (extra.components) Object.assign(doc.components, extra.components);
  });
  const boxOf = (key, value) => ({ type: "box", width: 20, height: 10, [key]: value });
  const width = [boxOf("width", { param: "w" })];
  const text = [{ type: "label", text: { param: "t" } }];
  const named = (doc, code, options) => findings(doc, options).find((finding) => finding.data?.code === code);
  const blames = (name, doc, code, parameter, texts, options) => {
    const hit = named(doc, code, options);
    expect(name, hit && hit.path === "root/0" && hit.property?.[0] === parameter && hit.severity === "error", JSON.stringify(findings(doc, options).map(line)));
    for (const part of texts) expect(name, hit && line(hit).includes(part), `no '${part}' in ${JSON.stringify(hit && line(hit))}`);
  };
  blames("a string for a size names the instance and the parameter", strip({ w: 40 }, width, { w: "abc" }), "param-kind", "w", ["`w` of 'strip' s1", '"abc"', "`width` in the component"]);
  blames("an object for a size is refused", strip({ w: 40 }, width, { w: { foo: 1 } }), "param-kind", "w", ["an object"]);
  blames("a number for a text is refused", strip({ t: "hi" }, text, { t: 5 }), "param-kind", "t", ["`t` of 'strip' s1 is 5", "`text`"]);
  blames("a string a bound size would read as a state key is refused", strip({ w: 40 }, width, { w: "{s}" }), "param-state-kind", "w", ["`w` of 'strip' s1 reads 's', a string in the state", "`width` takes a number"], { state: { s: "x" } });
  blames("a string an expression reads is refused", strip({ x: 0 }, [boxOf("hidden", "{x * 1}")], { x: "abc" }), "param-expr-kind", "x", ["`x` of 'strip' s1 is \"abc\"", "an expression in the component reads as a number"]);
  blames("a boolean an expression reads is refused", strip({ x: 0 }, [boxOf("hidden", "{x * 1}")], { x: true }), "param-expr-kind", "x", ["is true"]);
  blames("a number the component reads as a text is refused", strip({ x: 0 }, [boxOf("hidden", "{x * 1}"), { type: "label", text: { param: "x" } }], { x: 3 }), "param-kind", "x", ["`x` of 'strip' s1 is 3", "`text`"]);
  const nested = (passed) => strip({ b: 0 }, [{ type: "inner", id: "n1", a: { param: "b" } }], passed, { components: { inner: { params: { a: 0 }, root: boxOf("hidden", { param: "a" }) } } });
  blames("a pass through two components names the instance that wrote it", nested({ b: "abc" }), "param-kind", "b", ["`b` of 'strip' s1", "`hidden`"]);
  const read = (state) => strip({ x: 0 }, [boxOf("hidden", "{x * 1}")], { x: "{s}" }, { state });
  refusedWith("a state string an expression reads through a parameter is refused, in the body, in the instance", read(), "state-kind", ["'s', a string in the state", "(in s1)"], { state: { s: "on" } });
  const twice = strip({ x: 0 }, [boxOf("hidden", "{x * x}")], { x: "abc" });
  twice.root.children = [{ type: "repeat", count: 3, children: [twice.root.children[0]] }];
  expect("a parameter misread twice, in three copies, is said once", findings(twice).filter((finding) => finding.data?.code === "param-expr-kind").length === 1, JSON.stringify(findings(twice).map(line)));
  const defaulted = strip({ x: "abc" }, [boxOf("hidden", "{x * 1}")]);
  expect("a default an expression reads names the definition", named(defaulted, "param-expr-kind")?.path === "components/strip" && line(named(defaulted, "param-expr-kind")).includes("the default of `x` in 'strip'"), JSON.stringify(findings(defaulted).map(line)));
  refusedWith("a bare expression passed for a text keeps its own refusal, in the body", strip({ t: "hi" }, text, { t: "{1 + 1}" }), "schema", ["this text cannot be calculated this way", "(in s1)"]);
  refusedWith("a fault inside a passed object stays where the body reads it", strip({ w: 40 }, [boxOf("hidden", { param: "w" })], { w: { $: "s", min: "x" } }), "schema", ["components/strip/root/0/hidden/min (in s1)"], { state: { s: 1 } });
  accepted("an expression passed for a size", strip({ w: 40 }, width, { w: "{50%}" }));
  accepted("a number an expression reads", strip({ x: 0 }, [boxOf("hidden", "{x * 1}")], { x: 3 }));
  accepted("a state number an expression reads through a parameter", read({ s: 1 }), { state: { s: 1 } });
  accepted("a size word for a size", strip({ w: 40 }, width, { w: "fill" }));
  const global = { lumilang: 1, id: "m", components: { c: { params: {}, root: { type: "label", text: "Not for {/name}" } } }, root: { type: "c", id: "a" } };
  accepted("a component's text that reads a global string, as a text outside a component does", global, { state: { name: "Wool" } });
  expect("a size word beside a number default is still said", findings(strip({ w: 40 }, width, { w: "fill" })).some((finding) => finding.data?.code === "param-default-kind"));
  expect("an error naming the parameter replaces the default's warning", !findings(strip({ w: 40 }, width, { w: "abc" })).some((finding) => finding.data?.code === "param-default-kind"));
}

// --- planted slips: each gate is red when its condition is gone -----------------------------------
/* `travel` on a knob, and on every other drag part in relative mode only: the engine reads it there and nowhere else (SPEC.md section 6). */
const TRAVEL_KNOB = (mode, part, keys = {}) => mutant((doc) => {
  doc.root.children.push({ type: "box", id: "dial", width: "20mm", height: "20mm",
    drag: { ...(mode ? { mode } : {}), [part]: { set: "level", min: 0, max: 100, ...keys, travel: "40mm" } } });
});
accepted("travel on a knob", TRAVEL_KNOB(undefined, "angle"));
accepted("travel on a relative radius part", TRAVEL_KNOB("relative", "radius"));
refusedWith("travel on a circled angle part", TRAVEL_KNOB("relative", "angle", { gesture: "circle" }), "drag", ["drag.angle circles and has `travel`"]);
refusedWith("travel on an absolute y part names the height", TRAVEL_KNOB("absolute", "y"), "drag", ["drag.y has `travel`", "the node's own height"]);
refusedWith("travel on an absolute radius part", TRAVEL_KNOB("absolute", "radius"), "drag", ["drag.radius has `travel`", "distance from the centre"]);

// --- a route port spelled as a word is refused with its letter, once (@req UI-37) -----------------------
{
  const wires = (from, to = "grid.w", more = []) => ({ lumilang: 1, id: "wires", root: { type: "row", children: [
    { type: "line", id: "link", route: { from, to } },
    { type: "box", id: "house", width: 40, height: 40 }, { type: "box", id: "grid", width: 40, height: 40 }, ...more] } });
  const said = (found) => found.filter((finding) => line(finding).includes("spells its port as a word"));
  accepted("a route with letter ports", wires("house.e"));
  for (const [word, letter] of [["top", "n"], ["right", "e"], ["bottom", "s"], ["left", "w"]]) {
    for (const spelled of [word, word.toUpperCase(), word[0].toUpperCase() + word.slice(1)]) {
      const found = errorsOf(wires(`house.${spelled}`));
      expect(`house.${spelled} is refused once with its letter`, found.length === 1 && found[0].rule === "route"
        && line(found[0]).includes(`route.from 'house.${spelled}' spells its port as a word`) && found[0].fix === `Replace '.${spelled}' with '.${letter}'`, JSON.stringify(found.map(line)));
    }
  }
  refusedWith("the `to` end too", wires("house.e", "grid.left"), "route", ["route.to 'grid.left' spells its port as a word", "Replace '.left' with '.w'"]);
  expect("both ends in one document", errorsOf(wires("house.top", "grid.left")).length === 2);
  refusedWith("a separator inside the word", wires("house.bot_tom"), "route", ["Replace '.bot_tom' with '.s'"]);
  const capital = errorsOf(wires("House.Top", "grid.Left"));
  expect("a capital id and a capital port are said in one pass, and the schema's bad name gives way", capital.length === 2 && capital.every((finding) => finding.rule === "route"), JSON.stringify(capital.map(line)));
  expect("a port word beside another schema refusal is still said", said(errorsOf(wires("house.top", "grid.w", [{ type: "box", id: "BAD" }]))).length === 1);
  accepted("an end that is the id of a node is left as written", wires("card.top", "grid.w", [{ type: "box", id: "card.top", width: 1, height: 1 }]));
  for (const end of ["house.center", "house.top_left", "house.top.n"]) {
    const found = errorsOf(wires(end));
    expect(`${end} is no port word`, found.length === 1 && line(found[0]).includes("which no node has as its id"), JSON.stringify(found.map(line)));
  }
  expect(".top is no port word", said(errorsOf(wires(".top"))).length === 0);
  expect("a number as an end is refused without a crash", errorsOf(wires(5)).length > 0);
  const same = errorsOf(wires("house.top", "house.bottom"));
  expect("two port words on one node are also a route to itself, in the same pass", said(same).length === 2 && same.some((finding) => line(finding).includes("runs from 'house' to itself")), JSON.stringify(same.map(line)));
  const missing = errorsOf(wires("nothere.top"));
  expect("a port word on a missing id also names the missing id", said(missing).length === 1 && missing.some((finding) => line(finding).includes("route.from names 'nothere'")), JSON.stringify(missing.map(line)));
  const early = errorsOf({ lumilang: 1, id: "wires", root: { type: "row", children: [
    { type: "box", id: "house", width: 40, height: 40 }, { type: "line", id: "link", route: { from: "house.top", to: "grid.w" } }, { type: "box", id: "grid", width: 40, height: 40 }] } });
  expect("a port word on a target listed first also says so", said(early).length === 1 && early.some((finding) => line(finding).includes("'house' is listed before the line that joins it")), JSON.stringify(early.map(line)));
  const pointed = (more = []) => check({ lumilang: 1, id: "wires", root: { type: "row", children: [{ type: "line", id: "link", width: 40, height: 40, points: [[0, 0], [100, 100]], route: { from: "house.top", to: "grid.w" } },
    { type: "box", id: "house", width: 40, height: 40 }, { type: "box", id: "grid", width: 40, height: 40 }, ...more] } }).filter((finding) => finding.severity === "error");
  expect("a route beside points is ignored, so its port word is no refusal", pointed().length === 0, JSON.stringify(pointed().map(line)));
  expect("nor beside another schema refusal", said(pointed([{ type: "box", id: "BAD" }])).length === 0, JSON.stringify(pointed([{ type: "box", id: "BAD" }]).map(line)));
  const pair = { components: { pair: { root: { type: "row", children: [
    { type: "line", id: "link", route: { from: "house.top", to: "grid.w" } }, { type: "box", id: "house", width: 40, height: 40 }, { type: "box", id: "grid", width: 40, height: 40 }] } } } };
  const inside = errorsOf({ lumilang: 1, id: "wires", ...pair, root: { type: "col", children: [{ type: "pair", id: "p1" }, { type: "pair", id: "p2" }] } });
  expect("in a component the fix names the port, not the instance's prefix", said(inside).length === 2 && said(inside).every((finding) => finding.fix === "Replace '.top' with '.n'"), JSON.stringify(inside.map(line)));
}

const SLIPS = [
  ["travel on a polar part is held to relative", 'DRAG_PARTS.filter((p) => p !== "angle" && drag[p]?.travel !== undefined', '["x", "y"].filter((p) => drag[p]?.travel !== undefined'],
  ["set expressions are read", '.filter((site) => site.kind === "set")', ".filter(() => false)"],
  ["swipe set expressions are read", ".concat([...swipeSetExprs(doc)])", ".concat([])"],
  ["the nearest declared key is named", "distance > 0 && distance <= reach", "false"],
  ["the repeat limit is 255", "export const REPEAT_COUNT_MAX = 255;", "export const REPEAT_COUNT_MAX = 256;"],
  ["the set limit is 16", "export const SET_KEYS_MAX = 16;", "export const SET_KEYS_MAX = 17;"],
  ["the set limit is held", "keys.length > SET_KEYS_MAX", "keys.length > 1e9"],
  ["system verbs are refused", "SYSTEM_VERBS.has(part)", "false"],
  ["motion kinds are held", "if (near && !motionKinds.includes(kind)) {", "if (false) {"],
  ["drag flags are named like state keys", "!DRAG_FLAG_NAME.test(drag[flag])", "false"],
  ["a drag with no part reports nothing", "!DRAG_PARTS.some((part) => part in n.drag)", "false"],
  ["a fill-color off a polygon is said", "if (!has(\"fill-color\") || has(\"fill-pattern\") || (!part && has(target))) continue;", "continue;"],
  ["a coloured bar is said beside a track's colour", "(!part && has(target))", "has(target)"],
  ["a class's fill-color is read", "key in own || lineStyleHas(doc, n, key)", "key in own"],
  ["fill-pattern marks are left alone", "|| has(\"fill-pattern\") || (!part && has(target))) continue;", "|| has(target)) continue;"],
  ["a class shared with polygons is left alone", "|| has(\"fill-pattern\") || (!part && has(target))) continue;", "|| has(\"fill-pattern\")) continue;"],
  ["a percent share keeps its decimals", "Math.round(parseFloat(v) * 100)", "parseInt(v, 10)"],
  ["the whole is 100.00%", "total > 10000 || (total === 10000 && gap)", "total > 100 || (total === 100 && gap)"],
  ["a shapes group with no size is refused", "if (empty.length) {", "if (false) {"],
  ["a points node with no size is refused", 'if (["width", "height"].every((axis) => unsized(doc, node, sized, parent, axis, true))) {', "if (false) {"],
  ["an at coordinate takes no unit", "if (EXPR_CONTEXTS[site.kind].units === false) checkNoUnits(site, problems);", "if (false) checkNoUnits(site, problems);"],
  ["a mm is a unit too", "? /%$/ : /(%|mm)$/", "? /%$/ : /%$/"],
  ["a mm in a shape's at is a length", 'site.kind === "at" && site.scope.inShapes ? /%$/', "false ? /%$/"],
  ["a width and a height read a number", '"width", "height", "value", "rotate"', '"value", "rotate"'],
  ["a bound value reads a number", '"value", "rotate", "at.x"', '"rotate", "at.x"'],
  ["a rotation reads a number", '"rotate", "at.x"', '"at.x"'],
  ["an at coordinate reads a number", '"at.x", "at.y", "at.radius", "at.angle", "hidden"', '"hidden"'],
  ["a flag reads a number", '"hidden", "disabled", "checked"', '"disabled", "checked"'],
  ["a disabled and a checked flag read a number", '"disabled", "checked"]', "]"],
  ["an expression reads numbers wherever it sits", "binding.token ||", ""],
  ["an image's src reads a name", 'place === "src" ? PICTURE_KINDS : null', "null"],
  ["an image's src may be a picture", '["string", "object"]', '["string"]'],
  ["a text field's value is a string", '(place === "value" && node.type === "input") || ', ""],
  ["a variant's property is read like the node's", 'binding.prop.replace(/^when\\.[^.]+\\./, "")', "binding.prop"],
  ["an array position's binding is read", 'if (k === "at") { yield* atBindings(v); return; }\n  if (Array.isArray(v)) {', 'if (Array.isArray(v) && k !== "text") return;\n  if (k === "at") { yield* atBindings(v); return; }\n  if (Array.isArray(v)) {'],
  ["a state value of the wrong kind is refused", "wanted.kinds.includes(kindOf(value))", "true"],
  ["a refused pass is said of the instance's parameter", '(found.rule === "state-kind" || (found.rule === "schema" && !found.data?.code))', "false"],
  ["a refused state pass is said of the parameter", 'found.rule === "state-kind" || (found.rule === "schema"', '(found.rule === "schema"'],
  ["a specific refusal is left where it says more", ' && !found.data?.code))', "))"],
  ["a fault inside a passed object is left in the body", '(original.rule === "schema" && hit.rest > 0)', "false"],
  ["a parameter an expression misreads is refused", "  checkMisreads(ex, problems);\n", "\n"],
  ["the default's warning goes once an error names it", 'return problems.filter((found) => found.data?.code !== "param-default-kind" || !named.has(`${found.path} ${found.property}`));', "return problems;"],
  ["a misread parameter is said once", "    if (said.has(key)) continue;\n", "\n"],
  ["a refused default is said of the definition", "place: here(`components/${from.component}`,", "place: here(`components/x`,"],
  ["a pass through two components names where it was written", "while (scope?.inst && isParamRef(reference)", "if (scope?.inst && isParamRef(reference)", "lumilangexpand.js"],
  ["a parameter a body fills is remembered", "if (from) this.sites.set(", "if (false) this.sites.set(", "lumilangexpand.js"],
  ["an expression's misread parameter is recorded", "    this.misreads.push({ from, value });\n", "\n", "lumilangexpand.js"],
  ["an instance's own key is where its value was written", "sc.caller, { node: sc.inst, name }]", "sc.caller, { component: sc.comp?.name, name }]", "lumilangexpand.js"],
  ["a bound state value is compared", "else if (state != null && Object.hasOwn(state, key)) checkStateKind(", "else if (false) checkStateKind("],
  ["a port word is read in any case", '.toLowerCase().replace(/[-_\\s]/g, "")', ""],
  ["an end that is a node's id is left as written", " || ids.has(spec) ? null", " ? null"],
  ["a bad name gives way once the port word is said", "if (refusal >= 0) problems[refusal] = said;", "if (refusal >= 0) problems.push(said);"],
  ["a port word is said beside the schema's refusals", "if (n.type !== \"line\" || \"points\" in n || !isObj(n.route)) continue;", "continue;"],
  ["the id of a port word's end is still checked", "(portWordEnd(n.route[k], ids) ?? routeEnd(n.route[k]))[0]", "routeEnd(n.route[k])[0]"],
  ["a leaf is not stretched across a flow", 'leaf ? { type: "box" } : parent ?? { type: "box" }', 'parent ?? { type: "box" }'],
  ["grow along the flow sizes an axis", "axis === main && Number(sized.grow) > 0", "false"],
  ["a size stated in a class counts", "DEVICE_CLASSES.some((cls) => axis in patched(doc, node, cls)", "DEVICE_CLASSES.some((cls) => false && axis in patched(doc, node, cls)"],
];
if (process.argv.includes("--mutants")) {
  await pool(SLIPS, async ([name, planted, replacement, file = "lumilangcheck.js"]) => {
    const source = readFileSync(join(HERE, file), "utf8");
    if (source.split(planted).length !== 2) { failures.push(`planted slip '${name}': '${planted}' is not in the source exactly once`); return; }
    const copy = mkdtempSync(join(HERE, "..", "..", ".slip-"));
    try {
      cpSync(HERE, copy, { recursive: true });
      writeFileSync(join(copy, file), source.replace(planted, () => replacement));
      const run = await runNode([join(HERE, "test_checker_holes.mjs")], { env: { ...process.env, LUMILANGCHECK_UNDER_TEST: copy }, encoding: "utf8" });
      if (run.status === 0) failures.push(`planted slip '${name}' left this test green`);
      else if (!run.stdout.includes("failure(s)")) failures.push(`planted slip '${name}' crashed the test instead of failing it: ${run.stderr.slice(0, 200)}`);
      else console.log(`slip red: ${name}`);
    } finally { rmSync(copy, { recursive: true, force: true }); }
  });
}

if (failures.length) { console.log(failures.join("\n")); console.log(`test_checker_holes: ${failures.length} failure(s)`); process.exit(1); }
console.log("test_checker_holes: ok");
