/* The generators run in the MCP server and, later, in a QuickJS-WASM sandbox: no clock, randomness, file, network or environment,
 * no Node built-in, ES2020 syntax and library only. This reads the sources, because a call that is never made in a test still ships. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const files = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  if (statSync(p).isDirectory()) return f === "node" ? [] : files(p); // src/node is the command line, the one place Node is allowed
  return p.endsWith(".js") ? [p] : [];
});
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1").replace(/`(?:[^`\\]|\\.)*`/g, "``").replace(/"(?:[^"\\\n]|\\.)*"/g, '""').replace(/'(?:[^'\\\n]|\\.)*'/g, "''");

const BANNED = [
  [/\bDate\b/, "Date (a clock)"], [/\bMath\.random\b/, "Math.random"], [/\bperformance\b/, "performance"], [/\bprocess\b/, "process"],
  [/\bglobalThis\b/, "globalThis"], [/\bwindow\b/, "a DOM global"], [/\brequire\s*\(/, "require"], [/\bimport\s*\(/, "dynamic import"],
  [/\beval\s*\(/, "eval"], [/\bnew\s+Function\b|\bFunction\s*\(/, "Function"], [/\bfetch\s*\(/, "fetch"], [/\bXMLHttpRequest\b|\bWebSocket\b/, "network"],
  [/\bBuffer\b/, "Buffer"], [/\bsetTimeout\b|\bsetInterval\b|\bsetImmediate\b/, "a timer"], [/\bconsole\./, "console"], [/\bcrypto\b/, "crypto"],
  [/\bSharedArrayBuffer\b|\bAtomics\b/, "shared memory"],
  // newer than ES2020
  [/\?\?=|\|\|=|&&=/, "logical assignment (ES2021)"], [/\.replaceAll\s*\(/, "replaceAll (ES2021)"], [/\.at\s*\(/, ".at() (ES2022)"], [/\bObject\.hasOwn\b/, "Object.hasOwn (ES2022)"],
  [/\bstructuredClone\b/, "structuredClone"], [/\.findLast(Index)?\s*\(/, "findLast (ES2023)"], [/\.(toSorted|toReversed|toSpliced|with)\s*\(/, "change-by-copy (ES2023)"],
  [/(^|[\s(,])#[a-z_]\w*/i, "a private field (ES2022)"], [/\bstatic\s*\{/, "a static block (ES2022)"], [/\bawait\b(?=.*\bimport\b)/, "top-level await"],
  [/\bArray\.fromAsync\b|\bgroupBy\b/, "ES2024 library"],
];

test("generator code has no clock, randomness, I/O, environment or post-ES2020 feature", () => {
  const found = [];
  for (const f of files(SRC)) {
    const code = strip(readFileSync(f, "utf8"));
    for (const [re, what] of BANNED) if (re.test(code)) found.push(`${f.slice(SRC.length)}: ${what}`);
  }
  assert.deepEqual(found, []);
});

test("generator code imports only its own modules", () => {
  const found = [];
  for (const f of files(SRC)) {
    for (const m of readFileSync(f, "utf8").matchAll(/^(?:import|export)\b[^;]*?from\s+"([^"]+)"/gms)) if (!m[1].startsWith("./") && !m[1].startsWith("../")) found.push(`${f.slice(SRC.length)}: ${m[1]}`);
  }
  assert.deepEqual(found, []);
});

test("the command line is the only place that touches Node", () => {
  const harness = readFileSync(join(SRC, "node", "harness.js"), "utf8");
  assert.match(harness, /from "node:fs"/);
  const rest = files(SRC).map((f) => readFileSync(f, "utf8")).join("\n");
  assert.doesNotMatch(rest, /from "node:/);
});
