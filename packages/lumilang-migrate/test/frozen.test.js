/* A released step, its pairs and the collection stay as they are: every file has the hash frozen.json names, and no entry of the
 * frozen.json this change starts from is gone or different. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { HERE, files, hashOf, read } from "./files.js";

const HELP = "a released step and its examples never change: repair it in a later step; a new file is recorded with `node packages/lumilang-migrate/accept.mjs`";

test("each step, pair and collected design has the hash recorded for it", () => {
  assert.deepEqual(Object.fromEntries(files("steps", "pairs", "collection").map((file) => [file, hashOf(file)])), read("frozen.json"), HELP);
});

test("nothing recorded before this change is gone or different", (t) => {
  const git = (...args) => execFileSync("git", args, { cwd: HERE, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try { git("rev-parse", "origin/main"); } catch {
    assert.ok(!process.env.CI, "origin/main is not here, so nothing says what was released: check out the whole history");
    return t.skip("no origin/main to compare with");
  }
  let base = git("merge-base", "HEAD", "origin/main");   // throws where the history is cut off
  if (base === git("rev-parse", "HEAD")) base = git("rev-parse", "HEAD^");
  const file = "packages/lumilang-migrate/frozen.json";
  if (!git("ls-tree", "--full-tree", "--name-only", base, file)) return t.skip("no earlier frozen.json to compare with");
  const before = JSON.parse(git("show", `${base}:${file}`));
  const now = read("frozen.json");
  for (const [file, hash] of Object.entries(before)) assert.equal(now[file], hash, `${file}: ${HELP}`);
});
