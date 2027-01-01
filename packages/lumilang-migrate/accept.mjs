/* Records what is not recorded yet: a new pair's `.after.json` and the hash of each new file, in frozen.json. What is recorded already
 * is never written again: test/frozen.test.js fails when it differs. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { formatJson } from "../lumilang-format/format.js";
import { STEPS, migrate } from "./migrate.js";
import { HERE, files, hashOf } from "./test/files.js";

for (const file of files("pairs").filter((name) => name.endsWith(".before.json"))) {
  const after = file.replace(".before.", ".after."), to = Number(/-to-(\d+)\//.exec(file)[1]);
  if (!existsSync(HERE + after)) writeFileSync(HERE + after, formatJson(JSON.stringify(migrate(JSON.parse(readFileSync(HERE + file, "utf8")), { steps: STEPS.slice(0, to) }).document)));
}
const frozen = existsSync(`${HERE}frozen.json`) ? JSON.parse(readFileSync(`${HERE}frozen.json`, "utf8")) : {};
for (const file of files("steps", "pairs", "collection")) frozen[file] ??= hashOf(file);
writeFileSync(`${HERE}frozen.json`, `${JSON.stringify(Object.fromEntries(Object.entries(frozen).sort(([a], [b]) => (a < b ? -1 : 1))), null, 2)}\n`);
