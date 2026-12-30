#!/usr/bin/env node
/* The lumilanglib command (FMT-5): resolve a document's `use`, build a library's artefact, check a library. @req FMT-5 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { documentText, label as ruleOf, line } from "./lumilangcheck.js";
import { canonical, resolve } from "./lumilanglib.js";
import { checkLibrary, compat } from "./libcheck.js";
import { loadLibrary, loadLibs } from "./libload.js";
import { envHosts, fetchStore } from "./storefetch.js";
import { readText, runCli } from "./cliutil.js";

const USAGE = `usage: lumilanglib resolve <document> --lib <path>... [--lock]
       lumilanglib fetch <document> --cache <dir> [--store <host>] [--allow <host>]... [--offline]
       lumilanglib build <library-dir> [--out <dir>]
       lumilanglib check <library-dir> [--lib <path>]... [--against <published.lib.json>]

fetch    fetches every store:<item>@<version>#<sha256> the document's \`use\` reaches from --store (or the first of
         LUMILANG_STORE_HOSTS) over https,
         checks it against its sha256 and writes it into --cache, which --lib then reads (the toolchain's one network step)
resolve  prints the document with its \`use\` inlined (or, with --lock, what each alias resolved to)
build    writes <lib>-<version>.lib.json into --out (default: the working directory) and prints its sha256
check    the library's schema, scope and examples; with --against, refuses a minor or patch that breaks it
--lib    a library directory, a built .lib.json, or a directory of them (repeatable)
Exit 0 done, 1 refused, 2 usage.`;

function report(problems) {
  for (const f of problems) console.error(`[ FAIL ] ${ruleOf(f).padEnd(11)} ${line(f)}`);
  return problems.some((f) => f.severity === "error") ? 1 : 0;
}

/* The JSON of a document file: a code fence round it is taken off, and said so on standard error; undefined when the text is refused. */
function readDocument(file) {
  const { text, findings } = documentText(readText(file));
  for (const f of findings) console.error(`[${f.severity === "error" ? " FAIL " : "  ok  "}] ${ruleOf(f).padEnd(11)} ${line(f)}`);
  return findings.some((f) => f.severity === "error") ? undefined : JSON.parse(text);
}

async function main(argv) {
  const [verb, target, ...rest] = argv;
  if (verb === "-h" || verb === "--help") { console.log(USAGE); return 0; }
  const opt = { lib: [], lock: false, out: ".", against: null, cache: null, store: null, allow: [], offline: false };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--lib") opt.lib.push(rest[++i]);
    else if (a === "--lock") opt.lock = true;
    else if (a === "--out") opt.out = rest[++i];
    else if (a === "--against") opt.against = rest[++i];
    else if (a === "--cache") opt.cache = rest[++i];
    else if (a === "--store") opt.store = rest[++i];
    else if (a === "--allow") opt.allow.push(rest[++i]);
    else if (a === "--offline") opt.offline = true;
    else { console.error(`lumilanglib: unrecognized argument '${a}'`); return 2; }
  }
  if (!target || !["fetch", "resolve", "build", "check"].includes(verb)) { console.error(USAGE); return 2; }
  if (verb === "fetch") {
    if (!opt.cache) { console.error(USAGE); return 2; }
    const hosts = [...envHosts(), ...opt.allow, ...(opt.store ? [opt.store] : [])];
    const document = readDocument(target);
    if (document === undefined) return 1;
    const r = await fetchStore(document, { cache: opt.cache, hosts, host: opt.store ?? hosts[0], offline: opt.offline });
    if (report(r.problems)) return 1;
    for (const l of r.libs) console.log(`store:${l.store.item}@${l.store.seq}#${l.store.sha256} ${l.store.license ?? "no licence"} -> ${l.lib}@${l.version}`);
    return 0;
  }
  if (verb === "resolve") {
    const document = readDocument(target);
    if (document === undefined) return 1;
    const r = resolve(document, loadLibs(opt.lib));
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

await runCli("lumilanglib", import.meta.url, main);
