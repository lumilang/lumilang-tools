/* The commands read a document that arrives in a code fence as lumilangcheck does (test_unfence.mjs holds the rules): `lumilangcheck` checks the
 * bare document and says the fence was removed, `--fix` writes the bare document back, `--emit` prints it, and `lumilanglib resolve` and
 * `lumilanginterface` read it. `node test_unfence_cli.mjs` */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const GOOD = '{"lumilang": 1, "id": "ok", "root": {"type": "label", "text": "hello"}}';
const BAD = '{"lumilang": 1, "id": "t", "root": {"type": "label", "text": "hi", "colour": 1}}';
const UNITS = '{"lumilang": 1, "id": "t", "root": {"type": "box", "width": "20px", "height": 10}}';
const fenced = (doc, open = "```json", close = "```") => `${open}\n${doc}\n${close}\n`;

const here = (file) => fileURLToPath(new URL(file, import.meta.url));
const run = (script, ...args) => {
  const r = spawnSync("node", [here(script), ...args], { encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const dir = mkdtempSync(join(tmpdir(), "unfence-"));
const file = (name, content) => { const path = join(dir, name); writeFileSync(path, content); return path; };
try {
  // lumilangcheck
  const ok = run("cli.js", file("ok.json", fenced(GOOD)));
  assert.equal(ok.code, 0, ok.out);
  assert.match(ok.out, /^\[ {2}ok {2}\] info {8}line 1:/m, "an info line, not a refusal");
  assert.match(ok.out, /line 1: the document is wrapped in a code fence: a document is bare JSON, so the fence around it was removed\. Reply with the document only, without a code fence\./);
  assert.match(ok.out, /^accepted/m);
  const wrong = run("cli.js", file("wrong.json", fenced(BAD)));
  assert.equal(wrong.code, 1, "the bare document's own findings still refuse it");
  assert.match(wrong.out, /root\/colour/);
  const mixed = run("cli.js", file("mixed.json", `Here is the document:\n${GOOD}\n`));
  assert.equal(mixed.code, 1);
  assert.match(mixed.out, /document-text line 1: 'Here is the document:' stands outside the document/);

  // --fix writes the bare document back and says so
  const target = file("fix.json", `Here is the document:\n${fenced(GOOD)}`);
  const dry = run("cli.js", "--fix", "--dry-run", target);
  assert.equal(readFileSync(target, "utf8"), `Here is the document:\n${fenced(GOOD)}`, "--dry-run changes nothing");
  assert.match(dry.out, /would change 2 place\(s\)/);
  const fixed = run("cli.js", "--fix", target);
  assert.equal(fixed.code, 0, fixed.out);
  assert.equal(readFileSync(target, "utf8"), `${GOOD}\n`, "the file holds the bare document, as it was written");
  assert.match(fixed.out, /\[ FIX {2}\] code-fence {1,}line 2: the document is wrapped in a code fence.*Removed from the file/);
  assert.match(fixed.out, /\[ FIX {2}\] fence-text {1,}line 1: 'Here is the document:' stands outside the code fence.*Removed from the file/);
  assert.match(fixed.out, /changed 2 place\(s\)/);
  assert.doesNotMatch(fixed.out.split("changed 2 place(s)")[1], /fence/, "checked again after the rewrite: no note left");
  // a fence and another safe fix in one file
  const both = file("both.json", fenced(UNITS));
  run("cli.js", "--fix", both);
  assert.deepEqual(JSON.parse(readFileSync(both, "utf8")), { lumilang: 1, id: "t", root: { type: "box", width: 20, height: 10 } }, "the fix is applied");
  assert.doesNotMatch(readFileSync(both, "utf8"), /`/, "and the fence is gone");
  // a file that is refused is not rewritten
  const keep = file("keep.json", `${fenced(GOOD)}\n${fenced(GOOD)}`);
  run("cli.js", "--fix", keep);
  assert.equal(readFileSync(keep, "utf8"), `${fenced(GOOD)}\n${fenced(GOOD)}`, "two fences are left as they are");

  // --emit prints the bare document, and says so on standard error
  const emitted = run("cli.js", "--emit", file("emit.json", fenced(GOOD)));
  assert.equal(emitted.code, 0);
  assert.deepEqual(JSON.parse(emitted.out), JSON.parse(GOOD), "standard output is the bare document");
  assert.doesNotMatch(emitted.out, /`/);
  assert.match(emitted.err, /the document is wrapped in a code fence/);
  const emitBare = run("cli.js", "--emit", file("emitbare.json", GOOD));
  assert.equal(emitBare.err, "", "a bare document: nothing on standard error");
  assert.equal(emitBare.out, emitted.out, "the same bare document either way");
  assert.equal(run("cli.js", "--emit", join(dir, "missing.json")).code, 2, "a file that is not there is a usage error, as before");
  const emitMixed = run("cli.js", "--emit", file("emitmixed.json", `Here is the document:\n${GOOD}`));
  assert.equal(emitMixed.code, 1);
  assert.equal(emitMixed.out, "");
  assert.match(emitMixed.err, /stands outside the document/);

  // lumilanglib resolve and lumilanginterface read a document file too
  const resolved = run("libcli.js", "resolve", file("resolve.json", fenced(GOOD)));
  assert.equal(resolved.code, 0, resolved.err);
  assert.deepEqual(JSON.parse(resolved.out), JSON.parse(GOOD));
  assert.match(resolved.err, /^\[ {2}ok {2}\] info .*the document is wrapped in a code fence/m);
  const iface = run("interfacecli.js", file("iface.json", fenced(GOOD)));
  assert.equal(iface.code, 0, iface.err);
  assert.ok(Array.isArray(JSON.parse(iface.out).keys));
  assert.match(iface.err, /the document is wrapped in a code fence/);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log("test_unfence_cli: ok");
