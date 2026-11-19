/* The bundle: one dependency-free module, the same bytes as the tool, a name-list build that is small and
 * self-contained, a build that is reproducible, and a fetch that refuses what is not the pin.
 * `node packages/lumilang-icons/test_bundle.mjs` @req REG-7 @req UI-63 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { readPin, sha256, untar } from "./build/fetch.mjs";
import { iconA8 } from "./index.js";

const here = fileURLToPath(new URL(".", import.meta.url));
const golden = JSON.parse(readFileSync(join(here, "golden", "js.json"), "utf8"));
const set = JSON.parse(readFileSync(join(here, "icons.json"), "utf8"));
const dir = mkdtempSync(join(tmpdir(), "lumilang-icons-bundle-"));
const build = (...args) => spawnSync(process.execPath, [join(here, "build", "bundle.mjs"), ...args], { encoding: "utf8" });
try {
  // The full build: reproducible, and the bytes the golden test pins.
  const full = join(dir, "full.mjs");
  const b = build("--out", full);
  assert.equal(b.status, 0, b.stderr);
  const src = readFileSync(full, "utf8");
  assert.equal(createHash("sha256").update(src).digest("hex"), golden.bundle_sha256, "the full bundle is byte for byte the pinned one (a change to the data, the parser or the rasteriser: bump TOOL_VERSION and re-record)");
  const again = join(dir, "again.mjs");
  assert.equal(build("--out", again).status, 0);
  assert.equal(readFileSync(again, "utf8"), src, "building twice gives the same file");
  assert.equal(readFileSync(join(here, "dist", "lumilang-icons.mjs"), "utf8"), src, "dist/ is the build of the pin");
  assert.doesNotMatch(src, /^\s*import\s|\brequire\(|\bimport\(/m, "the bundle imports nothing");
  assert.match(src.slice(0, 600), /Apache License 2\.0/, "the attribution travels with the data");
  const full$ = await import(pathToFileURL(full).href);
  assert.equal(full$.version, golden.version);
  assert.equal(full$.names().length, golden.icons);
  assert.equal(full$.iconA8("heart-pulse", 40).data, iconA8("heart-pulse", 40).data);
  console.log(`full bundle: ${src.length} B raw, ${gzipSync(src, { level: 9 }).length} B gzip, ${full$.names().length} icons`);

  // The name-list build: only those names, same bytes for them, self-contained.
  const list = join(dir, "names.txt");
  writeFileSync(list, `# a list\nmdi:${set.icons[0]}\n${set.icons.slice(1).join("\n")}\n\n${set.icons[0]}\n`);
  const small = join(dir, "small", "bundle.mjs");
  const s = build("--names", list, "--out", small);
  assert.equal(s.status, 0, s.stderr);
  const sm = await import(pathToFileURL(small).href);
  assert.deepEqual(sm.names(), [...set.icons].sort(), "exactly the listed names, sorted, once");
  for (const n of set.icons) assert.equal(sm.iconA8(n, 40).data, full$.iconA8(n, 40).data, `${n} is drawn the same by both builds`);
  assert.throws(() => sm.iconA8("thermostat", 24), (e) => e.name === "UnknownIconError" && e.nearest.every((n) => set.icons.includes(n)) && e.nearest.length === 3, "an unlisted name offers the three nearest of the list");
  assert.ok(readFileSync(small, "utf8").length < 120000, "30 icons are a small file");
  console.log(`name-list bundle (${set.icons.length} icons): ${readFileSync(small, "utf8").length} B raw`);
  writeFileSync(list, "lock\nlok\nheart-pulse\n");
  const bad = build("--names", list, "--out", join(dir, "bad.mjs"));
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /names the font lacks: lok/);

  // The pin: both files carry a version, a url, a sha256 and the licence; fetching checks every digest.
  for (const n of ["mdi-js", "mdi-font"]) {
    const pin = readPin(n);
    assert.match(pin.sha256, /^[0-9a-f]{64}$/);
    assert.equal(pin.version, "7.4.47");
    assert.equal(pin.license, "Apache-2.0");
    assert.ok(Object.values(pin.files).every((h) => /^[0-9a-f]{64}$/.test(h)));
    assert.ok(pin.url.startsWith("https://registry.npmjs.org/"));
  }
  assert.equal(readPin("mdi-font").sha256, "66131558352dc8df724feac30f3b7bf7ee7311a79e4f8436f3637c0993edb773", "the font tarball display-fleet's panel pins");
  const header = (name, size) => { const h = Buffer.alloc(512); h.write(name, 0); h.write(size.toString(8).padStart(11, "0"), 124); h[156] = 48; return h; };
  const body = Buffer.from("hello");
  const tar = Buffer.concat([header("package/a.txt", 5), body, Buffer.alloc(507), Buffer.alloc(1024)]);
  assert.deepEqual(Object.keys(untar(tar)), ["package/a.txt"]);
  assert.equal(untar(tar)["package/a.txt"].toString(), "hello");
  assert.equal(sha256(body), createHash("sha256").update(body).digest("hex"));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log("test_bundle: ok");
