/* The lumilang-icons command: render, names, version, the exit codes. `node packages/lumilang-icons/test_cli.mjs` @req UI-63 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { iconHeader } from "../lumilangcheck/icons.js";
import { iconA8 } from "./index.js";

const cli = fileURLToPath(new URL("./cli.js", import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
const dir = mkdtempSync(join(tmpdir(), "lumilang-icons-"));
try {
  const ok = run("render", "lock", "40");
  assert.equal(ok.status, 0, ok.stderr);
  const j = JSON.parse(ok.stdout);
  assert.deepEqual([j.name, j.w, j.h, j.bytes], ["lock", 40, 40, 1612]);
  assert.equal(j.data, iconA8("lock", 40).data);
  assert.equal(iconHeader(j.data).problem, undefined);

  const a8 = join(dir, "lock.a8");
  assert.equal(run("render", "lock", "30", "--out", a8).status, 0);
  assert.equal(Buffer.compare(readFileSync(a8), Buffer.from(iconA8("lock", 30).raw)), 0, "--out writes the raw image with its header");
  const pngFile = join(dir, "lock.png");
  assert.equal(run("render", "lock", "24", "--out", pngFile).status, 0);
  const p = readFileSync(pngFile);
  assert.deepEqual([...p.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.deepEqual([p.readUInt32BE(16), p.readUInt32BE(20)], [24, 24]);

  const bad = run("render", "lok", "24");
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /no icon 'lok'; nearest: lock, book, box/);
  assert.equal(run("render", "lock", "0").status, 2, "a size out of range is a usage error");
  assert.equal(run("render", "lock").status, 2);
  assert.equal(run("render", "lock", "24", "--out").status, 2, "--out with no file is a usage error");
  assert.equal(run().status, 2);
  assert.equal(run("--help").status, 0);

  const shape = run("shape", "home", "--size", "6", "--class", "icon");
  assert.equal(shape.status, 0, shape.stderr);
  assert.deepEqual(JSON.parse(shape.stdout), { type: "shapes", width: "6mm", height: "6mm", children: [
    { type: "path", d: "M10 20L10 14 14 14 14 20 19 20 19 12 22 12 12 3 2 12 5 12 5 20 10 20Z", view: [0, 0, 24, 24], class: "icon" }] });
  assert.equal(run("shape", "lok").status, 1, "an unknown name");
  assert.equal(run("shape", "home", "--size", "big").status, 2, "a size not in mm is a usage error");

  const names = run("names", "heart-pulse");
  assert.equal(names.status, 0);
  assert.equal(names.stdout.trim(), "heart-pulse");
  assert.ok(run("names").stdout.split("\n").length > 7000);
  assert.match(run("version").stdout, /^7\.4\.47\+\d+\n$/);

  // A directory with a space in its name: the default bundle is found beside the script (a URL's pathname is percent-encoded).
  const spaced = join(dir, "with space");
  mkdirSync(join(spaced, "dist"), { recursive: true });
  for (const file of ["cli.js", "index.js", "png.js", "vector.js"]) copyFileSync(new URL(`./${file}`, import.meta.url), join(spaced, file));
  copyFileSync(new URL("./dist/lumilang-icons.mjs", import.meta.url), join(spaced, "dist", "lumilang-icons.mjs"));
  const moved = spawnSync(process.execPath, [join(spaced, "cli.js"), "version"], { encoding: "utf8", env: { ...process.env, LUMILANG_ICONS_BUNDLE: "" } });
  assert.equal(moved.status, 0, moved.stderr);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log("test_cli: ok");
