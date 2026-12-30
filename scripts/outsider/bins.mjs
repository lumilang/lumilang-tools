/* Every command of the installed packages, run as a person runs it, from the packed files only. Run in the folder that holds node_modules. */
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { check, done, run, stack } from "./harness.mjs";

const version = JSON.parse((await import("node:fs")).readFileSync("node_modules/@lumilang/check/package.json", "utf8")).version;
mkdirSync("docs/sub", { recursive: true });
const ok = '{"lumilang": 1, "id": "ok", "root": {"type": "label", "text": "hello"}}';
const bad = '{"lumilang": 1, "id": "bad", "root": {"type": "label", "colour": 1}}';
writeFileSync("docs/ok.lumi.json", ok);
writeFileSync("docs/bad.lumi.json", bad);
writeFileSync("docs/sub/second.lumi.json", ok.replace('"ok"', '"second"'));
writeFileSync("docs/broken.json", "{oops");
writeFileSync("docs/x.lumi.xml", '<lumilang lumilang="1" id="x"><label text="a"/></lumilang>');
writeFileSync("docs/manifest.json", JSON.stringify({ types: ["label"], features: ["inline_values"], panel: { w: 240, h: 240, dpi: 150 } }));
writeFileSync("docs/notjson.json", "not json");
writeFileSync("docs/box.lumi.json", '{"lumilang": 1, "id": "box", "root": {"type": "box", "children": [{"type": "label", "text": "a"}]}}');

// --- lumilangcheck: the render checker's command ---
let r = run("lumilangcheck", ["docs/ok.lumi.json"]);
check("lumilangcheck: a good document is accepted (exit 0)", r.code === 0 && /^accepted/m.test(r.out), r.out + r.err);
check("lumilangcheck: without --manifest it says what it did not check", /no --manifest/.test(r.out) && !/safe to send to this device/.test(r.out), r.out);
r = run("lumilangcheck", ["docs/ok.lumi.json", "--manifest", "docs/manifest.json"]);
check("lumilangcheck: with a manifest it says it is safe to send to this device", r.code === 0 && /safe to send to this device/.test(r.out), r.out + r.err);
r = run("lumilangcheck", ["docs/box.lumi.json", "--manifest", "docs/manifest.json"]);
check("lumilangcheck: a node the device cannot draw is refused (exit 1)", r.code === 1 && /capability/.test(r.out) && /^refused/m.test(r.out), r.out + r.err);
r = run("lumilangcheck", ["docs/bad.lumi.json"]);
check("lumilangcheck: a bad document is refused (exit 1) with the key named", r.code === 1 && /colour/.test(r.out) && /^refused/m.test(r.out), r.out + r.err);
r = run("lumilangcheck", ["docs/bad.lumi.json", "--json"]);
let j; try { j = JSON.parse(r.out); } catch { /* reported below */ }
check("lumilangcheck --json: one JSON object, exit 1, the problem has severity, rule and message",
  r.code === 1 && j?.accepted === false && j.documents?.[0]?.file === "docs/bad.lumi.json" && j.documents[0].problems.some((p) => p.severity === "error" && p.rule && p.message), r.out + r.err);
r = run("lumilangcheck", ["docs/ok.lumi.json", "--json"]);
j = JSON.parse(r.out || "{}");
check("lumilangcheck --json: a good document is accepted, device_checked false", r.code === 0 && j.accepted === true && j.device_checked === false, r.out);
r = run("lumilangcheck", ["docs"]);
check("lumilangcheck: a folder checks every .lumi.json under it, and sums up", r.code === 1 && /== docs\/sub\/second\.lumi\.json/.test(r.out) && /4 documents: 3 accepted, 1 refused/.test(r.out), r.out + r.err);
r = run("lumilangcheck", ["docs/ok.lumi.json", "docs/sub/second.lumi.json"]);
check("lumilangcheck: several files, all good (exit 0)", r.code === 0 && /2 documents: 2 accepted, 0 refused/.test(r.out), r.out + r.err);
r = run("lumilangcheck", ["-"], { input: ok });
check("lumilangcheck: - reads standard input", r.code === 0 && /^accepted/m.test(r.out), r.out + r.err);
r = run("lumilangcheck", ["docs/broken.json"]);
check("lumilangcheck: text that is not JSON is refused in a sentence (exit 1), no stack", r.code === 1 && /not valid JSON/.test(r.out) && !stack(r), r.out + r.err);
r = run("lumilangcheck", ["nope.json"]);
check("lumilangcheck: a missing file is one line, exit 2", r.code === 2 && r.err.trim() === "lumilangcheck: nope.json: no such file", r.err);
r = run("lumilangcheck", ["docs/sub", "--manifest", "nope.json"]);
check("lumilangcheck: a missing --manifest file is one line, exit 2", r.code === 2 && /^lumilangcheck: nope\.json: no such file\n$/.test(r.err), r.err);
r = run("lumilangcheck", ["docs/ok.lumi.json", "--manifest", "docs/notjson.json"]);
check("lumilangcheck: a --manifest that is not JSON is one line, exit 2", r.code === 2 && /^lumilangcheck: --manifest docs\/notjson\.json: not valid JSON/.test(r.err) && !stack(r), r.err);
r = run("lumilangcheck", ["docs/x.lumi.xml"]);
check("lumilangcheck: LumiLang XML says how first (use lumilang-lsp --check), exit 2", r.code === 2 && /^lumilangcheck: use lumilang-lsp --check docs\/x\.lumi\.xml/.test(r.err), r.err);
r = run("lumilangcheck", ["--wat", "docs/ok.lumi.json"]);
check("lumilangcheck: an unknown option is one line, exit 2", r.code === 2 && /unrecognized option '--wat'/.test(r.err) && !stack(r), r.err);
r = run("lumilangcheck", []);
check("lumilangcheck: no argument prints the usage on standard error, exit 2", r.code === 2 && /^usage: lumilangcheck/.test(r.err), r.err);
r = run("lumilangcheck", ["--version"]);
check("lumilangcheck: --version", r.code === 0 && r.out.trim() === `lumilangcheck ${version}`, r.out + r.err);
r = run("lumilangcheck", ["--help"]);
check("lumilangcheck: --help (exit 0)", r.code === 0 && /^usage: lumilangcheck/.test(r.out), r.out + r.err);

// --- lumilangcheck --fix and --emit: the writing commands the README shows ---
const fixable = '{\n  "lumilang": 1,\n  "id": "fixme",\n  "root": {\n    "type": "col",\n    "children": [\n      { "type": "button", "id": "b", "text": "go", "onTap": { "set": { "x": 1 } } }\n    ]\n  }\n}\n';
writeFileSync("docs/fixme.lumi.json", fixable);
r = run("lumilangcheck", ["docs/fixme.lumi.json"]);
check("lumilangcheck: a button with onTap is refused, the message says where it goes", r.code === 1 && /on\.tap/.test(r.out), r.out + r.err);
r = run("lumilangcheck", ["docs/fixme.lumi.json", "--fix", "--dry-run"]);
check("lumilangcheck --fix --dry-run: says what it would change and changes nothing", /would change 1 place/.test(r.out) && readFileSync("docs/fixme.lumi.json", "utf8") === fixable, r.out + r.err);
r = run("lumilangcheck", ["docs/fixme.lumi.json", "--fix"]);
const fixed = readFileSync("docs/fixme.lumi.json", "utf8");
check("lumilangcheck --fix: writes on.tap into the file, keeps its layout, and the document is then accepted",
  r.code === 0 && /changed 1 place/.test(r.out) && !fixed.includes("onTap") && JSON.parse(fixed).root.children[0].on.tap && fixed.includes('\n  "root"') && /^accepted/m.test(r.out), r.out + r.err + fixed);
writeFileSync("docs/styled.lumi.json", '{"lumilang": 1, "id": "styled", "root": {"type": "box", "width": 20, "height": 20, "background-color": "#112233"}}');
r = run("lumilangcheck", ["docs/styled.lumi.json", "--emit"]);
let emitted; try { emitted = JSON.parse(r.out); } catch { /* reported below */ }
check("lumilangcheck --emit: prints the document as the panel reads it, the paint moved into `style`", r.code === 0 && emitted?.root?.style?.["background-color"] === "#112233" && !("background-color" in emitted.root), r.out + r.err);
r = run("lumilangcheck", ["docs/ok.lumi.json", "--fix", "--emit"]);
check("lumilangcheck: --fix with --emit is one line, exit 2", r.code === 2 && !stack(r), r.err);

// --- documents the checker must meet without a stack trace, a hang or a read outside the folder named ---
writeFileSync("docs/null.lumi.json", "null");
r = run("lumilangcheck", ["docs/null.lumi.json"]);
check("lumilangcheck: a document that is null is refused in a sentence (exit 1)", r.code === 1 && /null/.test(r.out) && !stack(r), r.out + r.err);
writeFileSync("docs/bom.lumi.json", `\uFEFF${ok}`);
r = run("lumilangcheck", ["docs/bom.lumi.json"]);
check("lumilangcheck: a file with a byte order mark is read (exit 0)", r.code === 0, r.out + r.err);
r = run("lumilangcheck", ["docs/broken.json"]);
check("lumilangcheck: a syntax error names its line and column", /at line 1, column \d+/.test(r.out) || /line 1, column \d+/.test(r.out), r.out + r.err);
const nest = 5000;
writeFileSync("docs/deep.lumi.json", `{"lumilang": 1, "id": "deep", "root": {"type": "box", "children": [${"[".repeat(nest)}${"]".repeat(nest)}]}}`);
for (const [bin, args] of [["lumilangcheck", ["docs/deep.lumi.json"]], ["lumilang-lsp", ["--check", "docs/deep.lumi.json"]]]) {
  r = run(bin, args);
  check(`${bin}: a document nested ${nest} deep is refused as past the panel's limit (exit 1), no stack`, r.code === 1 && /nests \d+ levels deep/.test(r.out) && !stack(r), r.out + r.err);
}
const wide = 20000;
writeFileSync("docs/wide.lumi.json", JSON.stringify({ lumilang: 1, id: "wide", root: { type: "col", id: "c", children: Array.from({ length: wide }, (_, i) => ({ type: "label", text: `a${i}` })) } }));
const began = Date.now();
r = run("lumilangcheck", ["docs/wide.lumi.json"]);
check(`lumilangcheck: ${wide} labels in one column are checked in under 15 s (a quadratic walk took 11 s here once)`, r.code === 0 && Date.now() - began < 15000, `${Date.now() - began} ms\n${r.out}${r.err}`);
try { symlinkSync("/etc/hostname", "docs/sub/link.lumi.json"); } catch { /* a system without /etc/hostname: the check below then has nothing to prove */ }
r = run("lumilangcheck", ["docs/sub"]);
check("lumilangcheck: a link inside the folder named is not followed", !/link\.lumi\.json/.test(r.out), r.out + r.err);

// --- the other commands of @lumilang/check ---
for (const bin of ["lumilanglib", "lumilanginterface", "lumilang-format", "lumilang-lsp", "lumilang-roundtrip"]) {
  r = run(bin, ["--version"]);
  check(`${bin}: --version`, r.code === 0 && r.out.trim() === `${bin} ${version}`, r.out + r.err);
  r = run(bin, ["--help"]);
  check(`${bin}: --help (exit 0)`, r.code === 0 && /usage/i.test(r.out), r.out + r.err);
}
r = run("lumilanglib", ["resolve", "nope.json"]);
check("lumilanglib: a missing file is one line, exit 2", r.code === 2 && /^lumilanglib: nope\.json: no such file\n$/.test(r.err), r.err);
r = run("lumilanginterface", ["docs/ok.lumi.json"]);
check("lumilanginterface: prints the state keys as JSON", r.code === 0 && Array.isArray(JSON.parse(r.out).keys), r.out + r.err);
r = run("lumilang-roundtrip", ["docs/ok.lumi.json"]);
check("lumilang-roundtrip: a document goes through XML and back", r.code === 0 && /1 documents, 1 identical/.test(r.out), r.out + r.err);

// --- lumilang-format ---
r = run("lumilang-format", ["docs/ok.lumi.json"]);
check("lumilang-format: prints the formatted document", r.code === 0 && JSON.parse(r.out).id === "ok", r.out + r.err);
writeFileSync("docs/formatted.lumi.json", r.out);
r = run("lumilang-format", ["--check", "docs/formatted.lumi.json"]);
check("lumilang-format --check: a formatted file passes", r.code === 0 && /1 file\(s\) formatted/.test(r.out), r.out + r.err);
r = run("lumilang-format", ["--check", "docs/ok.lumi.json"]);
check("lumilang-format --check: a file that is not formatted exits 1 naming it", r.code === 1 && /docs\/ok\.lumi\.json: not formatted/.test(r.out), r.out + r.err);
r = run("lumilang-format", ["--stdin", "json"], { input: ok });
check("lumilang-format --stdin json", r.code === 0 && JSON.parse(r.out).id === "ok", r.out + r.err);
r = run("lumilang-format", ["nope.json"]);
check("lumilang-format: a missing file is one line, exit 2", r.code === 2 && /^lumilang-format: nope\.json: no such file\n$/.test(r.err), r.err);
r = run("lumilang-format", ["docs/broken.json"]);
check("lumilang-format: text that is not JSON is one line, exit 1", r.code === 1 && !stack(r), r.out + r.err);

// --- lumilang-lsp --check and its usage ---
r = run("lumilang-lsp", ["--check", "docs/ok.lumi.json"]);
check("lumilang-lsp --check: a good file, exit 0, the summary on standard error", r.code === 0 && r.out === "" && /1 file\(s\) checked, no findings/.test(r.err), r.out + r.err);
r = run("lumilang-lsp", ["--check", "docs/bad.lumi.json"]);
check("lumilang-lsp --check: FILE:LINE:COL lines, exit 1", r.code === 1 && /^docs\/bad\.lumi\.json:\d+:\d+: error /m.test(r.out), r.out + r.err);
r = run("lumilang-lsp", ["--check", "docs/x.lumi.xml"]);
check("lumilang-lsp --check: LumiLang XML too", r.code === 0, r.out + r.err);
r = run("lumilang-lsp", ["--check", "nope.json"]);
check("lumilang-lsp --check: a missing file is one line, exit 2", r.code === 2 && /^lumilang-lsp: nope\.json: no such file\n$/.test(r.err), r.err);
r = run("lumilang-lsp", []);
check("lumilang-lsp: without --stdio or --check it prints its usage, exit 2, no vscode-languageserver text", r.code === 2 && /^usage: lumilang-lsp --stdio/.test(r.err) && !/node-ipc is|Connection input stream/.test(r.err), r.err);
done("commands");
