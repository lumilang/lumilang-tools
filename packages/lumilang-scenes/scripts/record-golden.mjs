#!/usr/bin/env node
/* Rewrites test/golden.json from a display-fleet checkout's committed examples: node scripts/record-golden.mjs <display-fleet root>.
 * Run it after the examples are regenerated on purpose; the test then holds this package to those bytes. */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { GENERATORS } from "../src/index.js";

const root = process.argv[2];
if (!root) { console.error("usage: node scripts/record-golden.mjs <display-fleet root>"); process.exit(2); }
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const out = {};
for (const g of GENERATORS) {
  const d = join(root, "lumilang", "examples", g.id);
  const states = readdirSync(d).filter((f) => f.endsWith(".state.json")).sort();
  out[g.id] = { document: sha(join(d, `${g.id}.lumi.json`)), states: Object.fromEntries(states.map((f) => [f, sha(join(d, f))])) };
}
writeFileSync(fileURLToPath(new URL("../test/golden.json", import.meta.url)), `${JSON.stringify(out, null, 2)}\n`);
console.log(`recorded ${Object.keys(out).length} generators`);
