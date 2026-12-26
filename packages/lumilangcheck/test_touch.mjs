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
  ["touch.js", "length + grown >= need - 1e-9", "length + grown > need + 1e-9", "a touch area exactly at the floor is refused"],
  ["touch.js", ' && !("note" in node);', ";", "a `note` no longer excuses a target"],
  ["touch.js", '(node.hidden ?? false) === false', "true", "a bound `hidden` target still counts"],
  ["touch.js", '|| shaped(node)) return;', ") return;", "a node with its own hit shape is held to the floor"],
  ["touch.js", "new Set([\"start\", \"center\", \"end\"])", "new Set([\"start\", \"center\", \"end\", \"space-between\"])", "free space spread by `space-between` is ignored"],
  ["touch.js", "if (patched(node)) return UNKNOWN;", "if (patched(node)) return null;", "a size-class patch that sets the key is not seen"],
  ["touch.js", "if (contains(drawn(first), drawn(second)) || contains(drawn(second), drawn(first))) continue;", "", "a control inside a control counts as too close"],
  ["touch.js", "patched(classes[name]) ||", "", "a size-class patch in a class is not seen"],
  ["touch.js", "values.size > 1 ? UNKNOWN :", "", "two classes that disagree are read as the first"],
  ["touch.js", "(conditional.includes(name) && key in classes[name])", "false", "a conditional class that sets the key is read as plain"],
  ["touch.js", "Math.floor(((pixels * 25.4) / dpi) * 10) / 10", "Math.round(((pixels * 25.4) / dpi) * 10) / 10", "a length under the floor reads as the floor"],
  ["touch.js", "padding.value !== 0", "true", "a padding of 0 skips the hotspot check"],
  ["touch.js", '["hit", "rotate", "min-width", "min-height"]', "[]", "a hotspot with its own shape is a plain rectangle"],
  ["touch.json", '"min_target_mm": 6.5', '"min_target_mm": 6', "the floor is under 6.5 mm"],
  ["touch.json", '"min_gap_mm": 0.2', '"min_gap_mm": 0.1', "the gap floor is under 0.2 mm"],
  ["touch.js", "pads = padOf(pair[0], classes, dpi)[axis] + padOf(pair[1], classes, dpi)[axis], ", "pads = 0, ", "the grown area is judged as the drawn box"],
  ["touch.js", "Math.floor((floor - short + 1) / 2)", "Math.floor((floor - short) / 2)", "the pad in pixels is not the engine's"],
  ["touch.js", "const pad = padOf(kid, classes, dpi);", "const pad = { x: 0, y: 0 };", "a hotspot is not grown"],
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

  // size: a box is grown to the floor by the engine, so only one with a stated pad (or a polygon) can be under it
  const bare = (id, extra = {}) => button(id, { zone: { pad: 0 }, ...extra });
  expect("a 4 mm button the engine grows", touch(column([button("b", { height: "4mm" })])), []);
  expect("a 4 mm toggle the engine grows", touch(column([{ type: "toggle", id: "s", height: "4mm", value: { $: "v" }, on: { change: "s" } }])), []);
  expect("a stated pad that reaches the floor", touch(column([button("b", { height: "4mm", zone: { pad: "1.25mm" } })])), []);
  expect("a stated pad short of it", touch(column([button("b", { height: "4mm", zone: { pad: "1mm" } })])), ["touch-size"], "'b''s touch area is 6 mm high");
  expect("a polygon has no pad", touch(column([{ type: "polygon", id: "p", width: "4mm", height: "9mm", points: [[0, 0], [100, 0], [100, 100], [0, 100]], on: { tap: "t" } }])), ["touch-size"], "4 mm wide");
  const small = touch(column([bare("b", { height: "4mm" })]));
  expect("a 4 mm button", small, ["touch-size"], `'b'\'s touch area is 4 mm high: a finger misses a target under 6.5 mm. Grow the box or its \`zone.pad\` to 6.5 mm.`);
  if (small[0]?.severity !== "warning" || small[0]?.ref !== "TOUCH.md 1" || small[0]?.property?.join() !== "height") bad.push(`size finding is not a warning on height with its ref: ${JSON.stringify(small[0])}`);
  expect("6.5 mm exactly", touch(column([bare("b", { height: "6.5mm" })])), []);
  expect("6.4 mm", touch(column([bare("b", { height: "6.4mm" })])), ["touch-size"], "6.4 mm");
  expect("both sides under", touch(column([bare("b", { width: "3mm", height: "4mm" })])), ["touch-size"], "4 mm high");
  expect("no size stated", touch(column([button("b")])), []);
  expect("percent and fill are the renderer's", touch(column([bare("b", { width: "20%", height: "fill" })])), []);
  expect("a label is no target", touch(column([{ type: "label", text: "x", height: "3mm" }])), []);
  expect("a raised minimum", touch(column([bare("b", { height: "4mm", "min-height": "8mm" })])), []);
  expect("a bare number without a dpi", touch(column([bare("b", { height: 20 })])), []);
  expect("a bare number at 167 dpi: 43 px is 6.5 mm", touch(column([bare("b", { height: 43 })]), MANIFEST), []);
  expect("a bare number at 167 dpi: 42 px is under", touch(column([bare("b", { height: 42 })]), MANIFEST), ["touch-size"], "6.3 mm");
  expect("a size from a class", touch({ ...column([bare("b", { class: "tiny" })]), classes: { tiny: { height: "4mm" } } }), ["touch-size"]);
  const inline = touch(column([bare("b", { style: { height: "4mm" } })]));
  if (inline[0]?.path !== "root/0" || inline[0]?.property?.join() !== "style,height") bad.push(`an inline style is placed on node.style.height: ${JSON.stringify(inline[0])}`);
  const classed = touch({ ...column([bare("b", { class: "tiny" })]), classes: { tiny: { height: "4mm" } } });
  if (classed[0]?.style !== "tiny") bad.push(`a class value is placed on the class: ${JSON.stringify(classed[0])}`);

  // size: what excuses a target
  expect("a note excuses", touch(column([bare("b", { height: "4mm", note: "under the floor: the fifth row does not fit at 6 mm" })])), []);
  expect("a hidden target", touch(column([bare("b", { height: "4mm", hidden: true })])), []);
  expect("a bound hidden target", touch(column([bare("b", { height: "4mm", hidden: "{gone == 1}" })])), []);
  expect("a disabled target", touch(column([bare("b", { height: "4mm", disabled: true })])), []);
  expect("a slider's track", touch(column([{ type: "slider", id: "s", height: "2mm", value: { $: "v", min: 0, max: 9 }, on: { change: "s" } }])), []);
  expect("a node with a hit shape", touch(column([bare("b", { height: "4mm", hit: { shape: "circle" } })])), []);
  expect("a size a patch sets", touch(column([bare("b", { height: "4mm", when: { compact: { height: "9mm" } } })])), []);

  // gap
  expect("two buttons touching", touch(row(0)), ["touch-gap"], "the touch areas of 'a' and 'b' are touching: under 0.2 mm a finger presses the wrong one. Write gap as \"0.2mm\" or more.");
  expect("a 0.1 mm gap", touch(row("0.1mm")), ["touch-gap"], "0.1 mm apart");
  expect("a 0.2 mm gap", touch(row("0.2mm")), []);
  expect("no gap stated", touch(row(undefined)), []);
  expect("a button beside a label", touch(row(0, {}, [button("a"), { type: "label", text: "x" }])), []);
  expect("space-between spreads the free space", touch(row("0.1mm", { justify: "space-between" })), []);
  expect("a grid wraps", touch(row("0.1mm", { columns: 2 })), []);
  expect("a grid a patch makes", touch(row("0.1mm", { when: { compact: { columns: 2 } } })), []);
  expect("a gap a class patch sets", touch({ ...row(undefined, { class: "tight" }), classes: { tight: { gap: "0.1mm", when: { compact: { gap: "3mm" } } } } }), []);
  expect("a gap a patch sets", touch(row("0.1mm", { when: { compact: { gap: "3mm" } } })), []);
  const rival = { ...column([button("b", { class: ["small", "large"], zone: { pad: 0 } })]), classes: { small: { height: "4mm" }, large: { height: "9mm" } } };
  expect("two classes that disagree", touch(rival), []);
  expect("a conditional class that may set it", touch({ ...column([button("b", { class: ["plain", "{k == 1 ? 'tiny' : ''}"], zone: { pad: 0 } })]), classes: { plain: {}, tiny: { height: "4mm" } } }), []);
  expect("a length rounds down", touch(column([button("b", { height: 94, zone: { pad: 0 } })]), { panel: { dpi: 400 } }), ["touch-size"], "5.9 mm");
  expect("a hotspot with a hit shape", touch({ lumilang: 1, id: "t", root: { type: "box", width: 300, height: 200, children: [button("a", { at: [50, 50], width: 50, height: 50, hit: { shape: "circle" } }), button("b", { at: [52, 50], width: 50, height: 50 })] } }, MANIFEST), []);
  expect("a gap in a class", touch({ ...row(undefined, { class: "tight" }), classes: { tight: { gap: "0.1mm" } } }), ["touch-gap"]);
  expect("a hidden neighbour", touch(row(0, {}, [button("a"), button("b", { hidden: "{k == 1}" })])), []);
  expect("a note excuses a gap", touch(row(0, {}, [button("a", { note: "the keys touch by design: a keypad of 16" }), button("b")])), []);
  expect("pairs are counted once", touch(row(0, {}, [button("a"), button("b"), button("c")])), ["touch-gap"], "2 pairs of touch areas");
  expect("a gap of 1 px at 167 dpi is under 0.2 mm", touch(row(1), MANIFEST), ["touch-gap"]);
  expect("a gap of 2 px at 167 dpi is 0.2 mm", touch(row(2), MANIFEST), []);

  // the gap is measured between touch areas: a box under the floor is grown on every side
  const two = (gap, size = "4mm", extra = {}) => row(gap, {}, [button("a", { width: size, ...extra }), button("b", { width: "9mm" })]);
  expect("a grown area overlaps its neighbour", touch(two("1mm")), ["touch-gap"], "the touch areas of 'a' and 'b' are overlapping");
  expect("the fix states the gap the grown area needs", touch(two("1mm")), ["touch-gap"], 'Write gap as "1.45mm" or more, or draw the targets 6.5 mm');
  expect("room for the grown area", touch(two("1.45mm")), []);
  expect("a hundredth short of it", touch(two("1.44mm")), ["touch-gap"]);
  expect("a stated pad of 0 asks no more", touch(two("0.2mm", "4mm", { zone: { pad: 0 }, note: "keys by design" })), []);
  expect("a stated pad reaches into the gap", touch(two("1mm", "9mm", { zone: { pad: "1mm" } })), ["touch-gap"]);
  expect("a facing margin counts", touch(two("1mm", "4mm", { "margin-right": "0.45mm" })), []);
  expect("in pixels at 167 dpi: 40 px grows by 2", touch(two(3, 40), MANIFEST), ["touch-gap"]);
  expect("in pixels at 167 dpi: room enough", touch(two(4, 40), MANIFEST), []);
  expect("in pixels at 167 dpi: 39 px grows by 2", touch(two(3, 39), MANIFEST), ["touch-gap"]);

  // a slider's knob adds above and below only; hit-items are never grown
  const beside = { type: "row", gap: "1.2mm", children: [button("m", { width: "8mm", height: "8mm" }), { type: "slider", id: "s", width: "30mm", height: "3mm", value: { $: "v" }, on: { change: "s" } }] };
  expect("a thin slider beside a key", touch(beside, { panel: { dpi: 165 } }), []);
  const items = (gap) => ({ type: "row", gap, children: [button("a", { width: "10mm", height: "4mm", "hit-items": [] }), button("b", { width: "10mm", height: "7mm" })] });
  expect("hit-items are not grown", touch(items("1mm")), []);
  // hotspots placed with `at`
  const spots = (second, extra = {}) => ({ lumilang: 1, id: "t", root: { type: "box", width: 300, height: 200, ...extra, children: [button("a", { at: [50, 50], width: 50, height: 50 }), button("b", { at: second, width: 50, height: 50 })] } });
  expect("hotspots that overlap", touch(spots([52, 50]), MANIFEST), ["touch-gap"], "'a' and 'b'");
  const tiny = (left) => ({ lumilang: 1, id: "t", root: { type: "box", width: 300, height: 200, children: [button("a", { at: [50, 50], width: 30, height: 30 }), button("b", { at: [left, 50], width: 30, height: 30 })] } });
  expect("small hotspots whose grown areas meet", touch(tiny(63.4), MANIFEST), ["touch-gap"]);
  expect("small hotspots with room for their areas", touch(tiny(68), MANIFEST), []);
  expect("hotspots far apart", touch(spots([90, 50]), MANIFEST), []);
  expect("a box with no dpi", touch(spots([52, 50])), []);
  expect("a box with padding 0", touch(spots([52, 50], { padding: 0 }), MANIFEST), ["touch-gap"]);
  expect("a box with padding", touch(spots([52, 50], { padding: "2mm" }), MANIFEST), []);
  expect("one hotspot in the other", touch({ lumilang: 1, id: "t", root: { type: "box", width: 300, height: 200, children: [button("a", { at: [50, 50], width: 100, height: 100 }), button("b", { at: [50, 50], width: 80, height: 80 })] } }, MANIFEST), []);

  // the list is capped, and the answer does not change between runs
  const many = column(Array.from({ length: 12 }, (_, index) => button(`b${index}`, { height: "5mm", zone: { pad: 0 } })));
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
