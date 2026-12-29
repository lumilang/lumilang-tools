#!/usr/bin/env node
/* Every LumiLang JSON document under the given paths through XML and back (SPEC.md, Canonical form): the same values in
 * the same forms, each key written as an attribute in its place, and the XML stable after one pass. @req WEB-13 */
import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { jsonToXml, xmlToJson } from "./lumilangxml.js";

/* The keys the XML form does not write as attributes: a node's `type` is its element's name, so it comes first; content
 * and child elements follow every attribute, so these come last. They alone may change place. */
const ELEMENT_KEYS = new Set(["type", "text", "points", "children", "classes", "components", "root", "layers"]);
/* A points `<repeat>`'s coordinates are its one `<point>` child's. */
const REPEAT_POINT = new Set([...ELEMENT_KEYS, "x", "y", "radius", "angle"]);
const POINT_REPEAT = new RegExp("/points/[0-9]+/repeat$");

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** The first place `back` differs from `doc`: a value, a form, a key, or the order of keys written as attributes; null when none. */
export function roundTripDiff(doc, back, path = "") {
  if (Array.isArray(doc) || Array.isArray(back)) {
    if (!Array.isArray(doc) || !Array.isArray(back) || doc.length !== back.length) return `${path}: ${JSON.stringify(doc)?.slice(0, 80)} came back as ${JSON.stringify(back)?.slice(0, 80)}`;
    for (let at = 0; at < doc.length; at++) {
      const diff = roundTripDiff(doc[at], back[at], `${path}/${at}`);
      if (diff) return diff;
    }
    return null;
  }
  if (!isObj(doc) || !isObj(back)) return Object.is(doc, back) ? null : `${path}: ${JSON.stringify(doc)?.slice(0, 80)} came back as ${JSON.stringify(back)?.slice(0, 80)}`;
  const moving = POINT_REPEAT.test(path) ? REPEAT_POINT : ELEMENT_KEYS;
  const kept = (o) => Object.keys(o).filter((key) => !moving.has(key)).join(",");
  if (Object.keys(doc).length !== Object.keys(back).length || Object.keys(doc).some((key) => !Object.hasOwn(back, key))) {
    return `${path}: keys ${Object.keys(doc).join(",")} came back as ${Object.keys(back).join(",")}`;
  }
  if (kept(doc) !== kept(back)) return `${path}: attribute order ${kept(doc)} came back as ${kept(back)}`;
  for (const key of Object.keys(doc)) {
    const diff = roundTripDiff(doc[key], back[key], `${path}/${key}`);
    if (diff) return diff;
  }
  return null;
}

/** One document's round trip: `{same, moved, problem}`; `moved` when only element keys changed place, `noForm` when the
 * document has no XML form (a `TypeError` of jsonToXml, which the checker refuses too). */
export function roundTrip(doc) {
  let xml, back;
  try {
    xml = jsonToXml(doc);
  } catch (e) {
    if (e instanceof TypeError) return { problem: `no XML form: ${e.message}`, noForm: true };
    throw e;
  }
  try {
    back = xmlToJson(xml).json;
  } catch (e) {
    return { problem: `its XML does not read back: ${e.message}` };
  }
  const diff = roundTripDiff(doc, back);
  if (diff) return { problem: diff };
  if (jsonToXml(back) !== xml) return { problem: "the XML of the document read back differs from the first XML" };
  const same = JSON.stringify(back) === JSON.stringify(doc);
  return { same, moved: !same };
}

function documents(path, out = []) {
  if (statSync(path).isDirectory()) {
    for (const name of readdirSync(path).sort()) if (name !== "node_modules" && !name.startsWith(".")) documents(join(path, name), out);
  } else if (path.endsWith(".lumi.json")) out.push(path);
  return out;
}

// Run as a command, also through the `lumilang-roundtrip` link npm makes.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const paths = process.argv.slice(2);
  if (paths.includes("--version")) {
    console.log(`lumilang-roundtrip ${JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).version}`);
    process.exit(0);
  }
  if (!paths.length || paths.includes("--help")) {
    console.log("usage: lumilang-roundtrip PATH...\nEvery .lumi.json under the paths through XML and back: values and forms the same, attribute keys in place, XML stable. Exit 1 on a document that does not come back or has no XML form.");
    process.exit(paths.length ? 0 : 2);
  }
  const files = paths.flatMap((path) => documents(path));
  let same = 0, moved = 0;
  const problems = [];
  for (const file of files) {
    let doc;
    try { doc = JSON.parse(readFileSync(file, "utf8")); } catch (e) { problems.push(`${file}: not JSON: ${e.message}`); continue; }
    const r = roundTrip(doc);
    if (r.problem) problems.push(`${file}: ${r.problem}`);
    else if (r.same) same++;
    else moved++;
  }
  for (const p of problems) console.log(`FAIL ${p}`);
  console.log(`roundtrip: ${files.length} documents, ${same} identical, ${moved} with keys moved to the element (type first, content last), ${problems.length} failed`);
  process.exit(problems.length || !files.length ? 1 : 0);
}
