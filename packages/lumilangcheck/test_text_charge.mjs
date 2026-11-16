/* textBytesOf() sizes the text valuesyntax.js lowers a template to for the checks: a key 64, any other expression 20, the literals
 * as JSON sends them, at most 129, and one brace alone 64. fixtures/text_charge.json holds 330 texts and their sizes; every one with
 * a brace must give its figure. `node packages/lumilangcheck/test_text_charge.mjs [--mutants]` */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { textBytesOf } from "./fvalue.js";

const { cases } = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "text_charge.json"), "utf8"));
const braced = cases.filter((c) => c.text.includes("{"));
assert.ok(braced.length >= 200 && new Set(braced.map((c) => c.bytes)).size >= 30, "the fixture spans the sizes");
for (const { text, bytes } of braced) assert.equal(textBytesOf(text), bytes, `textBytesOf(${JSON.stringify(text)})`);
console.log(`test_text_charge: ok, ${braced.length} texts`);

// --- planted slips ------------------------------------------------------------------------------------------------------

const SLIPS = [
  ["fvalue.js", "return Math.min(bytes, 129);", "return Math.min(bytes, 130);", "the template cap is one past the engine's"],
  ["fvalue.js", "return [name && p > i ? 64 : 20, p + (p < s.length ? 1 : 0)];", "return [name && p > i ? 20 : 20, p + (p < s.length ? 1 : 0)];", "a key is sized an expression's 20"],
  ["fvalue.js", "if (braces === 1 && s[0] === \"{\" && s[s.length - 1] === \"}\") return 64;", "if (false) return 64;", "one brace alone is not a line's worth"],
];
if (process.argv.includes("--mutants")) {
  const { runSlips } = await import("./plantedslips.mjs");
  await runSlips("test_text_charge.mjs", SLIPS);
}
