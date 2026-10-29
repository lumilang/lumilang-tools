/* Every lumilangcheck message holds to MESSAGES.md: what is wrong and why it matters (`message`, "<what>: <why>"),
 * one fix (`fix`), an id only in `ref`, short, plain English, a stable kebab-case code. Two halves:
 * a scan of every call that makes a finding, so a message no test triggers is held too, and every finding
 * the fixtures and test documents raise, as the reader gets it. `node test_messages.mjs` */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { check, line } from "./lumilangcheck.js";
import { loadLibs } from "./libload.js";
import { shapeFaults } from "./messagerules.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const bad = [];
const fail = (msg) => bad.push(msg);

// --- 1. every call that makes a finding --------------------------------------------------------------

/* The top-level arguments of the call whose `(` is at `open`, as source text; strings, templates and comments skipped. */
function callArgs(src, open) {
  const args = [];
  let depth = 0, start = open + 1, i = open;
  const stack = [];
  for (; i < src.length; i++) {
    const c = src[i];
    if (stack.length && stack[stack.length - 1] === "`") {
      if (c === "\\") { i++; continue; }
      if (c === "`") stack.pop();
      else if (c === "$" && src[i + 1] === "{") { stack.push("${"); depth++; i++; }
      continue;
    }
    if (c === "'" || c === '"') { const q = c; for (i++; i < src.length && src[i] !== q; i++) if (src[i] === "\\") i++; continue; }
    if (c === "`") { stack.push("`"); continue; }
    if (c === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if ("([{".includes(c)) { depth++; if (c === "{" && stack.length) stack.push("{"); continue; }
    if (")]}".includes(c)) {
      if (c === "}" && stack.length && (stack[stack.length - 1] === "${" || stack[stack.length - 1] === "{")) stack.pop();
      depth--;
      if (depth === 0) { args.push(src.slice(start, i).trim()); break; }
      continue;
    }
    if (c === "," && depth === 1) { args.push(src.slice(start, i).trim()); start = i + 1; }
  }
  return args.filter((a, k) => a || k < args.length - 1);
}

/* The literal text of an argument: a string or a template, `${...}` read as one word; null when it is computed. */
function literal(arg) {
  const m = /^(["'`])([\s\S]*)\1$/.exec(arg);
  if (!m) return null;
  return m[2].replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, "N");
}

const MAKERS = { err: 5, warn: 5, info: 5, finding: 6, styleFinding: 6 };
function scanCalls(file) {
  const src = readFileSync(join(HERE, file), "utf8");
  const re = /(?<![\w.])(err|warn|info|finding|styleFinding)\(/g;
  let m, n = 0;
  while ((m = re.exec(src))) {
    const before = src.slice(Math.max(0, m.index - 30), m.index);
    if (/^\s*(\*|\/\/|\/\*)/.test(src.slice(src.lastIndexOf("\n", m.index) + 1, m.index))) continue;   /* a comment */
    if (/(function |const |=> )\s*$/.test(before) || /function\s*$/.test(before)) continue;
    const args = callArgs(src, m.index + m[0].length - 1);
    const lineNo = src.slice(0, m.index).split("\n").length;
    if (m[1] === "finding" && args.length === 7 && args[0] === "severity") { n++; continue; }   /* finding()'s pass-through */
    const want = MAKERS[m[1]];
    if (args.length < want) { fail(`${file}:${lineNo}: ${m[1]}() has ${args.length} arguments; a finding takes what, why and fix`); continue; }
    n++;
    const off = m[1] === "styleFinding" ? 3 : m[1] === "finding" ? 3 : 2;
    const [what, why, fix] = args.slice(off, off + 3).map(literal);
    const rule = literal(args[m[1] === "styleFinding" || m[1] === "finding" ? 1 : 0]);
    const main = what !== null && why !== null ? `${what}: ${why}` : null;
    const pseudo = { rule: rule ?? "x", message: main ?? "x: y", fix: fix ?? "Fix" };
    for (const fault of shapeFaults(pseudo)) fail(`${file}:${lineNo}: ${fault}`);
  }
  return n;
}

const calls = ["lumilangcheck.js", "lumilanglib.js", "libcheck.js"].reduce((s, f) => s + scanCalls(f), 0);
if (calls < 200) fail(`the scan found ${calls} finding calls; it should see every one`);

// --- 2. every finding the fixtures and test documents raise ----------------------------------------

const json = (p) => JSON.parse(readFileSync(p, "utf8"));
let seen = 0;
function hold(where, findings) {
  for (const f of findings) {
    seen++;
    for (const fault of shapeFaults(f)) fail(`${where}: ${f.rule}: ${line(f)}\n    ${fault}`);
    if (/[?!]\.$/.test(line(f))) fail(`${where}: ${f.rule}: '${line(f)}' doubles its closing punctuation`);
  }
}
const fixtures = join(HERE, "fixtures");
const libs = loadLibs([join(fixtures, "lib")]);
for (const f of readdirSync(fixtures).filter((x) => x.endsWith(".lumi.json"))) {
  hold(`fixtures/${f}`, check(json(join(fixtures, f)), { libs }));
}
/* Documents written to trip one rule each, so their messages are read here as a person reads them. */
const TRIPS = JSON.parse(readFileSync(join(HERE, "fixtures", "messages.trips.json"), "utf8"));
for (const t of TRIPS.cases) {
  const found = check(t.doc, { manifest: t.manifest ?? TRIPS.manifest, state: t.state ?? null, libs });
  if (!found.some((f) => f.rule === t.rule)) fail(`trip '${t.name}' raised no '${t.rule}' finding: ${JSON.stringify(found.map((f) => f.rule))}`);
  hold(`trip '${t.name}'`, found);
}

console.log(`lumilangcheck messages: ${calls} calls scanned, ${seen} findings read, ${bad.length} fault(s)`);
for (const b of bad) console.log(`FAIL ${b}`);
process.exit(bad.length ? 1 : 0);
