/* Holes the checker once left open, each refused with the replacement to write. `node test_checker_holes.mjs`;
 * `--mutants` plants one slip per gate in a copy of the package and requires this test to go red on it. */
import { spawnSync } from "node:child_process";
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
  classes: { btn: { background_color: "surface_2", color: "fg", font: "label" } },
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
  const typo = (key = "levl") => mutant((doc) => { OFF_BUTTON(doc).on.tap.set.level = { expr: `${key} + 1` }; });
  refusedWith("set expression typo is refused", typo(), "binding", ["'levl'", "Did you mean 'level'?"]);
  accepted("set expression reading a declared key", typo("level"));
  refusedWith("a hold's set expression typo is refused", mutant((doc) => {
    const button = OFF_BUTTON(doc); button.on = { hold: { set: { level: { expr: "levl - 1" } } } };
  }), "binding", ["'levl'"]);
  refusedWith("a swipe's set expression typo is refused", mutant((doc) => {
    doc.on = { swipe: { left: { set: { level: { expr: "levl - 1" } } } } };
  }), "binding", ["'levl'"]);
  accepted("a set expression reading a repeat's binding name", mutant((doc) => {
    doc.root.children.push({ type: "repeat", count: 2, binding: { item: { $: "level" } }, children: [{ type: "button", id: "pick", text: "x", width: "fill", height: "10mm", on: { tap: { set: { level: { expr: "item + 1" } } } } }] });
  }), { state: { level: [1, 2] } });
  accepted("a set expression calling a function", mutant((doc) => { OFF_BUTTON(doc).on.tap.set.level = { expr: "clamp(level + 10, 0, 100)" }; }));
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
  for (const verb of ["home", "exit", "quit", "lamp.home"]) refusedWith(`emit '${verb}' is refused`, emits(verb), "system-verb", [`\`${verb}\``, "nav"]);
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

// --- planted slips: each gate is red when its condition is gone -----------------------------------
const SLIPS = [
  ["set expressions are read", '.filter((site) => site.kind === "set")', ".filter(() => false)"],
  ["swipe set expressions are read", ".concat([...swipeSetExprs(doc)])", ".concat([])"],
  ["the nearest declared key is named", "distance > 0 && distance <= reach", "false"],
  ["the repeat limit is 255", "export const REPEAT_COUNT_MAX = 255;", "export const REPEAT_COUNT_MAX = 256;"],
  ["the set limit is 16", "export const SET_KEYS_MAX = 16;", "export const SET_KEYS_MAX = 17;"],
  ["the set limit is held", "keys.length > SET_KEYS_MAX", "keys.length > 1e9"],
  ["system verbs are refused", "SYSTEM_VERBS.has(part)", "false"],
  ["motion kinds are held", "if (near && !motionKinds.includes(kind)) {", "if (false) {"],
  ["drag flags are named like state keys", "!DRAG_FLAG_NAME.test(drag[flag])", "false"],
];
if (process.argv.includes("--mutants")) {
  const source = readFileSync(join(HERE, "lumilangcheck.js"), "utf8");
  for (const [name, planted, replacement] of SLIPS) {
    if (source.split(planted).length !== 2) { failures.push(`planted slip '${name}': '${planted}' is not in the source exactly once`); continue; }
    const copy = mkdtempSync(join(HERE, "..", "..", ".slip-"));
    try {
      cpSync(HERE, copy, { recursive: true });
      writeFileSync(join(copy, "lumilangcheck.js"), source.replace(planted, replacement));
      const run = spawnSync(process.execPath, [join(HERE, "test_checker_holes.mjs")], { env: { ...process.env, LUMILANGCHECK_UNDER_TEST: copy }, encoding: "utf8" });
      if (run.status === 0) failures.push(`planted slip '${name}' left this test green`);
      else if (!run.stdout.includes("failure(s)")) failures.push(`planted slip '${name}' crashed the test instead of failing it: ${run.stderr.slice(0, 200)}`);
      else console.log(`slip red: ${name}`);
    } finally { rmSync(copy, { recursive: true, force: true }); }
  }
}

if (failures.length) { console.log(failures.join("\n")); console.log(`test_checker_holes: ${failures.length} failure(s)`); process.exit(1); }
console.log("test_checker_holes: ok");
