/* The JavaScript tool's golden hashes: the sha256 of each icon's A8 image (header and alpha) for 30 icons at
 * 24, 30, 40, 48 and 96 px (icons.json), and of the full bundle. An exact match; a deliberate change to the
 * output bumps TOOL_VERSION and re-records: `node test_golden.mjs --record`. @req UI-63 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { iconA8, names, version } from "./index.js";

const sha = (b) => createHash("sha256").update(b).digest("hex");
const file = fileURLToPath(new URL("./golden/js.json", import.meta.url));
const set = JSON.parse(readFileSync(new URL("./icons.json", import.meta.url), "utf8"));
const now = {};
for (const n of set.icons) for (const px of set.sizes) now[`${n}@${px}`] = sha(iconA8(n, px).raw);

if (process.argv.includes("--record")) {
  const bundle = readFileSync(new URL("./dist/lumilang-icons.mjs", import.meta.url), "utf8");
  writeFileSync(file, JSON.stringify({ version, icons: names().length, bundle_sha256: sha(bundle), sha256: now }, null, 1) + "\n");
  console.log(`test_golden: recorded ${Object.keys(now).length} hashes for ${version}`);
} else {
  const golden = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(set.icons.length, 30);
  assert.equal(set.sizes.join(), "24,30,40,48,96");
  assert.equal(golden.version, version, "the tool version moved: re-record the goldens");
  assert.deepEqual(Object.keys(golden.sha256), Object.keys(now), "the reference set changed: re-record");
  const drift = Object.keys(now).filter((k) => golden.sha256[k] !== now[k]);
  assert.deepEqual(drift, [], `${drift.length} icon images changed (${drift.slice(0, 5)}): if on purpose, bump TOOL_VERSION in runtime.js and re-record`);
  console.log(`test_golden: ok (${Object.keys(now).length} hashes, ${version})`);
}
