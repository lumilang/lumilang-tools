// lumilanginterface: the three example documents against their golden interface and sidecar, the rules each broken on purpose, one key
// written from two places, and the refusals. @req WEB-71 @req WEB-72
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(here, "fixtures", "interface");
const sourcePath = path.join(here, "lumilanginterface.js");
const read = (name) => JSON.parse(fs.readFileSync(path.join(fixtures, name), "utf8"));
const NAMES = ["audio_mixer", "excavator", "mixer"];
const KEYS = {
  audio_mixer: ["xf", "master.v", ...[1, 2, 3, 4].flatMap((n) => ["fader", "gain", "eq"].map((part) => `ch${n}.${part}.v`))],
  excavator: ["status_text", "eng_oil_bar", "coolant_c", "eng_rpm", "p1_bar", "p2_bar", "pilot_bar", "hyd_oil_c", "boom_bar", "arm_bar",
    "bucket_bar", "fuel_pct", "def_pct", "batt_v", "hours", "boom_deg", "arm_deg", "bucket_deg", "grab"],
  mixer: ["gain", "fader"],
};

// Everything a module must get right; a broken copy of the module must fail one of these.
function golden(module) {
  for (const name of NAMES) {
    const result = module.deriveInterface(read(`${name}.lumi.json`), read(`${name}.state.json`));
    assert.deepEqual(result.keys.map((k) => k.key).sort(), [...KEYS[name]].sort(), `${name}: the key set`);
    if (name !== "excavator") assert.deepEqual(module.deriveInterface(read(`${name}.lumi.json`)).keys.map((k) => k.key).sort(), [...KEYS[name]].sort(), `${name}: the key set without a state file`);
    assert.deepEqual(result, read(`${name}.interface.json`), `${name}: the interface`);
    const sidecar = module.sidecarOf(result);
    assert.equal(sidecar, fs.readFileSync(path.join(fixtures, `${name}.lumi.yaml`), "utf8"), `${name}: the sidecar`);
    const section = sidecar.slice(sidecar.indexOf("bindings:"), sidecar.indexOf("state:"));
    const bound = section.split("\n").filter((l) => /^ {2}[\w."]+: "/.test(l) || /entity_id:/.test(l));
    assert.ok(bound.length > 0 && bound.every((l) => l.includes('"{{')), `${name}: a sidecar value is not a placeholder`);
  }
}

const source = fs.readFileSync(sourcePath, "utf8");
const real = await import(pathToFileURL(sourcePath));
golden(real);

const MUTANTS = [
  ["a drag range dropped", "lo: numberOr(part.min), hi: numberOr(part.max), step: numberOr(part.step)", "lo: UNKNOWN, hi: UNKNOWN, step: UNKNOWN"],
  ["an instance not expanded", "isObj(document.components) ?", "false ?"],
  ["a derived name reported as a key", 'name.startsWith(".") || scope.bindings.has(name) || scope.shapes.has(name)', 'name.startsWith(".")'],
  ["a real entity id printed", '"{{entity_${slug(item.key)}}}"', '"light.${slug(item.key)}"'],
];
for (const [index, [what, from, to]] of MUTANTS.entries()) {
  assert.ok(source.includes(from), `mutant "${what}" no longer matches the source`);
  const copy = path.join(here, `_mutant_${process.pid}_${index}.js`);
  fs.writeFileSync(copy, source.replace(from, to));
  try {
    const mutant = await import(pathToFileURL(copy));
    assert.throws(() => golden(mutant), `mutant "${what}" passed the golden checks`);
  } finally {
    fs.rmSync(copy);
  }
}

// One key written from two places is one key with both writers.
const twice = real.deriveInterface({ lumilang: 1, id: "twice", root: { type: "col", children: [
  { type: "box", id: "a", drag: { x: { set: "v", min: 0, max: 10, step: 1 } }, on: { "drag-end": "v.set" } },
  { type: "button", id: "b", text: "Zero", on: { tap: { set: { v: 0 }, emit: "v.zero" } } },
  { type: "label", text: { $: "v" } },
] } }, { v: 5 });
assert.equal(twice.keys.length, 1);
assert.deepEqual(twice.keys[0].writers.map((w) => `${w.node}:${w.by}:${w.emit}`), ["a:drag:v.set", "b:tap set:v.zero"]);
assert.equal(twice.keys[0].role, "write");

// A name an expression derives is never a key, and what it depends on is listed.
const meter = real.deriveInterface({ lumilang: 1, id: "meter", root: { type: "shapes", binding: { level: { expr: "clamp(a * 2, 0, 10)" } },
  children: [{ type: "box", hidden: { expr: "level > 3" } }] } }, { a: 1 });
assert.deepEqual(meter.keys.map((k) => [k.key, k.role]), [["a", "read"]]);
assert.deepEqual(meter.derived, [{ name: "level", role: "read", depends_on: ["a"] }]);

// What a document does not state stays unknown; a document that is not LumiLang is refused.
const bare = real.deriveInterface({ lumilang: 1, id: "bare", root: { type: "label", text: { $: "t" } } });
assert.deepEqual([bare.keys[0].unit, bare.keys[0].range, bare.keys[0].default, bare.keys[0].type, bare.keys[0].label], Array(5).fill("unknown"));
assert.throws(() => real.deriveInterface({ lumilang: 2 }), /not a LumiLang document/);
console.log("test_interface: ok");
