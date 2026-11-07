/* One source edit at a time in a copy of the package, and the test run against it: it must go red, or the gate the slip plants itself in is not held. */
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { pool, runNode } from "./slippool.mjs";
import { basename, dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/** A copy of the package (this one, or another of the workspace's: `dir`) beside it, where the workspace's modules still resolve; the caller removes `root`. */
function copyPackage(dir) {
  const root = mkdtempSync(join(HERE, "..", ".slip-"));
  const copy = join(root, basename(dir));
  cpSync(dir, copy, { recursive: true, filter: (source) => !relative(dir, source).split(sep).includes("node_modules") });
  return { root, copy };
}

/** Runs `testFile` on a copy with each `[file, from, to, slip]` applied; `from` occurs once in `file`. The unchanged copy must pass first, so a harness that cannot run the test never reads as all red. Returns the slips caught. */
export async function runSlips(testFile, slips, dir = HERE) {
  const caught = [];
  const clean = copyPackage(dir);
  try {
    assert.equal(spawnSync("node", [join(clean.copy, testFile)], { encoding: "utf8" }).status, 0, `${testFile} does not pass on an unchanged copy`);
  } finally {
    rmSync(clean.root, { recursive: true, force: true });
  }
  await pool(slips, async ([file, from, to, slip]) => {
    const { root, copy } = copyPackage(dir);
    try {
      const text = readFileSync(join(copy, file), "utf8");
      assert.equal(text.split(from).length - 1, 1, `${file}: '${from}' must occur once`);
      writeFileSync(join(copy, file), text.replace(from, () => to));
      assert.ok((await runNode([join(copy, testFile)], { encoding: "utf8" })).status > 0, `the slip '${slip}' left ${testFile} green`);
      caught.push(slip);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  console.log(`${testFile}: ${caught.length} planted slips all red`);
  return caught;
}
