#!/usr/bin/env node
/* The lumilanglib command (FMT-5): resolve a document's `use`, build a library's artefact, check a library. @req FMT-5 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { label as ruleOf, line } from "./lumilangcheck.js";
import { canonical, resolve } from "./lumilanglib.js";
import { checkLibrary, compat } from "./libcheck.js";
import { loadLibrary, loadLibs } from "./libload.js";

const USAGE = `usage: lumilanglib resolve <document> --lib <path>... [--lock]
       lumilanglib build <library-dir> [--out <dir>]
       lumilanglib check <library-dir> [--lib <path>]... [--against <published.lib.json>]

resolve  prints the document with its \`use\` inlined (or, with --lock, what each alias resolved to)
build    writes <lib>-<version>.lib.json into --out (default: the working directory) and prints its sha256
check    the library's schema, scope and examples; with --against, refuses a minor or patch that breaks it
--lib    a library directory, a built .lib.json, or a directory of them (repeatable)
Exit 0 done, 1 refused, 2 usage.`;

function report(problems) {
  for (const f of problems) console.error(`[ FAIL ] ${ruleOf(f).padEnd(11)} ${line(f)}`);
  return problems.some((f) => f.severity === "error") ? 1 : 0;
}

function main(argv) {
  const [verb, target, ...rest] = argv;
  if (verb === "-h" || verb === "--help") { console.log(USAGE); return 0; }
  const opt = { lib: [], lock: false, out: ".", against: null };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--lib") opt.lib.push(rest[++i]);
    else if (a === "--lock") opt.lock = true;
    else if (a === "--out") opt.out = rest[++i];
    else if (a === "--against") opt.against = rest[++i];
    else { console.error(`lumilanglib: unrecognized argument '${a}'`); return 2; }
  }
  if (!target || !["resolve", "build", "check"].includes(verb)) { console.error(USAGE); return 2; }
  if (verb === "resolve") {
    const r = resolve(JSON.parse(readFileSync(target, "utf8")), loadLibs(opt.lib));
    if (report(r.problems)) return 1;
    process.stdout.write(`${JSON.stringify(opt.lock ? r.lock : r.doc, null, 2)}\n`);
    return 0;
  }
  const lib = loadLibrary(target);
  if (verb === "build") {
    const file = join(opt.out, `${lib.lib}-${lib.version}.lib.json`);
    writeFileSync(file, canonical(lib));
    console.log(`${file} ${lib.sha256}`);
    return 0;
  }
  const libs = loadLibs(opt.lib);
  const problems = checkLibrary(lib, libs);
  if (opt.against) problems.push(...compat(lib, loadLibs([opt.against])[0], libs));
  if (report(problems)) return 1;
  console.log(`${lib.lib}@${lib.version}: ${Object.keys(lib.components).length} components, accepted`);
  return 0;
}

process.exitCode = main(process.argv.slice(2));
