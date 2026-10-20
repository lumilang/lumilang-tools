// corpus.json, library.json and vectors/*.json are generated, never committed (display-fleet CI-42, HW-146); external_pull.json is the firmware test's own file, copied by hand.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const root = new URL("..", import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(name, root), "utf8"));

test("git tracks none of the generated files", () => {
  const tracked = execFileSync("git", ["ls-files", "corpus.json", "library.json", "vectors"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  assert.deepEqual(tracked.filter((file) => !file.startsWith("vectors/inputs/") && file !== "vectors/external_pull.json"), []);
});

test("every map corpus-maps.json lists is in the generated corpus, in its order", () => {
  const listed = read("corpus-maps.json").candidates.map((each) => each.id);
  assert.deepEqual(read("corpus.json").candidates.slice(0, listed.length).map((each) => each.id), listed);
});
