/* A label's text is charged the pool bytes the engine charges it: lumilang_budget.inc's value_text_bytes() for a text with a brace (a key 64, any other
 * expression 20, the literals as JSON sends them, at most 129, and one brace alone 64), its length and one for a text without. fixtures/text_charge.json is
 * that function run on 330 texts; lumilangcheck's charge, end to end through a label of the text, must give each. `node packages/lumilangcheck/test_text_charge.mjs` */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BUDGET_BYTES, NODE_BYTES, check } from "./lumilangcheck.js";
import { textBytesOf } from "./fvalue.js";

const { cases } = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "text_charge.json"), "utf8"));
const charged = (text) => check({ lumilang: 1, id: "p", root: { type: "col", children: [{ type: "label", id: "a", text }] } }, { manifest: { max_nodes: 1, pool_bytes: 1 } })
  .find((f) => f.rule === "budget" && f.data?.bytes !== undefined)?.data.bytes;
const base = BUDGET_BYTES.screen + NODE_BYTES.col + NODE_BYTES.label;
assert.ok(cases.length >= 300 && new Set(cases.map((c) => c.bytes)).size >= 40, "the fixture spans the charges");
for (const { text, bytes } of cases) {
  assert.equal(charged(text) - base, bytes, `${JSON.stringify(text)} is charged ${bytes} bytes`);
  if (text.includes("{")) assert.equal(textBytesOf(text), bytes, `textBytesOf(${JSON.stringify(text)})`);
}
assert.deepEqual([BUDGET_BYTES.text_key, BUDGET_BYTES.expr_text, BUDGET_BYTES.text_template_max], [64, 20, 129], "the three charges are LUMILANG_TEXT_KEY_BYTES, LUMILANG_TEXT_EXPRESSION_BYTES and LUMILANG_TEXT_TEMPLATE_MAX_BYTES");
for (const stale of ["binding_text", "list_text_max"]) assert.ok(!(stale in BUDGET_BYTES), `${stale} is no name of the table`);
assert.equal(charged("{") , undefined, "a lone brace is a value that does not compile: refused, so no charge");
console.log(`test_text_charge: ok, ${cases.length} texts`);

// --- planted slips ------------------------------------------------------------------------------------------------------

const SLIPS = [
  ["fvalue.js", "return Math.min(bytes, 129);", "return Math.min(bytes, 130);", "the template cap is one past the engine's"],
  ["fvalue.js", "return [name && p > i ? 64 : 20, p + (p < s.length ? 1 : 0)];", "return [name && p > i ? 20 : 20, p + (p < s.length ? 1 : 0)];", "a key is charged an expression's 20"],
  ["fvalue.js", "if (braces === 1 && s[0] === \"{\" && s[s.length - 1] === \"}\") return 64;", "if (false) return 64;", "one brace alone is not a line's worth"],
  ["valuesyntax.js", "    if (!s.includes(\"{\")) return s;", "    if (!s.includes(\"{\") || s.length < 2) return s;", "a lone brace is read as plain text and charged 2"],
];
if (process.argv.includes("--mutants")) {
  const { runSlips } = await import("./plantedslips.mjs");
  await runSlips("test_text_charge.mjs", SLIPS);
}
