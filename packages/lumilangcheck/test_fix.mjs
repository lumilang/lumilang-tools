/* A finding's ready fix (`fix_ops`, doc_patch's operations) and `lumilangcheck --fix`, which applies the safe ones:
 * deterministic, idempotent, and never past what the author meant. `node test_fix.mjs [--mutants]` */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { check } from "./lumilangcheck.js";
import { fixDocument } from "./lumilangfix.js";
import { writeLike } from "./lumilangfix.js";
import { applyOperation, applyOperations, keepApplicable, pointerOfPath } from "./fixops.js";
import { runSlips } from "./plantedslips.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const state = { level: 40, rooms: [{ name: "Hall" }, { name: "Den" }] };
const refused = (doc) => check(doc, { state }).filter((f) => f.severity === "error");

// --- the operations ----------------------------------------------------------------------------

const small = { a: { b: 1, c: [1, 2] }, d: 2 };
assert.deepEqual(applyOperation(small, { op: "replace", path: "/a/b", value: 5 }).a.b, 5);
assert.deepEqual(small.a.b, 1, "the document given is not changed");
assert.equal(applyOperation(small, { op: "replace", path: "/a/zzz", value: 5 }), null, "replace needs a target");
assert.equal(applyOperation(small, { op: "add", path: "/d", value: 5 }), null, "add does not overwrite");
assert.equal(applyOperation(small, { op: "move", from: "/a/b", path: "/d" }), null, "move does not overwrite");
assert.deepEqual(applyOperation(small, { op: "move", from: "/a/b", path: "/e" }), { a: { c: [1, 2] }, d: 2, e: 1 });
assert.equal(applyOperation(small, { op: "replace", path: "/a/c/0", value: 9 }).a.c[0], 9);
assert.equal(applyOperation(small, { op: "remove", path: "/a/c/0" }), null, "an array element is not removed: its neighbours would move");
assert.equal(applyOperation(small, { op: "frobnicate", path: "/d" }), null);
assert.equal(applyOperation(small, { op: "replace", path: "/q/r", value: 1 }), null);
assert.equal(applyOperations(small, [{ op: "replace", path: "/d", value: 1 }, { op: "replace", path: "/zzz", value: 1 }]), null, "one that fails fails the set");
assert.equal(pointerOfPath({ root: { type: "col", children: [{ type: "box" }, { type: "row", children: [{ type: "box" }] }] } }, "root/1/0", ["width"]), null, "no such member");
assert.equal(pointerOfPath({ root: { type: "col", children: [{ type: "box" }, { type: "row", children: [{ type: "box", width: 1 }] }] } }, "root/1/0", ["width"]), "/root/children/1/children/0/width");

{
  const stale = { rule: "x", fix_ops: [{ op: "replace", path: "/zzz", value: 1 }], fix_safe: true };
  const [kept] = keepApplicable(small, [stale]);
  assert.ok(!("fix_ops" in kept) && !("fix_safe" in kept), "an operation for a place the document lacks is dropped, not sent");
  assert.ok("fix_ops" in keepApplicable(small, [{ rule: "x", fix_ops: [{ op: "replace", path: "/d", value: 1 }] }])[0]);
}

// --- findings that carry a fix -----------------------------------------------------------------

const rooms = () => ({
  lumilang: 1, id: "t", root: { type: "col", width: "fill", height: "fill", children: [
    { type: "col", id: "list", width: "fill", each: { $: "rooms", limit: 8 }, children: [{ type: "label", id: "name", text: "{name}" }] },
  ] },
});
{
  const found = refused(rooms());
  const hit = found.find((f) => f.data?.code === "each-field");
  assert.ok(hit, JSON.stringify(found));
  assert.equal(hit.message, "'text' reads 'name', which is a field of each list item: without the dot it names a state key, and there is none");
  assert.equal(hit.fix, "Write '.name'");
  assert.deepEqual(hit.fix_ops, [{ op: "replace", path: "/root/children/0/children/0/text", value: "{.name}" }]);
  assert.equal(hit.fix_safe, true);
  assert.deepEqual(refused(applyOperations(rooms(), hit.fix_ops)), [], "the dot mends it");
}
{
  const doc = { lumilang: 1, id: "t", root: { type: "col", width: "fill", height: "fill", children: [
    { type: "button", id: "button", text: "a", on: { tap: "a" }, width: "fill", height: "10mm" },
    { type: "button", text: "b", on: { tap: "b" }, width: "fill", height: "10mm" },
    { type: "button", text: "c", on: { tap: "c" }, width: "fill", height: "10mm" }] } };
  const [first, second] = refused(doc);
  assert.deepEqual(first.fix_ops, [{ op: "add", path: "/root/children/1/id", value: "button_2" }]);
  assert.deepEqual(second.fix_ops, [{ op: "add", path: "/root/children/2/id", value: "button_3" }], "each id is new, also to the others fixed at once");
  assert.equal(first.fix_safe, false, "a name is the author's to choose");
  doc.root.children[1].id = "button";
  const dup = refused(doc).find((f) => f.data?.code === "duplicate-id");
  assert.deepEqual(dup.fix_ops, [{ op: "replace", path: "/root/children/1/id", value: "button_2" }]);
}
{
  const doc = { lumilang: 1, id: "t", root: { type: "box", width: "fill", height: "fill", children: [{ type: "box", id: "b", at: [45.523, 40], width: 3, height: 3 }] } };
  const hit = refused(doc)[0];
  assert.deepEqual(hit.fix_ops, [{ op: "replace", path: "/root/children/0/at/0", value: 45.52 }]);
  assert.equal(hit.fix_safe, true);
}
{
  /* A node inside an expanded component is not where the pointer says: no fix is offered there, one is offered on the document's own node. */
  const doc = { lumilang: 1, id: "t", components: { chip: { root: { type: "text", text: "x" } } },
    root: { type: "col", width: "fill", height: "fill", children: [{ type: "chip", id: "c1" }, { type: "label", id: "own", text: "y", margin_x: "1mm" }] } };
  const found = refused(doc);
  assert.ok(found.length >= 2, JSON.stringify(found));
  assert.ok(found.some((f) => f.message.includes('"text" is not a node type')), "the fault is inside the component");
  for (const f of found) assert.ok(!f.fix_ops || f.path === "root/1/margin_x", `${f.path}: ${JSON.stringify(f.fix_ops)}: it would retype the instance`);
  const own = { lumilang: 1, id: "t", components: { chip: { root: { type: "label", text: "x" } } },
    root: { type: "col", width: "fill", height: "fill", children: [{ type: "chip", id: "c1" }, { type: "label", id: "own", text: "y", width: "20px" }] } };
  assert.deepEqual(refused(own)[0].fix_ops, [{ op: "replace", path: "/root/children/1/width", value: 20 }], "the document's own node keeps its fix");
}

{
  /* A suggested id is new to the layers too, and no fix is offered on a node a component defines. */
  const layered = { lumilang: 1, id: "t", layers: [{ id: "main_2", root: { type: "box", width: 5, height: 5 } }],
    root: { type: "col", width: "fill", height: "fill", children: [{ type: "box", id: "main", width: 5, height: 5 }, { type: "box", id: "main", width: 5, height: 5 }] } };
  assert.deepEqual(refused(layered).find((f) => f.data?.code === "duplicate-id").fix_ops, [{ op: "replace", path: "/root/children/1/id", value: "main_3" }]);
  const inside = { lumilang: 1, id: "t", components: { chip: { root: { type: "row", children: [{ type: "box", id: "x", width: 5, height: 5 }, { type: "box", id: "x", width: 5, height: 5 }] } } },
    root: { type: "col", width: "fill", height: "fill", children: [{ type: "chip", id: "c1" }] } };
  const duplicate = refused(inside).find((f) => f.data?.code === "duplicate-id");
  assert.ok(duplicate, "the fault is inside the component");
  assert.ok(!("fix_ops" in duplicate), "an id built from the instance's name is not written into the definition");
  /* A bare name read inside an expression has no operation, only the dot to write. */
  const expression = rooms();
  expression.root.children[0].children[0].hidden = "{name > 1}";
  const dotted = refused(expression).find((f) => f.data?.code === "each-field" && f.property?.[0] === "hidden");
  assert.ok(dotted && !("fix_ops" in dotted), "an expression needs its text rewritten, which is not offered");
}

// --- --fix -------------------------------------------------------------------------------------

const careless = () => ({
  _doc: "kept", lumilang: "1.0", id: "dimmer", classes: { btn: { borderRadius: "1.5mm", "background-color": "accent" } },
  root: { type: "col", width: "fill", height: "fill", gap: "3", children: [
    { type: "text", text: "Hi", bg: "accent", textAlign: "center" },
    { type: "div", width: "20px", height: "9 mm", children: [{ type: "label", id: "x", text: "x" }] },
    { type: "button", id: "b", text: "b", on: { click: "b" }, width: "1cm", height: "auto" },
    { type: "label", text: "y", margin_x: "2mm" },
    { type: "box", width: "101%", height: 5 },
  ] },
});
{
  const first = fixDocument(careless());
  const again = fixDocument(first.doc);
  assert.deepEqual(again.changes, [], "a fixed document is its own fix");
  assert.deepEqual(again.doc, first.doc);
  assert.deepEqual(fixDocument(careless()).doc, first.doc, "the same document gives the same result");
  assert.ok(first.changes.length >= 11, `changes: ${first.changes.length}`);
  assert.equal(first.doc._doc, "kept", "a note stays");
  assert.equal(first.doc.lumilang, 1);
  assert.equal(first.doc.root.children[0].type, "label");
  assert.deepEqual(first.doc.root.children[0].style, { "background-color": "accent" });
  assert.equal(first.doc.root.children[0]["text-align"], "center");
  assert.equal(first.doc.root.children[2].on.tap, "b");
  assert.equal(first.doc.root.children[3].margin_x, "2mm", "margin_x has no safe fix: it is left, still refused");
  assert.ok(first.rest.some((f) => f.severity === "error" && f.where === "root/3/margin_x"), "and still reported");
  assert.equal(first.doc.root.children[4].width, "101%", "a fix that cuts a share is the author's to apply: offered, not made");
  assert.ok(first.rest.some((f) => f.where === "root/4/width" && f.fix_ops?.length && f.fix_safe === false), "with its ready operation");
  assert.ok(first.rest.every((f) => !f.fix_safe), "nothing safe is left");
  const before = JSON.stringify(careless());
  fixDocument(careless());
  assert.equal(JSON.stringify(careless()), before);
}
{
  /* Two fixes on one key do not both apply in one pass; the second is found again on the next. */
  const doc = { lumilang: 1, id: "t", root: { type: "label", text: "x", bg: "accent", background: "surface-1" } };
  const { doc: fixed } = fixDocument(doc);
  assert.deepEqual(Object.keys(fixed.root).sort(), ["background", "style", "text", "type"].sort(), "the second move would overwrite the first: left");
}
assert.equal(writeLike("{\n  \"a\": 1\n}\n", { a: 2 }), "{\n  \"a\": 2\n}\n", "its indent, its last newline");
assert.equal(writeLike("{\"a\":1}", { a: 2 }), "{\"a\":2}");
assert.equal(writeLike("{\n\t\"a\": 1\n}", { a: 2 }), "{\n\t\"a\": 2\n}");

const cli = (...args) => spawnSync("node", [join(HERE, "cli.js"), ...args], { encoding: "utf8" });
{
  const dir = mkdtempSync(join(tmpdir(), "lumilangfix-"));
  try {
    const file = join(dir, "doc.lumi.json");
    const original = `${JSON.stringify(careless(), null, 2)}\n`;
    writeFileSync(file, original);
    const dry = cli("--fix", "--dry-run", file);
    assert.match(dry.stdout, /would change \d+ place\(s\)/);
    assert.equal(readFileSync(file, "utf8"), original, "a dry run changes nothing");
    const run = cli("--fix", file);
    assert.match(run.stdout, /\[ FIX {2}\] schema +classes\/btn\/borderRadius: .*moved \/classes\/btn\/borderRadius to \/classes\/btn\/border-radius/);
    assert.match(run.stdout, /changed \d+ place\(s\)/);
    assert.equal(run.status, 1, "a refusal that no safe fix mends still exits 1");
    const fixed = readFileSync(file, "utf8");
    assert.ok(fixed.startsWith("{\n  \"_doc\""), "the file keeps its indent");
    assert.ok(fixed.endsWith("}\n"));
    const second = cli("--fix", file);
    assert.match(second.stdout, /changed 0 place\(s\)/, "run twice, nothing the second time");
    assert.equal(readFileSync(file, "utf8"), fixed);
    const clean = join(dir, "clean.lumi.json");
    writeFileSync(clean, '{"lumilang":1,"id":"a","root":{"type":"label","text":"hi"}}');
    assert.equal(cli("--fix", clean).status, 0);
    assert.equal(readFileSync(clean, "utf8"), '{"lumilang":1,"id":"a","root":{"type":"label","text":"hi"}}', "a document with nothing to fix is not rewritten");
    assert.equal(cli("--dry-run", clean).status, 2, "--dry-run goes with --fix");
    const twice = join(dir, "twice.lumi.json");
    const repeated = '{"lumilang":1,"id":"a","root":{"type":"label","text":"hi","text":"ho","width":"20px"}}';
    writeFileSync(twice, repeated);
    assert.equal(cli("--fix", twice).status, 1, "a member said twice is refused");
    assert.equal(readFileSync(twice, "utf8"), repeated, "and not rewritten with one of the two gone");
    const windows = join(dir, "windows.lumi.json");
    writeFileSync(windows, '{\r\n  "lumilang": 1,\r\n  "id": "a",\r\n  "root": { "type": "label", "text": "hi", "width": "20px" }\r\n}\r\n');
    cli("--fix", windows);
    const crlf = readFileSync(windows, "utf8");
    assert.ok(crlf.includes('"width": 20') && !/[^\r]\n/.test(crlf), "a Windows file keeps its line endings");
    writeFileSync(clean, "{ not json");
    assert.equal(cli("--fix", clean).status, 1, "a parse fault is refused, not fixed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log("test_fix: ok");

// --- planted slips -----------------------------------------------------------------------------

const SLIPS = [
  ["lumilangfix.js", "f.fix_safe === true && ", "", "an unsafe fix is applied"],
  ["lumilangfix.js", "if (!applied || seen.has(state)) return { doc: current, changes, rest: findings };", "if (pass > 0) return { doc: current, changes, rest: findings };", "the loop stops after one pass"],
  ["fixops.js", "if (operation.op === \"add\") return Array.isArray(holder) || last in holder ? null : { target };", "if (operation.op === \"add\") return { target };", "add overwrites"],
  ["fixops.js", "|| last in holder ? null : { target, from };", "? null : { target, from };", "move overwrites"],
  ["fixops.js", "if (applies) return finding;", "return finding;", "an operation that does not apply is sent"],
  ["lumilangcheck.js", "{ ...rest, fix_ops: ops, fix_safe:", "{ ...rest, fix_safe:", "a fix on a finding is never made ready"],
  ["lumilangcheck.js", "    delete out.fixLater;\n", "", "a component's fix reaches an instance"],
  ["cli.js", "if (duplicateKeys(source).length) return;", "", "a repeated member is rewritten away"],
  ["lumilangcheck.js", "...(doc.layers || []).map((layer) => layer.id), ", "", "a suggested id collides with a layer"],
  ["lumilangfix.js", ".replace(/\\n/g, text.includes(\"\\r\\n\") ? \"\\r\\n\" : \"\\n\")", "", "a Windows file is rewritten with other line endings"],
  ["lumilangcheck.js", "if ((out.fix_ops || out.fixLater) && (path !== nodePathSegs(f.path).join(\"/\") || o.instance)) {", "if (false) {", "a fix for another document reaches this one"],
  ["lumilangcheck.js", "if (inside && itemFields(state, eachKey).has(key)) {", "if (false) {", "an each member without its dot gets no fix"],
  ["cli.js", "if (places && !args.dryRun) writeFileSync", "if (places) writeFileSync", "a dry run writes the file"],
];
if (process.argv.includes("--mutants")) await runSlips("test_fix.mjs", SLIPS);
