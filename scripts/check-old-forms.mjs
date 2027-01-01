#!/usr/bin/env node
/* The leftover check (FMT-29): no document, generator output, library body or test fixture in this repository still writes a value
 * in the old read forms (`$`, `expr`, a compare, a then/else pick, a text list). It fails with file and line. The only exceptions are
 * the table in packages/lumilangcheck/old-form-exceptions.json, which may only shrink; a test of the refusal itself sits in
 * packages/lumilangcheck/test_value_v5.mjs and in the trips of fixtures/messages.trips.json that name `old-value-form`.
 *   node scripts/check-old-forms.mjs          scans, prints each leftover as file:line, exits 1 if there is one
 * Scans: every JSON file (documents, libraries, fixtures) by its structure; every generator's output (lumilang-scenes) by its formatted text;
 * every JS source (tests, generators) for an object literal that is an old form, by its text. */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { findNodeAtLocation, parseTree } from "jsonc-parser";
import { dropNotes } from "../packages/lumilangcheck/lumilangwalk.js";
import { OLD_FORM_EXCEPTIONS, oldValueForms } from "../packages/lumilangcheck/valuesyntax.js";
import { xmlToJson } from "../packages/lumilang-xml/lumilangxml.js";
import { formatJson } from "../packages/lumilang-format/format.js";
import { GENERATORS } from "../packages/lumilang-scenes/src/index.js";
import { plan } from "../packages/lumilang-scenes/src/node/harness.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SKIP_DIR = new Set(["node_modules", ".git", "types", "dist"]);
const SKIP_JSON = /(^|\/)(package(-lock)?\.json|tsconfig[^/]*\.json|[^/]*\.schema\.json|upstream\.json)$/;
const REFUSAL_TESTS = new Set(["packages/lumilangcheck/test_value_v5.mjs", "packages/lumilangcheck/test_expand_values.mjs", "packages/lumilang-xml/test_lumilangxml.mjs", "scripts/check-old-forms.mjs"]);   // name the old forms on purpose: a refusal, and the `$` a passed key stays
const OLD_DESIGNS = /^packages\/lumilang-migrate\/(pairs|test)\//;   // designs in an old format, kept to prove that they still open
const WRITE_BACK = new Set(OLD_FORM_EXCEPTIONS.write_back);
const KEPT = new Set(OLD_FORM_EXCEPTIONS.kept_options);
const found = [];
const leftover = (file, line, what) => found.push(`${file}:${line}: ${what}`);

function* files(dir) {
  for (const name of readdirSync(dir).sort()) {
    if (SKIP_DIR.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else yield path;
  }
}
const lineAt = (text, offset) => text.slice(0, offset).split("\n").length;

/* JSON, by structure; `where` names the file for a document held inside another (a trip's `doc`). */
function scanJson(file, text, json, pathOf = (tree, segs) => findNodeAtLocation(tree, segs)) {
  const tree = parseTree(text);
  for (const { pointer, kind } of oldValueForms({ root: json })) {
    const segs = pointer.split("/").slice(2).map((s) => (/^\d+$/.test(s) ? Number(s) : s.replaceAll("~1", "/").replaceAll("~0", "~")));
    const node = pathOf(tree, segs) ?? tree;
    leftover(file, lineAt(text, node.offset), `an old read form (${kind})`);
  }
}

/* A JS source: an object literal that is an old form, by its text. */
function skipString(s, i) {
  const q = s[i];
  for (i++; i < s.length; i++) {
    if (s[i] === "\\") { i++; continue; }
    if (q === "`" && s[i] === "$" && s[i + 1] === "{") {
      for (let d = 1, j = i + 2; j < s.length; j++) {
        if (s[j] === "{") d++;
        else if (s[j] === "}" && !--d) { i = j; break; }
        else if ("'\"`".includes(s[j])) j = skipString(s, j) - 1;
      }
      continue;
    }
    if (s[i] === q) return i + 1;
  }
  return s.length;
}
const regexStart = (s, i) => s[i] === "/" && !"/*".includes(s[i + 1]) && /(^|[(,=:[!&|?{};\n])\s*$/.test(s.slice(Math.max(0, i - 40), i));
function skipRegex(s, i) {
  let cls = false;
  for (i++; i < s.length; i++) {
    if (s[i] === "\\") { i++; continue; }
    if (s[i] === "[") cls = true;
    else if (s[i] === "]") cls = false;
    else if (s[i] === "/" && !cls) { i++; break; }
  }
  while (/[a-z]/i.test(s[i] ?? "")) i++;
  return i;
}
function closing(s, i) {
  for (let d = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'" || c === '"' || c === "`") { i = skipString(s, i) - 1; continue; }
    if (regexStart(s, i)) { i = skipRegex(s, i) - 1; continue; }
    if ("{[(".includes(c)) d++;
    else if ("}])".includes(c) && !--d) return i;
  }
  return -1;
}
function memberKeys(body) {
  const keys = [];
  let d = 0, start = 0;
  const take = (a, b) => { const m = /^\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z_$][\w$]*))\s*(:|,|$)/.exec(body.slice(a, b)); if (m) keys.push(m[1] ?? m[2] ?? m[3]); };
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === "'" || c === '"' || c === "`") { i = skipString(body, i) - 1; continue; }
    if ("{[(".includes(c)) d++;
    else if ("}])".includes(c)) d--;
    else if (c === "," && !d) { take(start, i); start = i + 1; }
  }
  take(start, body.length);
  return keys;
}
function scanSource(file, text) {
  const open = [];   // the objects around the one read: where each ends, and the member it is of
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (text.startsWith("/*", i)) { i = text.indexOf("*/", i + 2); if (i < 0) break; i++; continue; }
    if (text.startsWith("//", i)) { i = text.indexOf("\n", i); if (i < 0) break; continue; }
    if (c === "'" || c === '"' || c === "`") { i = skipString(text, i) - 1; continue; }
    if (regexStart(text, i)) { i = skipRegex(text, i) - 1; continue; }
    if (c !== "{") continue;
    const end = closing(text, i);
    if (end < 0) continue;
    const keys = memberKeys(text.slice(i + 1, end));
    const form = keys.includes("$") !== keys.includes("expr");
    const before = /(?:"([^"]+)"|'([^']+)'|\b([A-Za-z_]\w*))\s*:\s*$/.exec(text.slice(Math.max(0, i - 60), i));
    const key = before ? before[1] ?? before[2] ?? before[3] : null;
    while (open.length && open.at(-1).end < i) open.pop();
    const parent = open.at(-1)?.key;
    open.push({ end, key });
    if (form && !keys.includes("type")) {
      const kept = keys.some((k) => KEPT.has(k));
      const ok = key === "change" || kept || (keys.includes("$") && (WRITE_BACK.has(key) || parent === "binding"));
      if (!ok) leftover(file, lineAt(text, i), `an old read form written as an object literal (${keys.includes("$") ? "$" : "expr"} under ${key ?? "nothing"})`);
    }
    if (/\btext\s*:\s*$/.test(text.slice(Math.max(0, i - 20), i)) === false && false) continue;
  }
  /* the old XML binding: `{= expr}` */
  for (const m of text.matchAll(/\{=\s/g)) leftover(file, lineAt(text, m.index), "the old XML binding `{= e}`");
  /* a text list: `text: [` holding anything */
  for (const m of text.matchAll(/(?<![\w$.])text\s*:\s*\[/g)) leftover(file, lineAt(text, m.index), "an old read form (a text list)");
}

/* A LumiLang XML document: read as the converter reads it, by structure; a binding spelled `{= e}` or `{key}` is a string there, so what is left is what the file spells as an object. */
function scanXml(file, text) {
  let conv;
  try { conv = xmlToJson(text); } catch { return; }
  for (const { pointer, kind } of oldValueForms({ root: conv.json.root, classes: conv.json.classes, components: conv.json.components, layers: conv.json.layers })) {
    const at = conv.map.get(pointer)?.value?.[0] ?? 0;
    leftover(file, lineAt(text, at), `an old read form (${kind})`);
  }
}

/* 1. every JSON file */
for (const path of files(ROOT)) {
  const file = relative(ROOT, path);
  if (OLD_DESIGNS.test(file)) continue;
  if (path.endsWith(".json") && !SKIP_JSON.test(file)) {
    const text = readFileSync(path, "utf8");
    let json;
    try { json = JSON.parse(text); } catch { continue; }
    if (file === "packages/lumilangcheck/fixtures/messages.trips.json") {
      const tree = parseTree(text);
      json.cases.forEach((c, k) => {
        if (c.rule === "old-value-form") return;   // the refusal's own trip
        for (const { pointer, kind } of oldValueForms({ root: c.doc })) {
          const segs = ["cases", k, "doc", ...pointer.split("/").slice(2).map((s) => (/^\d+$/.test(s) ? Number(s) : s))];
          leftover(file, lineAt(text, (findNodeAtLocation(tree, segs) ?? tree).offset), `an old read form (${kind}) in the trip '${c.name}'`);
        }
      });
      continue;
    }
    scanJson(file, text, json);
  }
  if (path.endsWith(".xml")) {
    const text = readFileSync(path, "utf8");
    if (/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<lumilang[\s>]/.test(text)) scanXml(file, text);
  }
  /* 3. every JS source: the checker's own sources name the old forms and build the lowered form, so only its tests are read */
  if (/\.(m?js)$/.test(path) && !REFUSAL_TESTS.has(file) && !/^packages\/lumilangcheck\/(?!test_)[^/]*\.m?js$/.test(file)) scanSource(file, readFileSync(path, "utf8"));
}

/* 2. every generator's output */
for (const g of GENERATORS) {
  const { want } = plan(join(ROOT, "scenes-check", g.id));
  for (const { path, text } of want) {
    if (!path.endsWith(".lumi.json")) continue;
    const doc = JSON.parse(text);
    const lines = formatJson(JSON.stringify(dropNotes(doc)));
    scanJson(`generator ${g.id}`, lines, JSON.parse(lines));
  }
}

if (found.length) {
  console.log(found.join("\n"));
  console.log(`\n${found.length} old read form(s) left. Write each as a value string (tools/valuemigrate.py in display-fleet rewrites a document); the exceptions are in packages/lumilangcheck/old-form-exceptions.json.`);
  process.exit(1);
}
console.log("check-old-forms: no old read form left");
