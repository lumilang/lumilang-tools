/* TOUCH.md rules 1 and 3 from the document alone (touch.js): what is reported, what is excused, and that each gate can fail.
 * `node test_touch.mjs` runs the cases; `node test_touch.mjs --mutants` plants each slip in MUTATIONS in a copy of the package and requires red. @req UI-2 */
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { pool, runNode } from "./slippool.mjs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/* One edit each: the file, the text it holds once, and the slip that replaces it. */
export const MUTATIONS = [
  ["touch.js", "pixels < pixelsOf(floor, dpi)", "pixels <= pixelsOf(floor, dpi)", "a target exactly at the floor in pixels is refused"],
  ["touch.js", "return lengthMillimetres(value, null) < floor;", "return lengthMillimetres(value, null) <= floor;", "a target exactly 6 mm is refused"],
  ["touch.js", ' && !("note" in node);', ";", "a `note` no longer excuses a target"],
  ["touch.js", "const TRACKS = new Set([\"slider\", \"arc\"]);", "const TRACKS = new Set([]);", "a slider's drawn length is held to the floor"],
  ["touch.js", '(node.hidden ?? false) === false', "true", "a bound `hidden` target still counts"],
  ["touch.js", '|| "hit" in node) return;', ") return;", "a node with its own hit shape is held to the floor"],
  ["touch.js", "new Set([\"start\", \"center\", \"end\"])", "new Set([\"start\", \"center\", \"end\", \"space-between\"])", "free space spread by `space-between` is ignored"],
  ["touch.js", "if (value === 0) return 0;", "", "a gap of 0 is not read without a dpi"],
  ["touch.js", "if (patched(node)) return UNKNOWN;", "if (patched(node)) return null;", "a size-class patch that sets the key is not seen"],
  ["touch.js", "if (contains(first, second) || contains(second, first)) continue;", "", "a control inside a control counts as too close"],
  ["touch.js", "patched(classes[name]) ||", "", "a size-class patch in a class is not seen"],
  ["touch.js", "values.size > 1 ? UNKNOWN :", "", "two classes that disagree are read as the first"],
  ["touch.js", "(conditional.includes(name) && key in classes[name])", "false", "a conditional class that sets the key is read as plain"],
  ["touch.js", "Math.floor(((pixels * 25.4) / dpi) * 10) / 10", "Math.round(((pixels * 25.4) / dpi) * 10) / 10", "a length under the floor reads as the floor"],
  ["touch.js", "padding.value !== 0", "true", "a padding of 0 skips the hotspot check"],
  ["touch.js", '["hit", "rotate", "min-width", "min-height"]', "[]", "a hotspot with its own shape is a plain rectangle"],
  ["touch.json", '"min_target_mm": 6', '"min_target_mm": 5', "the floor is under 6 mm"],
  ["touch.json", '"clear_square_mm": 7', '"clear_square_mm": 6', "the clear square is under 7 mm"],
  ["touch.js", "if (short > REMAINDER) reached.push", "if (short > 1) reached.push", "a neighbour a little inside the square passes"],
  ["touch.js", "length >= unit(TOUCH.min_target_mm) && ", "", "a target under the floor gets a spacing finding beside its size finding"],
  ["touch.js", "if (across > REMAINDER && down > REMAINDER) out.push(spacingFault", "if (false) out.push(spacingFault", "a hotspot's clear square is not checked"],
  ["touch.js", "const REMAINDER = 1e-6;", "const REMAINDER = 0;", "a remainder of the arithmetic reads as a reach"],
  ["touch.js", '["zone", "hit"].some(', "[].some(", "a stated grab area is judged as the drawn box"],
  ["touch.js", "if (!align || align.value ===", "if (true || align.value ===", "a neighbour beside the square across the row counts"],
  ["touch.js", "reached.length - 1));", "0));", "the finding hides how many more there are"],
  ["touch.js", ".filter((key) => small[key] < square)", ".slice(0, 1)", "the fix names one of two short sides"],
  ["touch.js", "    spacingFaults(path, node, classes, dpi, out);\n", "", "touchFaults never checks the clear square"],
  ["touch.json", '"min_gap_mm": 2', '"min_gap_mm": 1', "the gap floor is under 2 mm"],
  ["lumilangcheck.js", "  checkTouch(doc, opts.manifest ?? null, problems);\n", "", "check() never asks for touch findings"],
];

const button = (id, extra = {}) => ({ type: "button", id, text: "x", on: { tap: "t" }, ...extra });
const column = (kids, extra = {}) => ({ lumilang: 1, id: "t", root: { type: "col", width: "fill", height: "fill", children: kids, ...extra } });
const MANIFEST = { panel: { w: 320, h: 240, dpi: 167 } };

async function suite(dir) {
  const { check, line } = await import(pathToFileURL(join(dir, "lumilangcheck.js")).href);
  const bad = [];
  const touch = (doc, manifest = null) => check(doc, { manifest }).filter((f) => f.rule.startsWith("touch-"));
  const expect = (what, found, rules, text = "") => {
    const got = found.map((f) => f.rule).join();
    if (got !== rules.join()) bad.push(`${what}: raised [${got}], wanted [${rules}]`);
    else if (text && !found.map(line).join("\n").includes(text)) bad.push(`${what}: ${JSON.stringify(found.map(line))} lacks ${text}`);
  };
  const row = (gap, extra = {}, kids = [button("a", { width: "9mm" }), button("b", { width: "9mm" })]) => column([{ type: "row", ...(gap === undefined ? {} : { gap }), children: kids, ...extra }]);

  // size
  const small = touch(column([button("b", { height: "4mm" })]));
  expect("a 4 mm button", small, ["touch-size"], `'b' is 4 mm high: a finger misses a target under 6 mm. Write height as "6mm" or more.`);
  if (small[0]?.severity !== "warning" || small[0]?.ref !== "TOUCH.md 1" || small[0]?.property?.join() !== "height") bad.push(`size finding is not a warning on height with its ref: ${JSON.stringify(small[0])}`);
  expect("6 mm exactly", touch(column([button("b", { height: "6mm" })])), []);
  expect("5.9 mm", touch(column([button("b", { height: "5.9mm" })])), ["touch-size"], "5.9 mm");
  expect("both sides under", touch(column([button("b", { width: "3mm", height: "4mm" })])), ["touch-size"], 'Write width and height as "6mm" or more');
  expect("no size stated", touch(column([button("b")])), []);
  expect("percent and fill are the renderer's", touch(column([button("b", { width: "20%", height: "fill" })])), []);
  expect("a label is no target", touch(column([{ type: "label", text: "x", height: "3mm" }])), []);
  expect("a raised minimum", touch(column([button("b", { height: "4mm", "min-height": "8mm" })])), []);
  expect("a bare number without a dpi", touch(column([button("b", { height: 20 })])), []);
  expect("a bare number at 167 dpi: 40 px is 6 mm", touch(column([button("b", { height: 40 })]), MANIFEST), []);
  expect("a bare number at 167 dpi: 39 px is under", touch(column([button("b", { height: 39 })]), MANIFEST), ["touch-size"], "5.9 mm");
  expect("a size from a class", touch({ ...column([button("b", { class: "tiny" })]), classes: { tiny: { height: "4mm" } } }), ["touch-size"]);
  const inline = touch(column([button("b", { style: { height: "4mm" } })]));
  if (inline[0]?.path !== "root/0" || inline[0]?.property?.join() !== "style,height") bad.push(`an inline style is placed on node.style.height: ${JSON.stringify(inline[0])}`);
  const classed = touch({ ...column([button("b", { class: "tiny" })]), classes: { tiny: { height: "4mm" } } });
  if (classed[0]?.style !== "tiny") bad.push(`a class value is placed on the class: ${JSON.stringify(classed[0])}`);

  // size: what excuses a target
  expect("a note excuses", touch(column([button("b", { height: "4mm", note: "under the floor: the fifth row does not fit at 6 mm" })])), []);
  expect("a hidden target", touch(column([button("b", { height: "4mm", hidden: true })])), []);
  expect("a bound hidden target", touch(column([button("b", { height: "4mm", hidden: "{gone == 1}" })])), []);
  expect("a disabled target", touch(column([button("b", { height: "4mm", disabled: true })])), []);
  expect("a slider's track", touch(column([{ type: "slider", id: "s", height: "2mm", value: { $: "v", min: 0, max: 9 }, on: { change: "s" } }])), []);
  expect("a node with a hit shape", touch(column([button("b", { height: "4mm", hit: { shape: "circle" } })])), []);
  expect("a size a patch sets", touch(column([button("b", { height: "4mm", when: { compact: { height: "9mm" } } })])), []);

  // gap
  expect("two buttons touching", touch(row(0)), ["touch-gap"], "'a' and 'b' are touching: under 2 mm a finger presses the wrong one. Write gap as \"2mm\" or more.");
  expect("a 1 mm gap", touch(row("1mm")), ["touch-gap"], "1 mm apart");
  expect("a 2 mm gap", touch(row("2mm")), []);
  expect("no gap stated", touch(row(undefined)), []);
  expect("a button beside a label", touch(row(0, {}, [button("a"), { type: "label", text: "x" }])), []);
  expect("space-between spreads the free space", touch(row("1mm", { justify: "space-between" })), []);
  expect("a grid wraps", touch(row("1mm", { columns: 2 })), []);
  expect("a grid a patch makes", touch(row("1mm", { when: { compact: { columns: 2 } } })), []);
  expect("a gap a class patch sets", touch({ ...row(undefined, { class: "tight" }), classes: { tight: { gap: "1mm", when: { compact: { gap: "3mm" } } } } }), []);
  expect("a gap a patch sets", touch(row("1mm", { when: { compact: { gap: "3mm" } } })), []);
  const rival = { ...column([button("b", { class: ["small", "large"] })]), classes: { small: { height: "4mm" }, large: { height: "9mm" } } };
  expect("two classes that disagree", touch(rival), []);
  expect("a conditional class that may set it", touch({ ...column([button("b", { class: ["plain", "{k == 1 ? 'tiny' : ''}"] })]), classes: { plain: {}, tiny: { height: "4mm" } } }), []);
  expect("a length rounds down", touch(column([button("b", { height: 94 })]), { panel: { dpi: 400 } }), ["touch-size"], "5.9 mm");
  expect("a hotspot with a hit shape", touch({ lumilang: 1, id: "t", root: { type: "box", width: 300, height: 200, children: [button("a", { at: [50, 50], width: 50, height: 50, hit: { shape: "circle" } }), button("b", { at: [52, 50], width: 50, height: 50 })] } }, MANIFEST), []);
  expect("a gap in a class", touch({ ...row(undefined, { class: "tight" }), classes: { tight: { gap: "1mm" } } }), ["touch-gap"]);
  expect("a hidden neighbour", touch(row(0, {}, [button("a"), button("b", { hidden: "{k == 1}" })])), []);
  expect("a note excuses a gap", touch(row(0, {}, [button("a", { note: "the keys touch by design: a keypad of 16" }), button("b")])), []);
  expect("pairs are counted once", touch(row(0, {}, [button("a"), button("b"), button("c")])), ["touch-gap"], "2 pairs of targets");
  expect("a gap of 13 px at 167 dpi is under 2 mm", touch(row(13), MANIFEST), ["touch-gap"]);
  expect("a gap of 14 px at 167 dpi is 2 mm", touch(row(14), MANIFEST), []);

  // the clear square: a target from 6 to 7 mm keeps a 7 mm square around it clear of every other target
  const pair = (gap, a = "6.5mm", b = "9mm") => row(gap, {}, [button("a", { width: a }), button("b", { width: b })]);
  const spacing = (found) => found.filter((f) => f.rule === "touch-spacing");
  expect("6.5 mm alone", spacing(touch(column([button("a", { width: "6.5mm", height: "6.5mm" })]))), []);
  expect("6.5 mm with a neighbour 0.2 mm away", spacing(touch(pair("0.2mm"))), ["touch-spacing"],
    "'b' reaches 0.05 mm into the 7 mm square around 'a' (6.5 mm wide): a target under 7 mm keeps that square clear. Move 'b' 0.05 mm further away, or make 'a' 7 mm wide.");
  expect("6.5 mm with 0.5 mm clear on each side", spacing(touch(row("0.5mm", {}, [button("l", { width: "9mm" }), button("a", { width: "6.5mm" }), button("r", { width: "9mm" })]))), []);
  expect("7 mm touching", spacing(touch(pair(0, "7mm", "7mm"))), []);
  expect("under the floor, the size finding alone", spacing(touch(row("0.2mm", {}, [button("a", { width: "5mm" }), button("b", { width: "9mm" })]))), []);
  expect("two 6.5 mm targets 0.2 mm apart", spacing(touch(pair("0.2mm", "6.5mm", "6.5mm"))), ["touch-spacing"], "the worst of 2 here");
  for (const [side, gap] of [["6.6mm", "0.2mm"], ["6.8mm", "0.1mm"]]) expect(`${side} with exactly the room it needs`, spacing(touch(pair(gap, side))), []);
  const ten = { type: "row", gap: "0.2mm", children: Array.from({ length: 10 }, (_, index) => button(`k${index}`, { width: "6.5mm" })) };
  expect("ten 6.5 mm keys give one finding and hide no other", touch(column([ten, button("last", { height: "3mm" })])), ["touch-gap", "touch-spacing", "touch-size"]);
  expect("a stated grab area is the renderer's", spacing(touch(row("0.2mm", {}, [button("a", { width: "6.5mm", zone: { pad: "0.25mm" } }), button("b", { width: "9mm" })]))), []);
  const tall = (align, height) => row("0.2mm", align ? { align } : {}, [button("a", { width: "6.5mm", height: "20mm" }), button("b", { width: "9mm", height })]);
  expect("a short neighbour at the row's start stands beside the square", spacing(touch(tall("start", "6mm"))), []);
  expect("a taller one at the row's start reaches it", spacing(touch(tall("start", "7mm"))), ["touch-spacing"]);
  expect("a short neighbour centred on the row reaches it", spacing(touch(tall(null, "6mm"))), ["touch-spacing"]);
  expect("a facing margin widens the room", spacing(touch(row("0.2mm", {}, [button("a", { width: "6.5mm" }), button("b", { width: "9mm", "margin-left": "0.1mm" })]))), []);
  expect("a col measures heights", spacing(touch(column([button("a", { height: "6.5mm" }), button("b", { height: "9mm" })], { gap: "0.2mm" }))), ["touch-spacing"], "6.5 mm high");
  expect("in pixels at 167 dpi", spacing(touch(pair(1, 43, 60), MANIFEST)), ["touch-spacing"], "'b' reaches 0.16 mm (1 px)");
  expect("in pixels at 167 dpi, room enough", spacing(touch(pair(2, 43, 60), MANIFEST)), []);
  expect("a long side is no shortfall", spacing(touch(row("0.2mm", {}, [button("a", { width: "9mm", height: "6.5mm" }), button("b", { width: "9mm" })]))), []);
  expect("a note excuses the square", spacing(touch(row("0.2mm", {}, [button("a", { width: "6.5mm", note: "a keypad of 16 on a 1.28 inch face" }), button("b", { width: "9mm" })]))), []);
  const squared = (second) => ({ lumilang: 1, id: "t", root: { type: "box", width: 300, height: 200, children: [button("a", { at: [50, 50], width: 43, height: 43 }), button("b", { at: second, width: 50, height: 50 })] } });
  expect("a 43 px hotspot whose square a neighbour enters", spacing(touch(squared([65.5, 50]), MANIFEST)), ["touch-spacing"], "'b' reaches 0.31 mm (2 px)");
  expect("a 43 px hotspot names both short sides", spacing(touch(squared([65.5, 50]), MANIFEST)), ["touch-spacing"], "make 'a' 7 mm wide and high");
  const edge = { lumilang: 1, id: "t", root: { type: "box", width: 300, height: 200, children: [button("a", { at: [50, 50], width: 43, height: 43 }), button("b", { at: [69, 50], width: 68, height: 50 })] } };
  expect("a neighbour at the square's edge", spacing(touch(edge, MANIFEST)), []);
  expect("a 43 px hotspot clear of its neighbour", spacing(touch(squared([70, 50]), MANIFEST)), []);

  // hotspots placed with `at`
  const spots = (second, extra = {}) => ({ lumilang: 1, id: "t", root: { type: "box", width: 300, height: 200, ...extra, children: [button("a", { at: [50, 50], width: 50, height: 50 }), button("b", { at: second, width: 50, height: 50 })] } });
  expect("hotspots that overlap", touch(spots([52, 50]), MANIFEST), ["touch-gap"], "'a' and 'b' are");
  expect("hotspots far apart", touch(spots([90, 50]), MANIFEST), []);
  expect("a box with no dpi", touch(spots([52, 50])), []);
  expect("a box with padding 0", touch(spots([52, 50], { padding: 0 }), MANIFEST), ["touch-gap"]);
  expect("a box with padding", touch(spots([52, 50], { padding: "2mm" }), MANIFEST), []);
  expect("one hotspot in the other", touch({ lumilang: 1, id: "t", root: { type: "box", width: 300, height: 200, children: [button("a", { at: [50, 50], width: 100, height: 100 }), button("b", { at: [50, 50], width: 80, height: 80 })] } }, MANIFEST), []);

  // the list is capped, and the answer does not change between runs
  const many = column(Array.from({ length: 12 }, (_, index) => button(`b${index}`, { height: "5mm" })));
  const capped = check(many, {}).filter((f) => f.rule.startsWith("touch-"));
  expect("twelve small buttons", capped, [...Array(10).fill("touch-size"), "touch-more"], "2 more touch findings are not listed");
  if (JSON.stringify(check(many, {})) !== JSON.stringify(check(many, {}))) bad.push("check() answers differently on a second run");
  return bad;
}

if (process.argv[2] === "--against") {
  const bad = await suite(process.argv[3]);
  for (const line of bad) console.log(`FAIL ${line}`);
  process.exit(bad.length ? 1 : 0);
}

if (process.argv[2] === "--mutants") {
  let survived = 0;
  await pool(MUTATIONS, async ([file, from, to, slip]) => {
    const root = mkdtempSync(join(tmpdir(), "touch-mutant-"));
    try {
      cpSync(HERE, join(root, "lumilangcheck"), { recursive: true, filter: (path) => !path.includes("node_modules") });
      symlinkSync(join(HERE, "..", "..", "node_modules"), join(root, "node_modules"));
      const target = join(root, "lumilangcheck", file);
      const text = readFileSync(target, "utf8");
      if (text.split(from).length !== 2) { console.log(`FAIL mutation '${slip}': its text is not in ${file} exactly once`); survived++; return; }
      writeFileSync(target, text.replace(from, () => to));
      const run = await runNode([join(HERE, "test_touch.mjs"), "--against", join(root, "lumilangcheck")], { encoding: "utf8" });
      if (run.status === 0 || !run.stdout.includes("FAIL ")) { console.log(`FAIL mutation '${slip}' left the test green or broke it`); survived++; } else console.log(`red  ${slip}`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  console.log(`test_touch mutants: ${MUTATIONS.length - survived} of ${MUTATIONS.length} caught`);
  process.exit(survived ? 1 : 0);
}

const bad = await suite(HERE);
for (const line of bad) console.log(`FAIL ${line}`);
console.log(bad.length ? `test_touch: ${bad.length} failure(s)` : "test_touch: ok");
process.exit(bad.length ? 1 : 0);
